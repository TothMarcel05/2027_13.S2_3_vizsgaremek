using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using Okligon_backend.Data;
using Okligon_backend.DTOs.Admin;
using Okligon_backend.Logging;
using Okligon_backend.Models;
using Okligon_backend.Services.Auth;
using Okligon_backend.Services.Notification;
using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading.Tasks;

namespace Okligon_backend.Services.Admin;

public class AdminService : IAdminService
{
    private readonly AppDbContext _context;
    private readonly ILogger<AdminService> _logger;
    private readonly LogFileLocation _logLocation;
    private readonly ISessionValidator _sessionValidator;

    // yyyy-MM-dd HH:mm:ss.fff +00:00 [INF] Kategória: üzenet
    private static readonly Regex LogLine = new(
        @"^(?<ts>\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d{3}) \+00:00 \[(?<lvl>[A-Z]{3})\] (?<rest>.*)$",
        RegexOptions.Compiled);
    private static readonly Regex LogFileName = new(@"^log-\d{8}(_\d{3})?\.txt$", RegexOptions.Compiled);
    private const int MaxLogLimit = 1000;

    private readonly INotificationPublisher _notifications;

    public AdminService(AppDbContext context, ILogger<AdminService> logger, LogFileLocation logLocation, ISessionValidator sessionValidator,
        INotificationPublisher notifications)
    {
        _notifications = notifications;
        _sessionValidator = sessionValidator;
        _context = context;
        _logger = logger;
        _logLocation = logLocation;
    }

    public async Task<List<UserRoleResponseDto>> GetRolesAndPermissionsAsync()
    {
        // A globális admin végpontok kizárólag a globális alapértelmezett szerepköröket kezelik.
        var roles = await _context.AppRoles
            .AsNoTracking()
            .Where(r => r.WorkspaceId == null)
            .Select(r => new { r.Id, r.Name, Permissions = r.Permissions.Select(p => p.Code).ToList() })
            .ToListAsync();

        return roles.Select(r => new UserRoleResponseDto(r.Id, r.Name, r.Permissions)).ToList();
    }

    public async Task<UserRoleResponseDto> CreateRoleAsync(AdminCreateRoleDto dto)
    {
        if (await _context.AppRoles.AnyAsync(r => r.Name == dto.Name && r.WorkspaceId == null))
        {
            _logger.LogWarning("Szerepkör létrehozása sikertelen: a név már foglalt. RoleName: {RoleName}", dto.Name);
            throw new InvalidOperationException("Ez a szerepkör név már foglalt.");
        }

        var newRole = new AppRole
        {
            Id = Guid.NewGuid(),
            Name = dto.Name,
            IsSystem = false,
            CreatedAt = DateTime.UtcNow,
            Permissions = new List<Permission>()
        };

        if (dto.Permissions != null && dto.Permissions.Any())
        {
            var permissions = await _context.Permissions
                .Where(p => dto.Permissions.Contains(p.Code))
                .ToListAsync();

            if (permissions.Count != dto.Permissions.Count)
            {
                _logger.LogWarning(
                    "Szerepkör létrehozásakor néhány megadott jogosultságkód nem létezik az adatbázisban. RoleName: {RoleName}, Kért: {RequestedCount}, Talált: {FoundCount}",
                    dto.Name, dto.Permissions.Count, permissions.Count);
            }

            newRole.Permissions = permissions;
        }

        _context.AppRoles.Add(newRole);
        await _context.SaveChangesAsync();

        var assignedCodes = newRole.Permissions.Select(p => p.Code).ToList();

        _logger.LogInformation(
            "Új szerepkör létrehozva. RoleId: {RoleId}, RoleName: {RoleName}, Jogosultságok: {@Permissions}",
            newRole.Id, newRole.Name, assignedCodes);

        return new UserRoleResponseDto(
            newRole.Id,
            newRole.Name,
            assignedCodes
        );
    }

    public async Task<bool> UpdateRolePermissionsAsync(Guid roleId, UpdateRolePermissionsDto dto)
    {
        var role = await _context.AppRoles
            .Include(r => r.Permissions)
            .FirstOrDefaultAsync(r => r.Id == roleId && r.WorkspaceId == null);

        if (role == null)
        {
            _logger.LogWarning("Szerepkör jogosultságainak frissítése sikertelen: a szerepkör nem található. RoleId: {RoleId}", roleId);
            return false;
        }

        var newPermissions = await _context.Permissions
            .Where(p => dto.Permissions.Contains(p.Code))
            .ToListAsync();

        if (newPermissions.Count != dto.Permissions.Count)
        {
            _logger.LogWarning(
                "Szerepkör frissítésekor érvénytelen jogosultságkódok is érkeztek. RoleId: {RoleId}, Kért: {RequestedCount}, Talált: {FoundCount}",
                roleId, dto.Permissions.Count, newPermissions.Count);
        }

        role.Permissions.Clear();
        foreach (var permission in newPermissions)
        {
            role.Permissions.Add(permission);
        }

        await _context.SaveChangesAsync();

        _logger.LogInformation(
            "Szerepkör jogosultságai frissítve. RoleId: {RoleId}, RoleName: {RoleName}, Új jogosultságok: {@Permissions}",
            role.Id, role.Name, newPermissions.Select(p => p.Code).ToList());

        return true;
    }

    public async Task<IEnumerable<UserAdminViewDto>> GetAllUsersAsync(int page = 1, string? search = null)
    {
        var query = _context.AppUsers.AsNoTracking().AsQueryable();

        if (!string.IsNullOrWhiteSpace(search))
        {
            var searchLower = search.ToLower();
            query = query.Where(u => u.Name.ToLower().Contains(searchLower) || u.Email.ToLower().Contains(searchLower));
        }

        int pageSize = 20;

        var users = await query
            .OrderByDescending(u => u.CreatedAt).ThenBy(u => u.Id)
            .Skip((page - 1) * pageSize)
            .Take(pageSize)
            .ToListAsync();

        return users.Select(u => new UserAdminViewDto(
            u.Id,
            u.Name,
            u.Email,
            u.GlobalRole,
            u.Is2faEnabled,
            u.CreatedAt,
            u.DeletedAt,
            u.AvatarUrl,
            u.IsActive == true,
            u.TwoFactorType,
            u.UpdatedAt,
            u.Bio
        ));
    }

    public async Task<bool> UpdateUserGlobalRoleAsync(Guid userId, UpdateUserGlobalRoleDto dto)
    {
        var user = await _context.AppUsers.FindAsync(userId);
        if (user == null)
        {
            _logger.LogWarning("Globális szerepkör módosítása sikertelen: a felhasználó nem található. UserId: {UserId}", userId);
            return false;
        }

        var oldRole = user.GlobalRole;
        user.GlobalRole = dto.NewGlobalRole;
        user.UpdatedAt = DateTime.UtcNow;

        await _context.SaveChangesAsync();
        _sessionValidator.InvalidateUser(userId);   // a régi szerepkörű token azonnal érvénytelen

        if (oldRole != dto.NewGlobalRole)
            await _notifications.NotifyAsync([userId], NotificationTypes.RoleAssigned, null,
                dto.NewGlobalRole == 2 ? "Rendszeradminisztrátor lettél." : "Megszűnt a rendszeradminisztrátori szerepköröd.");

        _logger.LogWarning(
            "Felhasználó globális szerepköre megváltoztatva! UserId: {UserId}, Régi szerepkör: {OldRole}, Új szerepkör: {NewRole}",
            userId, oldRole, dto.NewGlobalRole);

        return true;
    }

    public async Task<SystemOverviewStatsDto> GetSystemStatsAsync()
    {
        var now = DateTime.UtcNow;
        var week = now.AddDays(-7);
        var month = now.AddDays(-30);

        var tasksByStatus = await _context.ProjectTasks
            .Where(t => t.DeletedAt == null)
            .GroupBy(t => t.Status)
            .Select(g => new TaskStatusCountDto(g.Key, g.Count()))
            .ToListAsync();

        var projectsByStatus = await _context.Projects
            .Where(p => p.DeletedAt == null)
            .GroupBy(p => p.Status)
            .Select(g => new ProjectStatusCountDto(g.Key, g.Count()))
            .ToListAsync();

        var files = _context.StorageNodes.Where(n => n.DeletedAt == null && n.SizeBytes != null);

        return new SystemOverviewStatsDto(
            await _context.AppUsers.CountAsync(),
            await _context.AppUsers.CountAsync(u => u.DeletedAt == null && u.IsActive == true),
            await _context.Workspaces.CountAsync(w => w.DeletedAt == null),
            await _context.Projects.CountAsync(p => p.DeletedAt == null),
            await _context.ProjectTasks.CountAsync(),
            await _context.AppUsers.CountAsync(u => u.DeletedAt == null && u.IsActive != true),
            await _context.AppUsers.CountAsync(u => u.DeletedAt == null && u.GlobalRole == 2),
            await _context.AppUsers.CountAsync(u => u.CreatedAt >= week),
            await _context.AppUsers.CountAsync(u => u.CreatedAt >= month),
            await _context.UserSessions.CountAsync(s => !s.IsRevoked && s.ExpiresAt > now),
            await _context.ChatMessages.CountAsync(m => m.DeletedAt == null),
            await files.CountAsync(),
            (long)(await files.SumAsync(n => (decimal?)n.SizeBytes) ?? 0m),
            tasksByStatus,
            projectsByStatus
        );
    }

    public async Task<AdminSessionPageDto> GetSessionsAsync(int page, int limit, bool activeOnly, Guid currentUserId, string? currentDeviceInfo, Guid? currentSessionId = null)
    {
        var now = DateTime.UtcNow;
        var query = _context.UserSessions.AsNoTracking().AsQueryable();
        if (activeOnly) query = query.Where(s => !s.IsRevoked && s.ExpiresAt > now);

        var total = await query.CountAsync();
        var rows = await query
            .OrderByDescending(s => s.UpdatedAt ?? s.CreatedAt).ThenBy(s => s.Id)
            .Skip((page - 1) * limit)
            .Take(limit)
            .Select(s => new
            {
                s.Id, s.UserId, s.User.Name, s.User.Email, s.DeviceInfo, s.IpAddress,
                s.IsRevoked, s.ExpiresAt, s.CreatedAt, s.UpdatedAt
            })
            .ToListAsync();

        // Az új tokenek "sid" claimet hordoznak; régebbi tokennél a hívó legutóbb használt,
        // aktív, azonos eszközinfós munkamenete számít "jelenleginek".
        Guid? currentId = currentSessionId;
        if (currentId == null && currentDeviceInfo != null)
        {
            currentId = await _context.UserSessions.AsNoTracking()
                .Where(s => s.UserId == currentUserId && s.DeviceInfo == currentDeviceInfo && !s.IsRevoked && s.ExpiresAt > now)
                .OrderByDescending(s => s.UpdatedAt ?? s.CreatedAt)
                .Select(s => (Guid?)s.Id)
                .FirstOrDefaultAsync();
        }

        var items = rows.Select(s => new AdminSessionDto(
            s.Id, s.UserId, s.Name, s.Email, s.DeviceInfo, s.IpAddress,
            s.IsRevoked, s.ExpiresAt <= now, s.Id == currentId, s.ExpiresAt, s.CreatedAt, s.UpdatedAt)).ToList();

        return new AdminSessionPageDto(items, total, page, limit);
    }

    public async Task<int> RevokeUserSessionsAsync(Guid userId)
    {
        if (!await _context.AppUsers.AnyAsync(u => u.Id == userId))
            throw new KeyNotFoundException("A megadott felhasználó nem található.");

        var affected = await _context.UserSessions
            .Where(s => s.UserId == userId && !s.IsRevoked)
            .ExecuteUpdateAsync(s => s
                .SetProperty(x => x.IsRevoked, true)
                .SetProperty(x => x.UpdatedAt, DateTime.UtcNow));
        _sessionValidator.InvalidateUser(userId);

        _logger.LogWarning("Felhasználó összes munkamenete visszavonva. UserId: {UserId}, Lezárt munkamenetek: {Count}", userId, affected);
        return affected;
    }

    public async Task<LogViewDto> GetLogsAsync(string? file, string? level, string? search, int limit)
    {
        limit = Math.Clamp(limit, 1, MaxLogLimit);

        if (!string.IsNullOrWhiteSpace(file) && !LogFileName.IsMatch(file))
            throw new ArgumentException("Érvénytelen naplófájlnév.");

        var dir = new DirectoryInfo(_logLocation.Directory);
        var files = dir.Exists
            ? dir.GetFiles("log-*.txt")
                .Where(f => LogFileName.IsMatch(f.Name))
                .OrderByDescending(f => f.Name, StringComparer.Ordinal)
                .ToList()
            : new List<FileInfo>();

        var summaries = files.Select(f => new LogFileDto(f.Name, f.Length, f.LastWriteTimeUtc)).ToList();

        var target = string.IsNullOrWhiteSpace(file) ? files.FirstOrDefault() : files.FirstOrDefault(f => f.Name == file);
        if (!string.IsNullOrWhiteSpace(file) && target == null)
            throw new KeyNotFoundException("A naplófájl nem található.");
        if (target == null)
            return new LogViewDto(string.Empty, summaries, 0, 0, false, new List<LogEntryDto>());

        var entries = new List<LogEntryDto>();
        string? ts = null, lvl = null, category = null;
        StringBuilder? message = null;

        void Flush()
        {
            if (lvl == null) return;
            DateTime? parsed = DateTime.TryParse(ts, CultureInfo.InvariantCulture,
                DateTimeStyles.AssumeUniversal | DateTimeStyles.AdjustToUniversal, out var t) ? t : null;
            entries.Add(new LogEntryDto(parsed, lvl, category ?? string.Empty, message?.ToString() ?? string.Empty));
        }

        // A fájlt az írás közben is olvashatjuk (FileShare.ReadWrite).
        await using (var stream = new FileStream(target.FullName, FileMode.Open, FileAccess.Read, FileShare.ReadWrite))
        using (var reader = new StreamReader(stream, Encoding.UTF8))
        {
            string? line;
            while ((line = await reader.ReadLineAsync()) != null)
            {
                var m = LogLine.Match(line);
                if (m.Success)
                {
                    Flush();
                    ts = m.Groups["ts"].Value;
                    lvl = m.Groups["lvl"].Value;
                    var rest = m.Groups["rest"].Value;
                    var split = rest.IndexOf(": ", StringComparison.Ordinal);
                    category = split > 0 ? rest[..split] : string.Empty;
                    message = new StringBuilder(split > 0 ? rest[(split + 2)..] : rest);
                }
                else if (message != null)
                {
                    message.Append('\n').Append(line); // kivétel / többsoros üzenet folytatása
                }
            }
        }
        Flush();

        var total = entries.Count;
        IEnumerable<LogEntryDto> filtered = entries;
        if (!string.IsNullOrWhiteSpace(level))
        {
            var wanted = level.Trim().ToUpperInvariant();
            filtered = filtered.Where(e => e.Level == wanted);
        }
        if (!string.IsNullOrWhiteSpace(search))
        {
            filtered = filtered.Where(e =>
                e.Message.Contains(search, StringComparison.OrdinalIgnoreCase) ||
                e.Category.Contains(search, StringComparison.OrdinalIgnoreCase));
        }

        var matched = filtered.ToList();
        var page = matched.Skip(Math.Max(0, matched.Count - limit)).ToList(); // a legfrissebb `limit` bejegyzés, időrendben
        return new LogViewDto(target.Name, summaries, total, matched.Count, matched.Count > page.Count, page);
    }

    public async Task<bool> ToggleUserStatusAsync(Guid userId)
    {
        var user = await _context.AppUsers.FindAsync(userId);
        if (user == null || user.DeletedAt != null)
        {
            _logger.LogWarning("Felhasználói státusz váltása sikertelen: a felhasználó nem található vagy törölt. UserId: {UserId}", userId);
            return false;
        }

        user.IsActive = !user.IsActive;
        user.UpdatedAt = DateTime.UtcNow;

        // Felfüggesztéskor minden munkamenet azonnal lezárul, így a refresh token sem használható tovább.
        // A már kiadott access tokent a kérésenkénti munkamenet-ellenőrzés (SessionValidator) is azonnal elutasítja.
        if (user.IsActive != true)
        {
            foreach (var s in await _context.UserSessions.Where(s => s.UserId == userId && !s.IsRevoked).ToListAsync())
            {
                s.IsRevoked = true;
                s.UpdatedAt = user.UpdatedAt;
            }
        }

        await _context.SaveChangesAsync();
        _sessionValidator.InvalidateUser(userId);

        _logger.LogInformation(
            "Felhasználói fiók státusza módosítva. UserId: {UserId}, Új állapot: {NewStatus}",
            userId, user.IsActive == true ? "Active" : "Suspended");

        return true;
    }

    public async Task<bool> RemoveUserAsync(Guid userId)
    {
        var user = await _context.AppUsers.FindAsync(userId);
        if (user == null)
        {
            _logger.LogWarning("Felhasználó végleges törlése sikertelen: a felhasználó nem található. UserId: {UserId}", userId);
            return false;
        }

        _context.AppUsers.Remove(user);
        await _context.SaveChangesAsync();

        _logger.LogWarning("Felhasználó véglegesen törölve az adatbázisból (Hard Delete). UserId: {UserId}", userId);

        return true;
    }
}