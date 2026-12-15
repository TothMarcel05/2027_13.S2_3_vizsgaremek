using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using Okligon_backend.Data;
using Okligon_backend.DTOs.SoftDelete;
using Okligon_backend.Models;

namespace Okligon_backend.Services.SoftDelete
{
    public class SoftDeleteService : ISoftDeleteService
    {
        private readonly AppDbContext _context;
        private readonly ILogger<SoftDeleteService> _logger;
        public const int RetentionDays = 30;
        private readonly Okligon_backend.Services.Users.IAvatarStorage _avatars;

        private readonly Okligon_backend.Services.Auth.ISessionValidator _sessionValidator;

        public SoftDeleteService(AppDbContext context, ILogger<SoftDeleteService> logger, Okligon_backend.Services.Users.IAvatarStorage avatars,
            Okligon_backend.Services.Auth.ISessionValidator sessionValidator)
        {
            _sessionValidator = sessionValidator;
            _context = context;
            _logger = logger;
            _avatars = avatars;
        }

        public async Task<bool> SoftDeleteAsync(SoftDeleteRequestDto dto)
        {
            Guid? sessionUserId = null;   // törölt fiók már kiadott tokenjeit a mentés után azonnal elutasítjuk
            if (dto.EntityName == "StorageNode")
            {
                if (!Guid.TryParse(dto.EntityId, out var nodeId))
                {
                    _logger.LogWarning("Soft delete sikertelen: érvénytelen StorageNode ID formátum. EntityId: {EntityId}, UserId: {UserId}", dto.EntityId, dto.UserId);
                    return false;
                }

                var node = await _context.StorageNodes.FindAsync(nodeId);
                if (node == null || node.DeletedAt != null)
                {
                    _logger.LogWarning("Soft delete sikertelen: StorageNode nem található vagy már törölve van. NodeId: {NodeId}, UserId: {UserId}", nodeId, dto.UserId);
                    return false;
                }

                await Okligon_backend.Services.Storage.ProjectFolders.EnsureNotProtectedAsync(_context, node);

                node.DeletedAt = DateTime.UtcNow;
                node.UpdatedBy = dto.UserId;
            }
            else if (dto.EntityName == "AppUser")
            {
                if (!Guid.TryParse(dto.EntityId, out var targetUserId))
                {
                    _logger.LogWarning("Soft delete sikertelen: érvénytelen AppUser ID formátum. EntityId: {EntityId}, InitiatorUserId: {UserId}", dto.EntityId, dto.UserId);
                    return false;
                }

                var user = await _context.AppUsers.FindAsync(targetUserId);
                if (user == null || user.DeletedAt != null)
                {
                    _logger.LogWarning("Soft delete sikertelen: AppUser nem található vagy már törölve van. TargetUserId: {TargetUserId}, InitiatorUserId: {UserId}", targetUserId, dto.UserId);
                    return false;
                }

                user.DeletedAt = DateTime.UtcNow;
                sessionUserId = targetUserId;
            }
            else if (dto.EntityName == "Workspace")
            {
                if (!Guid.TryParse(dto.EntityId, out var wsId)) return false;
                var ws = await _context.Workspaces.FindAsync(wsId);
                if (ws == null || ws.DeletedAt != null) return false;
                ws.DeletedAt = DateTime.UtcNow;
            }
            else if (dto.EntityName == "Project")
            {
                if (!Guid.TryParse(dto.EntityId, out var projId)) return false;
                var proj = await _context.Projects.FindAsync(projId);
                if (proj == null || proj.DeletedAt != null) return false;
                proj.DeletedAt = DateTime.UtcNow;
            }
            else
            {
                _logger.LogWarning("Soft delete elutasítva: nem támogatott entitástípus. EntityName: {EntityName}, UserId: {UserId}", dto.EntityName, dto.UserId);
                return false;
            }

            await _context.SaveChangesAsync();
            if (sessionUserId is { } deletedUserId) _sessionValidator.InvalidateUser(deletedUserId);

            _logger.LogInformation(
                "Entitás lomtárba helyezve (soft delete). EntityName: {EntityName}, EntityId: {EntityId}, InitiatorUserId: {UserId}",
                dto.EntityName, dto.EntityId, dto.UserId);

            return true;
        }

        public async Task<bool> RestoreAsync(RestoreRequestDto dto)
        {
            Guid? sessionUserId = null;
            if (dto.EntityName == "StorageNode")
            {
                if (!Guid.TryParse(dto.EntityId, out var nodeId))
                {
                    _logger.LogWarning("Visszaállítás sikertelen: érvénytelen StorageNode ID formátum. EntityId: {EntityId}", dto.EntityId);
                    return false;
                }

                var node = await _context.StorageNodes.FindAsync(nodeId);
                if (node == null || node.DeletedAt == null)
                {
                    _logger.LogWarning("Visszaállítás sikertelen: StorageNode nem található vagy nincs törölve. NodeId: {NodeId}", nodeId);
                    return false;
                }

                if (node.DeletedAt.Value.AddDays(RetentionDays) < DateTime.UtcNow)
                {
                    _logger.LogWarning("Visszaállítás elutasítva: a {RetentionDays} napos megőrzési idő lejárt. NodeId: {NodeId}, DeletedAt: {DeletedAt}",
                        RetentionDays, nodeId, node.DeletedAt.Value);
                    return false;
                }

                node.DeletedAt = null;
            }
            else if (dto.EntityName == "AppUser")
            {
                if (!Guid.TryParse(dto.EntityId, out var targetUserId))
                {
                    _logger.LogWarning("Visszaállítás sikertelen: érvénytelen AppUser ID formátum. EntityId: {EntityId}", dto.EntityId);
                    return false;
                }

                var user = await _context.AppUsers.FindAsync(targetUserId);
                if (user == null || user.DeletedAt == null)
                {
                    _logger.LogWarning("Visszaállítás sikertelen: AppUser nem található vagy nincs törölve. TargetUserId: {TargetUserId}", targetUserId);
                    return false;
                }

                if (user.DeletedAt.Value.AddDays(RetentionDays) < DateTime.UtcNow)
                {
                    _logger.LogWarning("Visszaállítás elutasítva: a {RetentionDays} napos megőrzési idő lejárt. TargetUserId: {TargetUserId}, DeletedAt: {DeletedAt}",
                        RetentionDays, targetUserId, user.DeletedAt.Value);
                    return false;
                }

                user.DeletedAt = null;
                sessionUserId = targetUserId;
            }

            else if (dto.EntityName == "Workspace")
            {
                if (!Guid.TryParse(dto.EntityId, out var wsId)) return false;
                var ws = await _context.Workspaces.FindAsync(wsId);
                if (ws == null || ws.DeletedAt == null || ws.DeletedAt.Value.AddDays(RetentionDays) < DateTime.UtcNow) return false;
                ws.DeletedAt = null;
            }
            else if (dto.EntityName == "Project")
            {
                if (!Guid.TryParse(dto.EntityId, out var projId)) return false;
                var proj = await _context.Projects.FindAsync(projId);
                if (proj == null || proj.DeletedAt == null || proj.DeletedAt.Value.AddDays(RetentionDays) < DateTime.UtcNow) return false;
                proj.DeletedAt = null;
            }

            else
            {
                _logger.LogWarning("Visszaállítás elutasítva: nem támogatott entitástípus. EntityName: {EntityName}", dto.EntityName);
                return false;
            }

            await _context.SaveChangesAsync();
            if (sessionUserId is { } restoredUserId) _sessionValidator.InvalidateUser(restoredUserId);

            _logger.LogInformation(
                "Entitás sikeresen visszaállítva a lomtárból. EntityName: {EntityName}, EntityId: {EntityId}",
                dto.EntityName, dto.EntityId);

            return true;
        }
        /// <summary>
        /// A megőrzési időn (30 nap) túl lévő lomtárelemek végleges törlése. Szabályok (lásd SoftDeleteCascadeTests):
        ///  - Munkaterület: a sor törlődik; az adatbázis kaszkádolja a projekteket, feladatokat, tárhelyelemeket,
        ///    csevegőszobákat, naptáreseményeket és tagságokat. A fizikai fájlok is törlődnek a lemezről.
        ///  - Projekt: a sor törlődik a feladataival, kommentjeivel, naplójával, tárhelyelemeivel és szobáival együtt.
        ///  - Tárhelyelem: a sor és minden leszármazottja törlődik (fájlokkal együtt).
        ///  - Felhasználó: a sor megmarad (a szerzőség miatt), de anonimizálódik: az e-mail cím felszabadul,
        ///    a név, profilkép, bemutatkozás, 2FA adatok törlődnek, és megszűnnek a tagságai és munkamenetei.
        /// </summary>
        public async Task<int> HardDeleteExpiredItemsAsync()
        {
            var cutoffDate = DateTime.UtcNow.AddDays(-RetentionDays);

            var expiredWorkspaces = await _context.Workspaces
                .Where(w => w.DeletedAt != null && w.DeletedAt <= cutoffDate)
                .ToListAsync();
            var expiredWorkspaceIds = expiredWorkspaces.Select(w => w.Id).ToHashSet();

            // Egy lejárt munkaterület projektjei a munkaterülettel együtt (kaszkád) törlődnek.
            var expiredProjects = await _context.Projects
                .Where(p => p.DeletedAt != null && p.DeletedAt <= cutoffDate)
                .ToListAsync();
            expiredProjects = expiredProjects.Where(p => !expiredWorkspaceIds.Contains(p.WorkspaceId)).ToList();
            var expiredProjectIds = expiredProjects.Select(p => p.Id).ToHashSet();

            var expiredNodes = await _context.StorageNodes
                .Where(n => n.DeletedAt != null && n.DeletedAt <= cutoffDate)
                .ToListAsync();

            // A kaszkáddal eltűnő elemek fájljai is a lemezről: az érintett munkaterületek fáját bejárva.
            var affectedWorkspaceIds = expiredWorkspaceIds
                .Concat(expiredProjects.Select(p => p.WorkspaceId))
                .Concat(expiredNodes.Select(n => n.WorkspaceId))
                .ToHashSet();
            var tree = affectedWorkspaceIds.Count == 0
                ? new List<NodeRow>()
                : await _context.StorageNodes.AsNoTracking()
                    .Where(n => affectedWorkspaceIds.Contains(n.WorkspaceId))
                    .Select(n => new NodeRow(n.Id, n.ParentId, n.WorkspaceId, n.ProjectId, n.Type, n.StoragePath))
                    .ToListAsync();

            var doomed = new HashSet<Guid>(tree
                .Where(n => expiredWorkspaceIds.Contains(n.WorkspaceId) || (n.ProjectId.HasValue && expiredProjectIds.Contains(n.ProjectId.Value)))
                .Select(n => n.Id));
            doomed.UnionWith(expiredNodes.Select(n => n.Id));
            var children = tree.Where(n => n.ParentId.HasValue).ToLookup(n => n.ParentId!.Value);
            var queue = new Queue<Guid>(doomed);
            while (queue.Count > 0)
                foreach (var child in children[queue.Dequeue()])
                    if (doomed.Add(child.Id)) queue.Enqueue(child.Id);

            var filesDeleted = 0;
            foreach (var node in tree.Where(n => doomed.Contains(n.Id) && n.Type == 2 && !string.IsNullOrEmpty(n.StoragePath)))
            {
                try
                {
                    var path = Okligon_backend.Services.Storage.StorageService.ResolvePhysicalPath(node.StoragePath);
                    if (File.Exists(path)) { File.Delete(path!); filesDeleted++; }
                }
                catch (Exception ex)
                {
                    _logger.LogError(ex, "Nem sikerült törölni a lejárt fizikai fájlt a lemezről. NodeId: {NodeId}, StoragePath: {StoragePath}",
                        node.Id, node.StoragePath);
                }
            }

            // Csak a legfelső szintű sorokat kell törölni; a többit az adatbázis kaszkádolja.
            _context.StorageNodes.RemoveRange(expiredNodes.Where(n =>
                !expiredWorkspaceIds.Contains(n.WorkspaceId) && !(n.ProjectId.HasValue && expiredProjectIds.Contains(n.ProjectId.Value))));
            _context.Projects.RemoveRange(expiredProjects);
            _context.Workspaces.RemoveRange(expiredWorkspaces);
            var deletedCount = await _context.SaveChangesAsync();

            var anonymizedCount = await AnonymizeExpiredUsersAsync(cutoffDate);

            if (deletedCount + anonymizedCount == 0)
                _logger.LogDebug("Lejárt elemek végleges törlése lefutott: nem volt törölhető elem. CutoffDate: {CutoffDate}", cutoffDate);
            else
                _logger.LogInformation(
                    "Lejárt elemek végleges törlése befejeződött. Törölt rekordok: {DeletedCount}, Törölt fájlok: {FilesDeleted}, Anonimizált fiókok: {AnonymizedCount}, CutoffDate: {CutoffDate}",
                    deletedCount, filesDeleted, anonymizedCount, cutoffDate);

            return deletedCount + anonymizedCount;
        }

        private record NodeRow(Guid Id, Guid? ParentId, Guid WorkspaceId, Guid? ProjectId, sbyte Type, string? StoragePath);

        /// <summary>Az anonimizált fiókok e-mail címe erre a (nem kézbesíthető) tartományra mutat.</summary>
        public const string AnonymizedEmailDomain = "deleted.okligon.invalid";

        private async Task<int> AnonymizeExpiredUsersAsync(DateTime cutoffDate)
        {
            var suffix = "@" + AnonymizedEmailDomain;
            var users = await _context.AppUsers
                .Where(u => u.DeletedAt != null && u.DeletedAt <= cutoffDate && !u.Email.EndsWith(suffix))
                .ToListAsync();
            if (users.Count == 0) return 0;

            var ids = users.Select(u => u.Id).ToList();
            foreach (var user in users)
            {
                user.Email = $"deleted-{user.Id:N}{suffix}";
                user.Name = "Törölt felhasználó";
                user.AvatarUrl = null;
                user.Bio = null;
                user.IsActive = false;
                user.Is2faEnabled = false;
                user.TwoFactorSecret = null;
                user.TwoFactorRecoveryCodes = null;
                // A régi jelszóval sem lehet többé belépni.
                user.PasswordHash = BCrypt.Net.BCrypt.EnhancedHashPassword(Convert.ToBase64String(System.Security.Cryptography.RandomNumberGenerator.GetBytes(32)));
                user.UpdatedAt = DateTime.UtcNow;
                _avatars.DeleteFiles(user.Id);
            }

            _context.WorkspaceMembers.RemoveRange(await _context.WorkspaceMembers.Where(m => ids.Contains(m.UserId)).ToListAsync());
            _context.ProjectMembers.RemoveRange(await _context.ProjectMembers.Where(m => ids.Contains(m.UserId)).ToListAsync());
            _context.ChatRoomMembers.RemoveRange(await _context.ChatRoomMembers.Where(m => ids.Contains(m.UserId)).ToListAsync());
            _context.UserSessions.RemoveRange(await _context.UserSessions.Where(s => ids.Contains(s.UserId)).ToListAsync());
            _context.PasswordResetTokens.RemoveRange(await _context.PasswordResetTokens.Where(t => ids.Contains(t.UserId)).ToListAsync());
            _context.User2faCodes.RemoveRange(await _context.User2faCodes.Where(c => ids.Contains(c.UserId)).ToListAsync());
            await _context.SaveChangesAsync();
            foreach (var id in ids) _sessionValidator.InvalidateUser(id);

            _logger.LogWarning("Megőrzési időn túli fiókok anonimizálva. Darab: {Count}", users.Count);
            return users.Count;
        }

        public async Task<IEnumerable<DeletedItemDto>> GetDeletedItemsAsync(Guid userId)
        {
            var result = new List<DeletedItemDto>();

            var deletedNodes = await _context.StorageNodes
                .AsNoTracking()
                .Where(n => n.DeletedAt != null && n.CreatedBy == userId
                    && (n.Workspace.OwnerId == userId || n.Workspace.WorkspaceMembers.Any(m => m.UserId == userId)))
                .ToListAsync();

            foreach (var node in deletedNodes)
            {
                var expiresAt = node.DeletedAt!.Value.AddDays(RetentionDays);
                result.Add(new DeletedItemDto(
                    "StorageNode",
                    node.Id.ToString(),
                    node.DeletedAt.Value,
                    expiresAt,
                    expiresAt > DateTime.UtcNow,
                    node.Name,
                    node.Type,
                    node.WorkspaceId
                ));
            }

            var deletedProjects = await _context.Projects
                .AsNoTracking()
                .Where(p => p.DeletedAt != null && p.OwnerId == userId)
                .ToListAsync();

            foreach (var proj in deletedProjects)
            {
                var expiresAt = proj.DeletedAt!.Value.AddDays(RetentionDays);
                result.Add(new DeletedItemDto("Project", proj.Id.ToString(), proj.DeletedAt.Value, expiresAt, expiresAt > DateTime.UtcNow, proj.Name, null, proj.WorkspaceId));
            }

            var deletedWorkspaces = await _context.Workspaces
                .AsNoTracking()
                .Where(w => w.DeletedAt != null && w.OwnerId == userId)
                .ToListAsync();

            foreach (var ws in deletedWorkspaces)
            {
                var expiresAt = ws.DeletedAt!.Value.AddDays(RetentionDays);
                result.Add(new DeletedItemDto("Workspace", ws.Id.ToString(), ws.DeletedAt.Value, expiresAt, expiresAt > DateTime.UtcNow, ws.Name, null, ws.Id));
            }

            return result;
        }
    }
}