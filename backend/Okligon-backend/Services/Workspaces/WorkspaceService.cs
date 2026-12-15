using Microsoft.EntityFrameworkCore;
using Okligon_backend.Services.Storage;
using Microsoft.Extensions.Logging;
using Okligon_backend.Authorization;
using Okligon_backend.Data;
using Okligon_backend.DTOs.Admin;
using Okligon_backend.DTOs.Workspace;
using Okligon_backend.Models;
using Okligon_backend.Services.Notification;
using Okligon_backend.Services.Projects;
using Okligon_backend.Services.Token;
using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;

namespace Okligon_backend.Services.Workspaces
{
    public class WorkspaceService : IWorkspaceService
    {
        private readonly AppDbContext _context;
        private readonly ITokenService _tokenService;
        private readonly ILogger<WorkspaceService> _logger;

        private readonly INotificationPublisher _notifications;

        public WorkspaceService(AppDbContext context, ITokenService tokenService, ILogger<WorkspaceService> logger,
            INotificationPublisher notifications)
        {
            _notifications = notifications;
            _context = context;
            _tokenService = tokenService;
            _logger = logger;
        }

        public async Task<List<WorkspaceResponseDto>> GetUserWorkspacesAsync(Guid userId, int page = 1, int limit = 20)
        {
            var userExists = await _context.AppUsers.AnyAsync(u => u.Id == userId);
            if (!userExists)
            {
                _logger.LogWarning("Munkaterületek lekérdezése sikertelen: nem létező felhasználó. UserId: {UserId}", userId);
                throw new KeyNotFoundException("Nem létezik a felhasználó!");
            }

            return await _context.Workspaces
                .AsNoTracking()
                .Where(w => w.DeletedAt == null && (w.OwnerId == userId || w.WorkspaceMembers.Any(m => m.UserId == userId)))
                // Stabil lapozás: azonos sorrend minden oldalon.
                .OrderBy(w => w.CreatedAt).ThenBy(w => w.Id)
                .Skip((page - 1) * limit)
                .Take(limit)
                .Select(w => new WorkspaceResponseDto(w.Id, w.Name, w.OwnerId))
                .ToListAsync();
        }

        public async Task<WorkspaceDataResponseDto> CreateWorkspaceAsync(Guid userId, CreateWorkspaceDto dto)
        {
            var existingWorkspace = await _context.Workspaces
                .FirstOrDefaultAsync(w => w.Name == dto.workspaceName && w.OwnerId == userId && w.DeletedAt == null);

            if (existingWorkspace != null)
            {
                _logger.LogWarning("Munkaterület létrehozása elutasítva: duplikált név a felhasználónál. UserId: {UserId}, WorkspaceName: {WorkspaceName}",
                    userId, dto.workspaceName);
                throw new InvalidOperationException("Már létezik ilyen nevű munkaterület ehhez a felhasználóhoz!");
            }

            var now = DateTime.UtcNow;
            var workspace = new Workspace
            {
                Id = Guid.NewGuid(),
                Name = dto.workspaceName,
                OwnerId = userId,
                CreatedAt = now,
                Description = dto.description,
                StorageQuotaBytes = 1073741824 // pl. 1 GB alapértelmezett kvóta
            };

            _context.Workspaces.Add(workspace);

            // Tulajdonos hozzáadása a WorkspaceMembers táblához Owner szerepkörrel
            var ownerRole = await _context.AppRoles.AsNoTracking().FirstOrDefaultAsync(r => r.Name == "Owner" && r.WorkspaceId == null);
            if (ownerRole != null)
            {
                _context.WorkspaceMembers.Add(new WorkspaceMember
                {
                    WorkspaceId = workspace.Id,
                    UserId = userId,
                    RoleId = ownerRole.Id,
                    JoinedAt = now
                });
            }

            await _context.SaveChangesAsync();

            var user = await _context.AppUsers.AsNoTracking().FirstOrDefaultAsync(u => u.Id == userId);

            _logger.LogInformation("Új munkaterület létrehozva. WorkspaceId: {WorkspaceId}, OwnerId: {UserId}", workspace.Id, userId);

            return new WorkspaceDataResponseDto(
                workspace.Id, workspace.Name, workspace.OwnerId, user?.Name ?? "Ismeretlen", workspace.StorageQuotaBytes
            );
        }

        public async Task EnsureWorkspaceAccessAsync(Guid workspaceId, Guid userId)
        {
            var access = await _context.Workspaces
                .AsNoTracking()
                .Where(w => w.Id == workspaceId && w.DeletedAt == null)
                .Select(w => new { IsMember = w.OwnerId == userId || w.WorkspaceMembers.Any(m => m.UserId == userId) })
                .FirstOrDefaultAsync();

            if (access == null)
                throw new KeyNotFoundException("A megadott munkaterület nem található.");

            if (!access.IsMember)
            {
                _logger.LogWarning("Jogosulatlan munkaterület-lekérdezés! UserId: {UserId}, WorkspaceId: {WorkspaceId}", userId, workspaceId);
                throw new UnauthorizedAccessException("Nincs hozzáférésed ehhez a munkaterülethez!");
            }
        }

        public async Task<WorkspaceDataResponseDto?> GetWorkspaceDataAsync(Guid workspaceId)
        {
            var data = await _context.Workspaces
                .AsNoTracking()
                .Where(w => w.Id == workspaceId && w.DeletedAt == null)
                .Select(w => new WorkspaceDataResponseDto(w.Id, w.Name, w.OwnerId, w.Owner.Name, w.StorageQuotaBytes))
                .FirstOrDefaultAsync();

            if (data == null)
            {
                _logger.LogDebug("Munkaterület adatok lekérdezése: nem található rekord. WorkspaceId: {WorkspaceId}", workspaceId);
            }

            return data;
        }

        public async Task<List<WorkspaceProjectResponseDto>> GetWorkspaceProjectsAsync(Guid workspaceId, int page = 1, int limit = 20, sbyte? status = null)
        {
            var query = _context.Projects
                .AsNoTracking()
                .Where(p => p.WorkspaceId == workspaceId && p.DeletedAt == null);

            if (status.HasValue) query = query.Where(p => p.Status == status.Value);

            // Rendezés nélkül a lapozás nem determinisztikus
            return await query
                .OrderBy(p => p.CreatedAt)
                .ThenBy(p => p.Id)
                .Skip((page - 1) * limit)
                .Take(limit)
                .Select(p => new WorkspaceProjectResponseDto(p.WorkspaceId, p.Id, p.Name, p.Status, p.Description, p.Deadline, p.Code, p.Color))
                .ToListAsync();
        }

        public async Task<List<WorkspaceMemberResponseDto>> GetWorkspaceMembersAsync(Guid workspaceId, int page = 1, int limit = 50, Guid? role = null)
        {
            var query = _context.WorkspaceMembers
                .AsNoTracking()
                .Where(p => p.WorkspaceId == workspaceId);

            if (role.HasValue) query = query.Where(p => p.RoleId == role.Value);

            return await query
                .OrderBy(p => p.JoinedAt).ThenBy(p => p.UserId)
                .Skip((page - 1) * limit)
                .Take(limit)
                .Select(p => new WorkspaceMemberResponseDto(p.WorkspaceId, p.UserId, p.User.Name, p.RoleId, p.JoinedAt, p.User.AvatarUrl, p.User.Bio))
                .ToListAsync();
        }

        public async Task<WorkspaceProjectResponseDto> CreateProjectAsync(Guid workspaceId, CreateProjectDto dto)
        {
            if (!await _context.Workspaces.AnyAsync(w => w.Id == workspaceId && w.DeletedAt == null))
                throw new KeyNotFoundException("A megadott munkaterület nem található.");

            if (dto.name.Length > 255)
                throw new ArgumentException("A projekt neve legfeljebb 255 karakter lehet.");

            var code = ProjectVisual.NormalizeCode(dto.code);
            var color = dto.color == null ? ProjectVisual.DefaultColor : ProjectVisual.NormalizeColor(dto.color);

            if (dto.ownerId.HasValue && !await _context.AppUsers.AnyAsync(u =>
                    u.Id == dto.ownerId && u.DeletedAt == null
                    && _context.Workspaces.Any(w => w.Id == workspaceId
                        && (w.OwnerId == u.Id || w.WorkspaceMembers.Any(m => m.UserId == u.Id)))))
                throw new ArgumentException("A projekt felelősének a munkaterület tagjának kell lennie.");

            var project = new Project
            {
                WorkspaceId = workspaceId,
                Name = dto.name,
                Code = code,
                Color = color,
                Description = dto.description,
                Deadline = dto.deadline,
                OwnerId = dto.ownerId,
                Status = 1,
                CreatedAt = DateTime.UtcNow
            };
            _context.Projects.Add(project);
            await _context.SaveChangesAsync();

            // A projekt saját mappát kap a munkaterület "Projektek" gyökérmappájában
            await ProjectFolders.EnsureFolderAsync(_context, project, dto.ownerId);

            _logger.LogInformation(
                "Új projekt létrehozva a munkaterületen belül. ProjectId: {ProjectId}, WorkspaceId: {WorkspaceId}, OwnerId: {OwnerId}",
                project.Id, workspaceId, dto.ownerId);

            return new WorkspaceProjectResponseDto(project.WorkspaceId, project.Id, project.Name, project.Status, project.Description, project.Deadline, project.Code, project.Color);
        }

        public async Task<string> SwitchWorkspaceAsync(Guid userId, Guid workspaceId, Guid? sessionId = null)
        {
            var user = await _context.AppUsers.FirstOrDefaultAsync(u => u.Id == userId && u.DeletedAt == null && u.IsActive == true);
            var workspaceExists = await _context.Workspaces.AnyAsync(w => w.Id == workspaceId && w.DeletedAt == null);
            if (!workspaceExists) throw new KeyNotFoundException("A munkaterület nem található!");

            if (user == null)
            {
                _logger.LogWarning("Munkaterület-váltás sikertelen: érvénytelen vagy törölt felhasználó. UserId: {UserId}, WorkspaceId: {WorkspaceId}",
                    userId, workspaceId);
                throw new UnauthorizedAccessException("Érvénytelen felhasználó!");
            }

            var rolesNPermissions = new Dictionary<string, List<string>>();

            // 1. Workspace-szintű jogosultságok lekérése
            var workspaceMembership = await _context.WorkspaceMembers
                .Where(m => m.UserId == userId && m.WorkspaceId == workspaceId)
                .Select(m => new
                {
                    Permissions = m.Role.Permissions.Select(p => p.Code).ToList()
                })
                .FirstOrDefaultAsync();

            // Ha nem tagja a workspace-nek és nem is SystemAdmin, utasítsuk el
            if (workspaceMembership == null && user.GlobalRole != 2)
            {
                _logger.LogWarning("Jogosulatlan munkaterület-belépési kísérlet! UserId: {UserId}, WorkspaceId: {WorkspaceId}", userId, workspaceId);
                throw new UnauthorizedAccessException("Nincs hozzáférésed ehhez a munkaterülethez!");
            }

            if (workspaceMembership != null)
            {
                rolesNPermissions[workspaceId.ToString()] = workspaceMembership.Permissions.Distinct().ToList();
            }
            else if (user.GlobalRole == 2)
            {
                _logger.LogInformation("SystemAdmin globális jogosultsággal lépett be a munkaterületre. UserId: {UserId}, WorkspaceId: {WorkspaceId}",
                    userId, workspaceId);
            }

            // 2. Projekt-szintű jogosultságok lekérése az adott workspace-en belül
            var projectMemberships = await _context.ProjectMembers
                .Where(pm => pm.UserId == userId && pm.WorkspaceId == workspaceId)
                .Select(pm => new
                {
                    pm.ProjectId,
                    Permissions = pm.Role.Permissions.Select(p => p.Code).ToList()
                })
                .ToListAsync();

            foreach (var projectGroup in projectMemberships.GroupBy(pm => pm.ProjectId))
            {
                rolesNPermissions[projectGroup.Key.ToString()] = projectGroup
                    .SelectMany(pm => pm.Permissions)
                    .Distinct()
                    .ToList();
            }

            _logger.LogDebug("Munkaterület token kiállítva. UserId: {UserId}, WorkspaceId: {WorkspaceId}, ProjektekSzáma: {ProjectCount}",
                userId, workspaceId, rolesNPermissions.Count);

            return _tokenService.GenerateWorkspaceToken(user, workspaceId, rolesNPermissions, sessionId);
        }

        public async Task<bool> DeleteWorkspaceAsync(Guid workspaceId)
        {
            var workspace = await _context.Workspaces.FirstOrDefaultAsync(w => w.Id == workspaceId && w.DeletedAt == null);
            if (workspace == null)
            {
                _logger.LogWarning("Munkaterület törlése sikertelen: a munkaterület nem található. WorkspaceId: {WorkspaceId}", workspaceId);
                return false;
            }

            workspace.DeletedAt = DateTime.UtcNow;
            await _context.SaveChangesAsync();

            _logger.LogWarning("Munkaterület lomtárba helyezve (soft delete)! WorkspaceId: {WorkspaceId}, OwnerId: {OwnerId}", workspaceId, workspace.OwnerId);

            return true;
        }

        public async Task<WorkspaceStorageUsageResponseDto?> GetWorkspaceStorageAsync(Guid workspaceId)
        {
            var workspace = await _context.Workspaces
                .AsNoTracking()
                .FirstOrDefaultAsync(w => w.Id == workspaceId && w.DeletedAt == null);

            if (workspace == null)
            {
                _logger.LogDebug("Tárhely-használat lekérdezése: nem található munkaterület. WorkspaceId: {WorkspaceId}", workspaceId);
                return null;
            }

            var usedBytes = await _context.StorageNodes
                .Where(n => n.WorkspaceId == workspaceId && n.DeletedAt == null && n.Type == 2)
                .SumAsync(n => (long)(n.SizeBytes ?? 0));

            return new WorkspaceStorageUsageResponseDto(workspace.Id, workspace.Name, (ulong)usedBytes);
        }

        public async Task<WorkspaceDataChangeResponseDto?> UpdateWorkspaceAsync(Guid workspaceId, WorkspaceDataChangeDto dto)
        {
            var workspace = await _context.Workspaces.FindAsync(workspaceId);
            if (workspace == null)
            {
                _logger.LogWarning("Munkaterület adatainak módosítása sikertelen: nem található. WorkspaceId: {WorkspaceId}", workspaceId);
                return null;
            }

            workspace.Name = dto.workspaceName;
            workspace.Description = dto.description;
            await _context.SaveChangesAsync();

            _logger.LogInformation("Munkaterület adatai frissítve. WorkspaceId: {WorkspaceId}", workspace.Id);

            return new WorkspaceDataChangeResponseDto(workspace.Id, workspace.Name, workspace.Description);
        }

        public async Task<WorkspaceOwnerChangeResponseDto?> ChangeWorkspaceOwnerAsync(Guid workspaceId, WorkspaceOwnerChangeDto dto)
        {
            var workspace = await _context.Workspaces.FindAsync(workspaceId);
            if (workspace == null)
            {
                _logger.LogWarning("Tulajdonosváltás sikertelen: a munkaterület nem található. WorkspaceId: {WorkspaceId}", workspaceId);
                return null;
            }

            var newOwner = await _context.AppUsers.FindAsync(dto.newOwnerId);
            if (newOwner == null)
            {
                _logger.LogWarning("Tulajdonosváltás sikertelen: az új tulajdonos nem található. WorkspaceId: {WorkspaceId}, NewOwnerId: {NewOwnerId}",
                    workspaceId, dto.newOwnerId);
                throw new KeyNotFoundException("A megadott új tulajdonos nem található!");
            }

            var membership = await _context.WorkspaceMembers.FirstOrDefaultAsync(m => m.WorkspaceId == workspaceId && m.UserId == dto.newOwnerId);
            if (membership == null)
            {
                _logger.LogWarning("Tulajdonosváltás elutasítva: az új tulajdonos nem tagja a munkaterületnek. WorkspaceId: {WorkspaceId}, NewOwnerId: {NewOwnerId}",
                    workspaceId, dto.newOwnerId);
                throw new ArgumentException("Az új tulajdonosnak a munkaterület tagjának kell lennie.");
            }

            var oldOwnerId = workspace.OwnerId;
            workspace.OwnerId = dto.newOwnerId;

            // Az új tulajdonos "Owner", a korábbi tulajdonos "Admin" szerepkört kap.
            var roles = await _context.AppRoles.AsNoTracking()
                .Where(r => r.WorkspaceId == null && (r.Name == "Owner" || r.Name == "Admin"))
                .ToDictionaryAsync(r => r.Name, r => r.Id);

            membership.RoleId = roles["Owner"];

            if (oldOwnerId != dto.newOwnerId)
            {
                var oldMembership = await _context.WorkspaceMembers.FirstOrDefaultAsync(m => m.WorkspaceId == workspaceId && m.UserId == oldOwnerId);
                if (oldMembership != null) oldMembership.RoleId = roles["Admin"];
            }

            await _context.SaveChangesAsync();

            _logger.LogWarning(
                "Munkaterület tulajdonosa megváltoztatva! WorkspaceId: {WorkspaceId}, RégiTulajdonos: {OldOwnerId}, ÚjTulajdonos: {NewOwnerId}",
                workspaceId, oldOwnerId, dto.newOwnerId);

            if (oldOwnerId != dto.newOwnerId)
            {
                await _notifications.NotifyAsync([dto.newOwnerId], NotificationTypes.RoleAssigned, workspaceId,
                    $"Te lettél a(z) {workspace.Name} munkaterület tulajdonosa.");
                await _notifications.NotifyAsync([oldOwnerId], NotificationTypes.RoleAssigned, workspaceId,
                    $"Átkerült a(z) {workspace.Name} munkaterület tulajdonjoga; az új szerepköröd: Admin.");
            }

            return new WorkspaceOwnerChangeResponseDto(
                workspace.Id, workspace.Name, newOwner.Id, newOwner.Name, membership.RoleId
            );
        }

        // ---- Munkaterület-specifikus szerepkörök ----

        public async Task<List<UserRoleResponseDto>> GetWorkspaceRolesAsync(Guid workspaceId, bool isSystemAdmin)
        {
            if (!await _context.Workspaces.AnyAsync(w => w.Id == workspaceId && w.DeletedAt == null))
                throw new KeyNotFoundException("A megadott munkaterület nem található.");

            var roles = await _context.AppRoles.AsNoTracking()
                .Where(r => r.WorkspaceId == null || r.WorkspaceId == workspaceId)
                .OrderBy(r => r.WorkspaceId != null).ThenBy(r => r.Name)
                .Select(r => new
                {
                    r.Id, r.Name, r.WorkspaceId,
                    Permissions = r.Permissions.Select(p => p.Code).ToList()
                })
                .ToListAsync();

            // Az alapértelmezett (globális) szerepkörök csak a globális adminnak szerkeszthetők
            return roles.Select(r => new UserRoleResponseDto(
                r.Id, r.Name, r.Permissions,
                IsDefault: r.WorkspaceId == null,
                IsReadOnly: r.WorkspaceId == null && !isSystemAdmin,
                WorkspaceId: r.WorkspaceId)).ToList();
        }

        public async Task<UserRoleResponseDto> CreateWorkspaceRoleAsync(Guid callerId, bool isSystemAdmin, Guid workspaceId, AdminCreateRoleDto dto)
        {
            if (!await _context.Workspaces.AnyAsync(w => w.Id == workspaceId && w.DeletedAt == null))
                throw new KeyNotFoundException("A megadott munkaterület nem található.");

            var name = (dto.Name ?? string.Empty).Trim();
            if (name.Length == 0 || name.Length > 100)
                throw new ArgumentException("A szerepkör neve kötelező, legfeljebb 100 karakter lehet.");

            // A név nem ütközhet sem a globális, sem a munkaterület többi szerepkörével
            if (await _context.AppRoles.AnyAsync(r => r.Name == name && (r.WorkspaceId == null || r.WorkspaceId == workspaceId)))
                throw new InvalidOperationException("Ez a szerepkör név már foglalt.");

            var permissions = await ResolveCustomRolePermissionsAsync(callerId, isSystemAdmin, workspaceId, dto.Permissions);

            var role = new AppRole
            {
                Id = Guid.NewGuid(),
                WorkspaceId = workspaceId,
                Name = name,
                IsSystem = false,
                CreatedAt = DateTime.UtcNow,
                Permissions = permissions
            };
            _context.AppRoles.Add(role);
            await _context.SaveChangesAsync();

            _logger.LogInformation("Munkaterület-szerepkör létrehozva. WorkspaceId: {WorkspaceId}, RoleId: {RoleId}, RoleName: {RoleName}",
                workspaceId, role.Id, role.Name);

            return new UserRoleResponseDto(role.Id, role.Name, permissions.Select(p => p.Code).ToList(),
                IsDefault: false, IsReadOnly: false, WorkspaceId: workspaceId);
        }

        public async Task UpdateWorkspaceRolePermissionsAsync(Guid callerId, bool isSystemAdmin, Guid workspaceId, Guid roleId, UpdateRolePermissionsDto dto)
        {
            var role = await LoadCustomRoleAsync(workspaceId, roleId, track: true);

            // A szerkesztett szerepkör jelenlegi jogosultságait is le kell fednie a hívónak
            if (!isSystemAdmin)
                await _context.EnsureCallerCoversRolesAsync(callerId, workspaceId, null, roleId);

            var permissions = await ResolveCustomRolePermissionsAsync(callerId, isSystemAdmin, workspaceId, dto.Permissions);

            role.Permissions.Clear();
            foreach (var permission in permissions) role.Permissions.Add(permission);
            await _context.SaveChangesAsync();

            _logger.LogInformation("Munkaterület-szerepkör jogosultságai frissítve. WorkspaceId: {WorkspaceId}, RoleId: {RoleId}, Jogosultságok: {@Permissions}",
                workspaceId, roleId, permissions.Select(p => p.Code).ToList());
        }

        public async Task DeleteWorkspaceRoleAsync(Guid workspaceId, Guid roleId)
        {
            var role = await LoadCustomRoleAsync(workspaceId, roleId, track: true);

            if (await _context.WorkspaceMembers.AnyAsync(m => m.RoleId == roleId)
                || await _context.ProjectMembers.AnyAsync(m => m.RoleId == roleId))
                throw new InvalidOperationException("A szerepkör nem törölhető, mert még van, akihez hozzá van rendelve.");

            _context.AppRoles.Remove(role);
            await _context.SaveChangesAsync();

            _logger.LogWarning("Munkaterület-szerepkör törölve. WorkspaceId: {WorkspaceId}, RoleId: {RoleId}, RoleName: {RoleName}",
                workspaceId, roleId, role.Name);
        }

        // Csak a munkaterület saját szerepköre szerkeszthető; a globális alapértelmezett szerepkör tiltott (403),
        // másik munkaterület szerepköre pedig nem létezőnek számít (404).
        private async Task<AppRole> LoadCustomRoleAsync(Guid workspaceId, Guid roleId, bool track)
        {
            var query = _context.AppRoles.Include(r => r.Permissions).AsQueryable();
            var role = await query.FirstOrDefaultAsync(r => r.Id == roleId && (r.WorkspaceId == null || r.WorkspaceId == workspaceId))
                ?? throw new KeyNotFoundException("A szerepkör nem található.");

            if (role.WorkspaceId == null)
                throw new UnauthorizedAccessException("Az alapértelmezett szerepkörök csak a globális adminisztrátorok számára szerkeszthetők.");

            return role;
        }

        private async Task<List<Permission>> ResolveCustomRolePermissionsAsync(Guid callerId, bool isSystemAdmin, Guid workspaceId, List<string>? codes)
        {
            var requested = (codes ?? new List<string>()).Distinct().ToList();
            if (requested.Any(c => c.StartsWith("system.", StringComparison.Ordinal)))
                throw new ArgumentException("Munkaterületi szerepkörhöz rendszerszintű jogosultság nem adható.");

            var permissions = await _context.Permissions.Where(p => requested.Contains(p.Code)).ToListAsync();
            if (permissions.Count != requested.Count)
                throw new ArgumentException("Ismeretlen jogosultságkód.");

            if (!isSystemAdmin)
            {
                var callerPermissions = await _context.WorkspaceMembers
                    .Where(m => m.WorkspaceId == workspaceId && m.UserId == callerId)
                    .SelectMany(m => m.Role.Permissions.Select(p => p.Code))
                    .ToListAsync();

                if (requested.Except(callerPermissions).Any())
                    throw new UnauthorizedAccessException("Nem adhatsz olyan jogosultságot, amellyel te magad nem rendelkezel.");
            }

            return permissions;
        }

        public async Task EnsureCanManageMemberAsync(Guid callerId, Guid workspaceId, Guid memberId, Guid? newRoleId = null)
        {
            // A tag jelenlegi szerepköre is számít. A tulajdonos kivétel: őt a 409-es védelem kezeli.
            var roleIds = await _context.WorkspaceMembers
                .Where(m => m.WorkspaceId == workspaceId && m.UserId == memberId && m.Workspace.OwnerId != memberId)
                .Select(m => m.RoleId)
                .ToListAsync();

            if (newRoleId.HasValue) roleIds.Add(newRoleId.Value);

            await _context.EnsureCallerCoversRolesAsync(callerId, workspaceId, null, roleIds.ToArray());
        }

        public async Task<WorkspaceMemberRoleChangeResponseDto?> UpdateMemberRoleAsync(Guid workspaceId, Guid userId, WorkspaceMemberRoleChangeDto dto)
        {
            var membership = await _context.WorkspaceMembers
                .Include(m => m.User)
                .Include(m => m.Workspace)
                .FirstOrDefaultAsync(m => m.WorkspaceId == workspaceId && m.UserId == userId);

            if (membership == null)
            {
                _logger.LogWarning("Munkaterület-tag szerepkörének módosítása sikertelen: a tagság nem található. WorkspaceId: {WorkspaceId}, UserId: {UserId}",
                    workspaceId, userId);
                return null;
            }

            // Csak globális szerepkör vagy a munkaterület saját egyedi szerepköre osztható ki.
            await _context.EnsureRoleAssignableInWorkspaceAsync(workspaceId, dto.roleId);

            // A tulajdonos szerepköre csak "Owner"-re állítható (pl. tulajdonosváltás után), egyébként nem módosítható.
            if (membership.Workspace.OwnerId == userId
                && dto.roleId != membership.RoleId
                && !await _context.AppRoles.AnyAsync(r => r.Id == dto.roleId && r.Name == "Owner" && r.WorkspaceId == null))
            {
                _logger.LogWarning("A tulajdonos szerepkörének módosítása elutasítva. WorkspaceId: {WorkspaceId}, UserId: {UserId}", workspaceId, userId);
                throw new InvalidOperationException("A munkaterület tulajdonosának szerepköre nem módosítható. Előbb ruházd át a tulajdonjogot.");
            }

            var oldRoleId = membership.RoleId;
            membership.RoleId = dto.roleId;
            await _context.SaveChangesAsync();

            if (oldRoleId != dto.roleId)
            {
                var roleName = await _context.AppRoles.Where(r => r.Id == dto.roleId).Select(r => r.Name).FirstAsync();
                await _notifications.NotifyAsync([userId], NotificationTypes.RoleAssigned, workspaceId,
                    $"Új szerepkört kaptál a(z) {membership.Workspace.Name} munkaterületen: {roleName}");
            }

            _logger.LogInformation(
                "Munkaterület-tag szerepköre módosítva. WorkspaceId: {WorkspaceId}, UserId: {UserId}, RégiRoleId: {OldRoleId}, ÚjRoleId: {NewRoleId}",
                workspaceId, userId, oldRoleId, dto.roleId);

            return new WorkspaceMemberRoleChangeResponseDto(
                membership.WorkspaceId, membership.Workspace.Name, membership.UserId, membership.User.Name, membership.RoleId
            );
        }

        public async Task<bool> RemoveMemberAsync(Guid workspaceId, Guid userId, bool notify = false)
        {
            var membership = await _context.WorkspaceMembers
                .Include(m => m.Workspace)
                .FirstOrDefaultAsync(m => m.WorkspaceId == workspaceId && m.UserId == userId);

            if (membership == null)
            {
                _logger.LogWarning("Tag eltávolítása a munkaterületről sikertelen: a tagság nem található. WorkspaceId: {WorkspaceId}, UserId: {UserId}",
                    workspaceId, userId);
                return false;
            }

            if (membership.Workspace.OwnerId == userId)
            {
                _logger.LogWarning("A tulajdonos eltávolítása elutasítva. WorkspaceId: {WorkspaceId}, UserId: {UserId}", workspaceId, userId);
                throw new InvalidOperationException("A munkaterület tulajdonosa nem távolítható el. Előbb ruházd át a tulajdonjogot.");
            }

            _context.WorkspaceMembers.Remove(membership);

            // A munkaterülethez tartozó projekt- és csevegőszoba-tagságok is megszűnnek (egy tranzakcióban).
            _context.ProjectMembers.RemoveRange(await _context.ProjectMembers
                .Where(m => m.WorkspaceId == workspaceId && m.UserId == userId)
                .ToListAsync());
            _context.ChatRoomMembers.RemoveRange(await _context.ChatRoomMembers
                .Where(m => m.Room.WorkspaceId == workspaceId && m.UserId == userId)
                .ToListAsync());

            await _context.SaveChangesAsync();

            if (notify)
                await _notifications.NotifyAsync([userId], NotificationTypes.AccessRemoved, workspaceId,
                    $"Eltávolítottak a(z) {membership.Workspace.Name} munkaterületről.");

            _logger.LogInformation("Tag eltávolítva a munkaterületről. WorkspaceId: {WorkspaceId}, UserId: {UserId}", workspaceId, userId);

            return true;
        }

        public async Task<ReserveTaskResultDto> ReserveTaskAsync(ReserveTaskDto dto)
        {
            // 1. Aktív felhasználó ellenőrzése
            var user = await _context.AppUsers
    .FirstOrDefaultAsync(u => u.Id == dto.assigneeId && u.DeletedAt == null && u.IsActive == true);

            if (user == null)
            {
                _logger.LogWarning("Feladat lefoglalása sikertelen: nem létező felhasználó. TaskId: {TaskId}, UserId: {UserId}", dto.id, dto.assigneeId);
                throw new KeyNotFoundException("Nem található a felhasználó!");
            }

            // 2. Feladat lekérdezése úgy, hogy biztosan az adott projekthez tartozzon
            var task = await _context.ProjectTasks
                .FirstOrDefaultAsync(t => t.Id == dto.id && t.ProjectId == dto.projectId
                    && t.DeletedAt == null && t.Project.DeletedAt == null);

            if (task == null)
            {
                _logger.LogWarning("Feladat lefoglalása sikertelen: a feladat nem található a projektben. TaskId: {TaskId}, ProjectId: {ProjectId}, UserId: {UserId}",
                    dto.id, dto.projectId, user.Id);
                throw new KeyNotFoundException("Nem található a feladat a megadott projektben!");
            }

            // 3. Már foglalt-e?
            if (task.AssigneeUserId != null)
            {
                _logger.LogWarning("Feladat lefoglalása elutasítva: a feladat már foglalt. TaskId: {TaskId}, JelenlegiFelelős: {CurrentAssigneeId}, Kérelmező: {UserId}",
                    task.Id, task.AssigneeUserId, user.Id);
                throw new InvalidOperationException("A feladat már hozzá van rendelve valakihez!");
            }

            // 4. Projekttagság és meghirdetett szerepkör ellenőrzése
            var isEligible = await _context.ProjectMembers.AnyAsync(pm =>
                pm.ProjectId == dto.projectId &&
                pm.UserId == user.Id &&
                (task.AssigneeRoleId == null || pm.RoleId == task.AssigneeRoleId));

            if (!isEligible)
            {
                _logger.LogWarning("Feladat lefoglalása elutasítva: hiányzó projekttagság vagy szerepkör. TaskId: {TaskId}, ProjectId: {ProjectId}, UserId: {UserId}, SzükségesRoleId: {RequiredRoleId}",
                    task.Id, dto.projectId, user.Id, task.AssigneeRoleId);
                throw new UnauthorizedAccessException("A felhasználó nem tagja a projektnek, vagy nincs meg a feladathoz szükséges szerepköre!");
            }

            if (task.Status == 3)
            {
                _logger.LogWarning("Feladat lefoglalása elutasítva: a feladat már elkészült. TaskId: {TaskId}, UserId: {UserId}", task.Id, user.Id);
                throw new InvalidOperationException("Elkészült feladat nem foglalható le!");
            }

            // 5. Feltételes mentés: egyidejű kérések közül csak egy foglalhatja le a feladatot,
            // és csak akkor, ha az az ellenőrzés óta nem változott
            var requiredRoleId = task.AssigneeRoleId;
            var reserved = await _context.ProjectTasks
                .Where(t => t.Id == task.Id && t.AssigneeUserId == null && t.AssigneeRoleId == requiredRoleId
                    && t.Status != 3 && t.DeletedAt == null)
                .ExecuteUpdateAsync(s => s.SetProperty(t => t.AssigneeUserId, (Guid?)user.Id));

            if (reserved == 0)
            {
                _logger.LogWarning("Feladat lefoglalása elutasítva: a feladat időközben megváltozott. TaskId: {TaskId}, UserId: {UserId}", task.Id, user.Id);
                throw new InvalidOperationException("A feladat időközben megváltozott vagy lefoglalták!");
            }

            // Az updated_at értékét az adatbázis állítja be
            var updatedAt = await _context.ProjectTasks
                .Where(t => t.Id == task.Id)
                .Select(t => t.UpdatedAt)
                .FirstAsync();

            _logger.LogInformation("Feladat sikeresen lefoglalva. TaskId: {TaskId}, ProjectId: {ProjectId}, AssigneeUserId: {UserId}",
                task.Id, dto.projectId, user.Id);

            return new ReserveTaskResultDto(updatedAt, user.Id);
        }

        public async Task<bool> UnReserveTaskAsync(ReserveTaskDto dto)
        {
            // 1. Aktív felhasználó ellenőrzése
            var user = await _context.AppUsers
                .FirstOrDefaultAsync(u => u.Id == dto.assigneeId && u.DeletedAt == null);

            if (user == null)
            {
                _logger.LogWarning("Feladat lemondása sikertelen: nem létező felhasználó. TaskId: {TaskId}, UserId: {UserId}", dto.id, dto.assigneeId);
                throw new KeyNotFoundException("Nem található a felhasználó!");
            }

            // 2. Feladat lekérdezése az adott projektben
            var task = await _context.ProjectTasks
                .FirstOrDefaultAsync(t => t.Id == dto.id && t.ProjectId == dto.projectId
                    && t.DeletedAt == null && t.Project.DeletedAt == null);

            if (task == null)
            {
                _logger.LogWarning("Feladat lemondása sikertelen: a feladat nem található a projektben. TaskId: {TaskId}, ProjectId: {ProjectId}, UserId: {UserId}",
                    dto.id, dto.projectId, user.Id);
                throw new KeyNotFoundException("Nem található a feladat a megadott projektben!");
            }

            // 3. Ellenőrizzük, hogy foglalt-e és valóban ő foglalta-e le
            if (task.AssigneeUserId == null)
            {
                _logger.LogWarning("Feladat lemondása elutasítva: a feladat nincs lefoglalva. TaskId: {TaskId}, UserId: {UserId}", task.Id, user.Id);
                throw new InvalidOperationException("A feladat még nincs hozzárendelve senkihez!");
            }

            if (task.AssigneeUserId != user.Id)
            {
                _logger.LogWarning("Jogosulatlan feladat-lemondási kísérlet: más felhasználóhoz rendelt feladat. TaskId: {TaskId}, ValódiFelelős: {ActualAssigneeId}, Kérelmező: {UserId}",
                    task.Id, task.AssigneeUserId, user.Id);
                throw new UnauthorizedAccessException("Csak a saját magad által lefoglalt feladatot mondhatod le!");
            }

            // A saját foglalás a projektszerepkör elvesztése után is lemondható
            // 4. Módosítás és mentés az adatbázisba
            task.AssigneeUserId = null;
            task.UpdatedAt = DateTime.UtcNow;

            await _context.SaveChangesAsync();

            _logger.LogInformation("Feladat lefoglalása sikeresen lemondva. TaskId: {TaskId}, ProjectId: {ProjectId}, UserId: {UserId}",
                task.Id, dto.projectId, user.Id);

            return true;
        }
    }
}