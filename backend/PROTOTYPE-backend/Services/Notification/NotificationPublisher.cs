using Microsoft.AspNetCore.SignalR;
using PROTOTYPE_backend.Data;
using PROTOTYPE_backend.Hubs;
using PROTOTYPE_backend.Models;

namespace PROTOTYPE_backend.Services.Notification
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

            var text = content.Length > MaxContentLength ? content[..(MaxContentLength - 1)] + "…" : content;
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
