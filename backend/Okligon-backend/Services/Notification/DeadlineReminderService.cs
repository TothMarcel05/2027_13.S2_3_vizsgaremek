using Microsoft.EntityFrameworkCore;
using Okligon_backend.Data;
using Okligon_backend.Models;

namespace Okligon_backend.Services.Notification
{
    public interface IDeadlineReminderService
    {
        /// <summary>A közelgő határidőkről értesít; visszaadja a kiküldött emlékeztetők számát.</summary>
        Task<int> SendDueRemindersAsync(DateTime utcNow, TimeSpan lead);
    }

    /// <summary>
    /// Határidő-emlékeztetők:
    ///  - feladat: nem kész, nem törölt, a határidő napja ma és (ma + előretartás) közé esik; a felelős,
    ///    ennek hiányában a létrehozó kapja;
    ///  - naptáresemény: a kezdés a következő "előretartás" időn belül van; projekt eseménynél a projekttagok,
    ///    munkaterületi eseménynél a munkaterület tagjai, és mindkettőnél a létrehozó kapja.
    /// Ismétlés ellen: notification_reminder (felhasználó, típus, elem, határidő). Módosított határidő új emlékeztetőt ad.
    /// </summary>
    public class DeadlineReminderService : IDeadlineReminderService
    {
        private const sbyte TaskReady = 3;

        private readonly AppDbContext _context;
        private readonly INotificationPublisher _notifications;

        public DeadlineReminderService(AppDbContext context, INotificationPublisher notifications)
        {
            _context = context;
            _notifications = notifications;
        }

        public async Task<int> SendDueRemindersAsync(DateTime utcNow, TimeSpan lead) =>
            await RemindTasksAsync(utcNow, lead) + await RemindEventsAsync(utcNow, lead);

        private async Task<int> RemindTasksAsync(DateTime now, TimeSpan lead)
        {
            var today = now.Date;
            var last = now.Add(lead).Date;
            var from = DateOnly.FromDateTime(today);
            var to = DateOnly.FromDateTime(last);
            var tasks = await _context.ProjectTasks.AsNoTracking()
                .Where(t => t.DeletedAt == null && t.Status != TaskReady && t.DueDate >= from && t.DueDate <= to
                    && t.Project.DeletedAt == null && t.Project.Workspace.DeletedAt == null)
                .Select(t => new { t.Id, t.Title, t.DueDate, UserId = t.AssigneeUserId ?? t.CreatedBy })
                .ToListAsync();

            var sent = 0;
            foreach (var task in tasks)
            {
                if (task.UserId is not { } userId) continue;
                var due = task.DueDate!.Value.ToDateTime(TimeOnly.MinValue);
                sent += await RemindAsync(new[] { userId }, NotificationReminder.Task, task.Id, due, now,
                    $"Közeledő határidő: {task.Title} ({due:yyyy.MM.dd.})");
            }
            return sent;
        }

        private async Task<int> RemindEventsAsync(DateTime now, TimeSpan lead)
        {
            var until = now.Add(lead);
            var events = await _context.CalendarEvents.AsNoTracking()
                .Where(e => e.StartTime > now && e.StartTime <= until)
                .Where(e => e.Project == null || e.Project.DeletedAt == null)
                .Where(e => e.Workspace == null || e.Workspace.DeletedAt == null)
                .Select(e => new { e.Id, e.Title, e.StartTime, e.ProjectId, e.WorkspaceId, e.CreatedBy })
                .ToListAsync();

            var sent = 0;
            foreach (var ev in events)
            {
                var recipients = ev.ProjectId != null
                    ? await _context.ProjectMembers.Where(m => m.ProjectId == ev.ProjectId).Select(m => m.UserId).ToListAsync()
                    : await _context.WorkspaceMembers.Where(m => m.WorkspaceId == ev.WorkspaceId).Select(m => m.UserId).ToListAsync();
                if (ev.CreatedBy is { } creator) recipients.Add(creator);

                sent += await RemindAsync(recipients, NotificationReminder.CalendarEvent, ev.Id, ev.StartTime, now,
                    $"Hamarosan kezdődik: {ev.Title} ({ev.StartTime:yyyy.MM.dd. HH:mm} UTC)");
            }
            return sent;
        }

        private async Task<int> RemindAsync(IEnumerable<Guid> userIds, sbyte entityType, Guid entityId, DateTime dueAt, DateTime now, string content)
        {
            var candidates = userIds.Distinct().ToList();
            var already = await _context.NotificationReminders.AsNoTracking()
                .Where(r => r.EntityType == entityType && r.EntityId == entityId && r.DueAt == dueAt)
                .Select(r => r.UserId)
                .ToListAsync();
            var recipients = await _context.AppUsers
                .Where(u => candidates.Contains(u.Id) && !already.Contains(u.Id) && u.DeletedAt == null && u.IsActive == true)
                .Select(u => u.Id)
                .ToListAsync();
            if (recipients.Count == 0) return 0;

            // A nyilvántartás és az értesítés ugyanabban a mentésben (tranzakcióban) készül.
            _context.NotificationReminders.AddRange(recipients.Select(userId => new NotificationReminder
            {
                UserId = userId, EntityType = entityType, EntityId = entityId, DueAt = dueAt, SentAt = now
            }));
            await _notifications.NotifyAsync(recipients, NotificationTypes.Deadline, entityId, content);
            return recipients.Count;
        }
    }

    /// <summary>
    /// Ütemező: Reminders:Enabled (alapból true), Reminders:IntervalMinutes (30), Reminders:LeadHours (24).
    /// </summary>
    public class DeadlineReminderWorker : BackgroundService
    {
        private readonly IServiceScopeFactory _scopes;
        private readonly IConfiguration _config;
        private readonly ILogger<DeadlineReminderWorker> _logger;

        public DeadlineReminderWorker(IServiceScopeFactory scopes, IConfiguration config, ILogger<DeadlineReminderWorker> logger)
        {
            _scopes = scopes;
            _config = config;
            _logger = logger;
        }

        protected override async Task ExecuteAsync(CancellationToken stoppingToken)
        {
            if (!_config.GetValue("Reminders:Enabled", true)) return;

            var interval = TimeSpan.FromMinutes(Math.Max(1, _config.GetValue("Reminders:IntervalMinutes", 30)));
            var lead = TimeSpan.FromHours(Math.Max(1, _config.GetValue("Reminders:LeadHours", 24)));
            try
            {
                await Task.Delay(TimeSpan.FromMinutes(1), stoppingToken);
                using var timer = new PeriodicTimer(interval);
                do
                {
                    try
                    {
                        using var scope = _scopes.CreateScope();
                        var count = await scope.ServiceProvider.GetRequiredService<IDeadlineReminderService>()
                            .SendDueRemindersAsync(DateTime.UtcNow, lead);
                        if (count > 0) _logger.LogInformation("Határidő-emlékeztetők kiküldve: {Count}", count);
                    }
                    catch (Exception ex) when (!stoppingToken.IsCancellationRequested)
                    {
                        _logger.LogError(ex, "A határidő-emlékeztetők kiküldése sikertelen.");
                    }
                } while (await timer.WaitForNextTickAsync(stoppingToken));
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                // Leállítás.
            }
        }
    }
}
