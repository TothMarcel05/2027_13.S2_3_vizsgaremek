using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;
using Okligon_backend.Data;
using Okligon_backend.Hubs;
using Okligon_backend.Models;

namespace Okligon_backend.Services.Notification
{
    /// <summary>
    /// Értesítések létrehozása egy helyen (user_notification). Minden új értesítés ezen keresztül készül,
    /// így a valós idejű kézbesítés is egy helyről történik: mentés után a címzettek a ChatHubon
    /// "NotificationCreated" eseményt kapnak (a kliens ilyenkor frissíti a listát; ha nincs élő
    /// kapcsolat, a kliens időnként lekérdez).
    /// </summary>
    public interface INotificationPublisher
    {
        /// <param name="type">Pl. "comment", "invitation", "task_assigned".</param>
        /// <param name="referenceId">A kapcsolódó elem (feladat, meghívó, ...) azonosítója.</param>
        Task NotifyAsync(IEnumerable<Guid> userIds, string type, Guid? referenceId, string content);

        /// <summary>
        /// Mint a NotifyAsync, de ha a címzettnek van olvasatlan, azonos típusú és hivatkozású értesítése,
        /// azt frissíti új helyett (pl. egy csevegőszoba üzenetei nem halmozódnak).
        /// </summary>
        Task NotifyCoalescedAsync(IEnumerable<Guid> userIds, string type, Guid referenceId, string content);
    }

    public class NotificationPublisher : INotificationPublisher
    {
        private const int MaxContentLength = 500;

        private readonly AppDbContext _context;
        private readonly ILogger<NotificationPublisher> _logger;
        private readonly IHubContext<ChatHub> _hub;

        public NotificationPublisher(AppDbContext context, ILogger<NotificationPublisher> logger, IHubContext<ChatHub> hub)
        {
            _context = context;
            _hub = hub;
            _logger = logger;
        }

        public async Task NotifyAsync(IEnumerable<Guid> userIds, string type, Guid? referenceId, string content)
        {
            var recipients = userIds.Distinct().ToList();
            if (recipients.Count == 0) return;

            var text = Truncate(content);
            var now = DateTime.UtcNow;
            foreach (var userId in recipients)
            {
                _context.UserNotifications.Add(new UserNotification
                {
                    Id = Guid.NewGuid(),
                    UserId = userId,
                    Type = type,
                    ReferenceId = referenceId,
                    Content = text,
                    IsRead = false,
                    CreatedAt = now
                });
            }
            await _context.SaveChangesAsync();
            await PushAsync(recipients, type, referenceId);
        }

        public async Task NotifyCoalescedAsync(IEnumerable<Guid> userIds, string type, Guid referenceId, string content)
        {
            var recipients = userIds.Distinct().ToList();
            if (recipients.Count == 0) return;

            var text = Truncate(content);
            var now = DateTime.UtcNow;
            var unread = await _context.UserNotifications
                .Where(n => recipients.Contains(n.UserId) && !n.IsRead && n.Type == type && n.ReferenceId == referenceId)
                .ToListAsync();
            foreach (var notification in unread)
            {
                notification.Content = text;
                notification.CreatedAt = now;
            }
            var covered = unread.Select(n => n.UserId).ToHashSet();
            foreach (var userId in recipients.Where(id => !covered.Contains(id)))
            {
                _context.UserNotifications.Add(new UserNotification
                {
                    Id = Guid.NewGuid(), UserId = userId, Type = type, ReferenceId = referenceId,
                    Content = text, IsRead = false, CreatedAt = now
                });
            }
            await _context.SaveChangesAsync();
            await PushAsync(recipients, type, referenceId);
        }

        private static string Truncate(string content) =>
            content.Length > MaxContentLength ? content[..(MaxContentLength - 1)] + "…" : content;

        private async Task PushAsync(List<Guid> recipients, string type, Guid? referenceId)
        {
            try
            {
                await _hub.Clients.Users(recipients.Select(id => id.ToString()).ToList())
                    .SendAsync("NotificationCreated", new { type, referenceId });
            }
            catch (Exception ex)
            {
                // A valós idejű jelzés hibája nem akadályozza az értesítés mentését.
                _logger.LogWarning(ex, "SignalR értesítés sikertelen. Esemény: NotificationCreated, Típus: {Type}", type);
            }

            _logger.LogDebug("Értesítés létrehozva. Típus: {Type}, Címzettek: {Count}, ReferenceId: {ReferenceId}", type, recipients.Count, referenceId);
        }
    }
}
