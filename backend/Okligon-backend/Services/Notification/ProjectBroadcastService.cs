using Microsoft.EntityFrameworkCore;
using Okligon_backend.Data;
using Okligon_backend.DTOs.Notification;

namespace Okligon_backend.Services.Notification
{
    public interface IProjectBroadcastService
    {
        /// <summary>A címzésnél választható szerepkörök és személyek.</summary>
        Task<BroadcastTargetsDto> GetTargetsAsync(Guid projectId, Guid senderId, bool canSend);

        /// <summary>Egyéni értesítés a projekt résztvevőinek. A küldő nem kapja meg.</summary>
        Task<BroadcastResultDto> SendAsync(Guid projectId, Guid senderId, SendBroadcastDto dto);
    }

    /// <summary>
    /// Projekt-körüzenet címzettfeloldása: a résztvevők a projekttagok és a projekt felelőse (csak aktív fiókok);
    /// ebből szűr a kiválasztott cél (mindenki / szerepkörök / személyek).
    /// </summary>
    public class ProjectBroadcastService : IProjectBroadcastService
    {
        public const int MaxMessageLength = 400;

        private readonly AppDbContext _context;
        private readonly INotificationPublisher _notifications;
        private readonly ILogger<ProjectBroadcastService> _logger;

        public ProjectBroadcastService(AppDbContext context, INotificationPublisher notifications, ILogger<ProjectBroadcastService> logger)
        {
            _context = context;
            _notifications = notifications;
            _logger = logger;
        }

        private sealed record Participant(Guid UserId, string Name, Guid? RoleId, string? RoleName);

        private async Task<(string ProjectName, List<Participant> Participants)> LoadAsync(Guid projectId)
        {
            var project = await _context.Projects.AsNoTracking()
                .Where(p => p.Id == projectId && p.DeletedAt == null)
                .Select(p => new { p.Name, p.OwnerId })
                .FirstOrDefaultAsync()
                ?? throw new KeyNotFoundException("A projekt nem található.");

            var participants = await _context.ProjectMembers.AsNoTracking()
                .Where(m => m.ProjectId == projectId && m.User.DeletedAt == null && m.User.IsActive == true)
                .Select(m => new Participant(m.UserId, m.User.Name, m.RoleId, m.Role.Name))
                .ToListAsync();

            if (project.OwnerId is { } ownerId && participants.All(p => p.UserId != ownerId))
            {
                var owner = await _context.AppUsers.AsNoTracking()
                    .Where(u => u.Id == ownerId && u.DeletedAt == null && u.IsActive == true)
                    .Select(u => u.Name)
                    .FirstOrDefaultAsync();
                if (owner != null) participants.Add(new Participant(ownerId, owner, null, null));
            }

            return (project.Name, participants);
        }

        public async Task<BroadcastTargetsDto> GetTargetsAsync(Guid projectId, Guid senderId, bool canSend)
        {
            var (_, participants) = await LoadAsync(projectId);
            if (!canSend)
                return new BroadcastTargetsDto(false, new List<BroadcastRoleDto>(), new List<BroadcastUserDto>());

            var others = participants.Where(p => p.UserId != senderId).ToList();
            var roles = others.Where(p => p.RoleId != null)
                .GroupBy(p => (Id: p.RoleId!.Value, Name: p.RoleName!))
                .Select(g => new BroadcastRoleDto(g.Key.Id, g.Key.Name, g.Select(p => p.UserId).Distinct().Count()))
                .OrderBy(r => r.Name)
                .ToList();
            var users = others.GroupBy(p => p.UserId)
                .Select(g => new BroadcastUserDto(g.Key, g.First().Name))
                .OrderBy(u => u.Name)
                .ToList();
            return new BroadcastTargetsDto(true, roles, users);
        }

        public async Task<BroadcastResultDto> SendAsync(Guid projectId, Guid senderId, SendBroadcastDto dto)
        {
            var message = dto.Message?.Trim() ?? string.Empty;
            if (message.Length == 0) throw new ArgumentException("Az üzenet nem lehet üres.");
            if (message.Length > MaxMessageLength)
                throw new ArgumentException($"Az üzenet legfeljebb {MaxMessageLength} karakter lehet.");

            var (projectName, participants) = await LoadAsync(projectId);
            IEnumerable<Participant> selected;
            switch (dto.Target)
            {
                case "all":
                    selected = participants;
                    break;
                case "roles":
                    var roleIds = dto.RoleIds?.Distinct().ToList() ?? new List<Guid>();
                    if (roleIds.Count == 0) throw new ArgumentException("Legalább egy szerepkört ki kell választani.");
                    selected = participants.Where(p => p.RoleId != null && roleIds.Contains(p.RoleId.Value));
                    break;
                case "users":
                    var userIds = dto.UserIds?.Distinct().ToList() ?? new List<Guid>();
                    if (userIds.Count == 0) throw new ArgumentException("Legalább egy címzettet ki kell választani.");
                    if (userIds.Any(id => participants.All(p => p.UserId != id)))
                        throw new ArgumentException("Csak a projekt résztvevőinek küldhető értesítés.");
                    selected = participants.Where(p => userIds.Contains(p.UserId));
                    break;
                default:
                    throw new ArgumentException("Érvénytelen címzés (all, roles vagy users).");
            }

            var recipients = selected.Select(p => p.UserId).Distinct().Where(id => id != senderId).ToList();
            if (recipients.Count == 0) throw new ArgumentException("A kiválasztott címzésnek nincs címzettje.");

            var sender = await _context.AppUsers.AsNoTracking().Where(u => u.Id == senderId).Select(u => u.Name).FirstAsync();
            await _notifications.NotifyAsync(recipients, NotificationTypes.Broadcast, projectId, $"{sender} – {projectName}: {message}");

            _logger.LogInformation("Projekt-körüzenet elküldve. ProjectId: {ProjectId}, SenderId: {SenderId}, Cél: {Target}, Címzettek: {Count}",
                projectId, senderId, dto.Target, recipients.Count);
            return new BroadcastResultDto(recipients.Count);
        }
    }
}
