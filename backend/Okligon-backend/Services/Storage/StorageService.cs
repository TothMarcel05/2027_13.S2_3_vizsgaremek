using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using Okligon_backend.Data;
using Okligon_backend.DTOs.Storage;
using Okligon_backend.Models;
using Okligon_backend.Services.Notification;

namespace Okligon_backend.Services.Storage
{
    public class StorageService : IStorageService
    {
        // A lemezen a GUID előtaggal (37 karakter) együtt is beleférjen a 255 karakteres korlátba
        private const int MaxFileNameLength = 200;

        private readonly AppDbContext _context;
        private readonly ILogger<StorageService> _logger;

        private readonly INotificationPublisher _notifications;

        public StorageService(AppDbContext context, ILogger<StorageService> logger, INotificationPublisher notifications)
        {
            _notifications = notifications;
            _context = context;
            _logger = logger;
        }

        /// <summary>Egy feltöltött fájl legnagyobb mérete (25 MB), a munkaterület kvótájától függetlenül.</summary>
        public const long MaxUploadBytes = 25L * 1024 * 1024;

        public async Task<StorageNodeResponseDto> UploadFileAsync(UploadFileDto dto, bool isSystemAdmin = false)
        {
            if (dto.File.Length > MaxUploadBytes)
            {
                _logger.LogWarning("Fájlfeltöltés elutasítva: túl nagy fájl. UserId: {UserId}, Méret: {Size}", dto.UserId, dto.File.Length);
                throw new ArgumentException("A fájl legfeljebb 25 MB lehet.");
            }

            var workspace = await _context.Workspaces.FindAsync(dto.WorkspaceId);
            if (workspace == null)
            {
                _logger.LogWarning(
                    "Fájlfeltöltés elutasítva: a munkaterület nem található. WorkspaceId: {WorkspaceId}, UserId: {UserId}",
                    dto.WorkspaceId, dto.UserId);
                throw new KeyNotFoundException("A megadott munkaterület nem található.");
            }

            // Feladathoz csatolt feltöltés: a projekt a feladaté, a célmappa alapértelmezetten a projektmappa
            if (dto.TaskId is { } uploadTaskId)
            {
                var taskProjectId = await GetTaskProjectIdAsync(uploadTaskId, dto.WorkspaceId);
                if (dto.ProjectId != null && dto.ProjectId != taskProjectId)
                    throw new ArgumentException("A megadott projekt nem egyezik a feladat projektjével.");
                if (dto.ParentId == null)
                {
                    var project = await _context.Projects.FirstAsync(p => p.Id == taskProjectId);
                    var projectFolder = await ProjectFolders.EnsureFolderAsync(_context, project, dto.UserId);
                    dto = dto with { ProjectId = taskProjectId, ParentId = projectFolder.Id };
                }
                else
                    dto = dto with { ProjectId = taskProjectId };
            }

            await EnsureSameWorkspaceAsync(dto.WorkspaceId, dto.ProjectId, dto.ParentId);
            var parent = await EnsureParentAccessibleAsync(dto.WorkspaceId, dto.ParentId, dto.UserId, isSystemAdmin);
            if (dto.TaskId != null && parent != null && parent.ProjectId != dto.ProjectId)
                throw new ArgumentException("A célmappa nem a feladat projektjéhez tartozik.");
            var roles = await LoadRolesAsync(dto.RoleIds, dto.WorkspaceId);

            var fileName = GetSafeFileName(dto.File.FileName);

            var currentUsedBytes = await _context.StorageNodes
                .Where(n => n.WorkspaceId == dto.WorkspaceId && n.DeletedAt == null && n.Type == 2)
                .SumAsync(n => (long)(n.SizeBytes ?? 0));

            if ((ulong)(currentUsedBytes + dto.File.Length) > workspace.StorageQuotaBytes)
            {
                _logger.LogWarning(
                    "Fájlfeltöltés elutasítva kvótatúllépés miatt. WorkspaceId: {WorkspaceId}, UserId: {UserId}, Használt: {UsedBytes}, Fájlméret: {FileSize}, Kvóta: {Quota}",
                    dto.WorkspaceId, dto.UserId, currentUsedBytes, dto.File.Length, workspace.StorageQuotaBytes);
                throw new InvalidOperationException("A feltöltés meghiúsult: a munkaterület tárhelykvótája betelt.");
            }

            var uploadsFolder = Path.Combine(Directory.GetCurrentDirectory(), "Uploads");
            if (!Directory.Exists(uploadsFolder))
            {
                Directory.CreateDirectory(uploadsFolder);
                _logger.LogInformation("Uploads könyvtár létrehozva: {UploadsFolder}", uploadsFolder);
            }

            var uniqueFileName = $"{Guid.NewGuid()}_{ToDiskFileName(fileName)}";
            var filePath = Path.Combine(uploadsFolder, uniqueFileName);

            try
            {
                using (var stream = new FileStream(filePath, FileMode.Create))
                {
                    await dto.File.CopyToAsync(stream);
                }

                var nodeId = Guid.NewGuid();
                var node = new StorageNode
                {
                    Id = nodeId,
                    WorkspaceId = dto.WorkspaceId,
                    ProjectId = dto.ProjectId ?? parent?.ProjectId,
                    ParentId = dto.ParentId,
                    TaskId = dto.TaskId,
                    Name = fileName,
                    Type = 2,
                    MimeType = dto.File.ContentType,
                    StoragePath = filePath,
                    SizeBytes = (ulong)dto.File.Length,
                    CreatedBy = dto.UserId,
                    CreatedAt = DateTime.UtcNow,
                    DeletedAt = null,
                    Roles = roles
                };

                _context.StorageNodes.Add(node);

                await _context.SaveChangesAsync();
                await NotifySharedAsync(node, roles.Select(r => r.Id).ToList(), Array.Empty<Guid>(), dto.UserId);

                _logger.LogInformation(
                    "Fájl sikeresen feltöltve. NodeId: {NodeId}, WorkspaceId: {WorkspaceId}, ProjectId: {ProjectId}, UserId: {UserId}, Méret: {SizeBytes} bájt",
                    nodeId, dto.WorkspaceId, dto.ProjectId, dto.UserId, dto.File.Length);

                return new StorageNodeResponseDto(
                    node.Id,
                    node.WorkspaceId,
                    node.Name,
                    node.Type,
                    node.MimeType,
                    node.SizeBytes,
                    node.CreatedAt,
                    node.ParentId,
                    roles.Select(r => r.Id).ToList(),
                    node.ProjectId,
                    OwnerId: node.CreatedBy,
                    TaskId: node.TaskId
                );
            }
            catch (Exception ex)
            {
                _logger.LogError(
                    ex,
                    "Fájlfeltöltési tranzakció megszakadt. WorkspaceId: {WorkspaceId}, UserId: {UserId}, Fájlnév: {FileName}",
                    dto.WorkspaceId, dto.UserId, dto.File.FileName);

                if (File.Exists(filePath))
                {
                    try
                    {
                        File.Delete(filePath);
                        _logger.LogInformation("Kompenzáció: sikertelen feltöltés utáni árva fájl törölve: {FilePath}", filePath);
                    }
                    catch (Exception deleteEx)
                    {
                        _logger.LogError(deleteEx, "Kompenzációs hiba: nem sikerült törölni az árva fájlt a lemezről: {FilePath}", filePath);
                    }
                }
                throw;
            }
        }

        public async Task<StorageNodeResponseDto> CreateFolderAsync(Guid workspaceId, Guid? projectId, Guid? parentId, string folderName, Guid userId,
            IReadOnlyCollection<Guid>? roleIds = null, bool isSystemAdmin = false)
        {
            if (!await _context.Workspaces.AnyAsync(w => w.Id == workspaceId))
                throw new KeyNotFoundException("A megadott munkaterület nem található.");

            await EnsureSameWorkspaceAsync(workspaceId, projectId, parentId);
            var parent = await EnsureParentAccessibleAsync(workspaceId, parentId, userId, isSystemAdmin);
            var roles = await LoadRolesAsync(roleIds, workspaceId);

            var folderNode = new StorageNode
            {
                Id = Guid.NewGuid(),
                WorkspaceId = workspaceId,
                ProjectId = projectId ?? parent?.ProjectId,
                ParentId = parentId,
                Name = folderName,
                Type = 1,
                CreatedBy = userId,
                CreatedAt = DateTime.UtcNow,
                DeletedAt = null,
                Roles = roles
            };

            _context.StorageNodes.Add(folderNode);
            await _context.SaveChangesAsync();
            await NotifySharedAsync(folderNode, roles.Select(r => r.Id).ToList(), Array.Empty<Guid>(), userId);

            _logger.LogInformation(
                "Új mappa létrehozva. NodeId: {NodeId}, WorkspaceId: {WorkspaceId}, ProjectId: {ProjectId}, UserId: {UserId}",
                folderNode.Id, workspaceId, projectId, userId);

            return new StorageNodeResponseDto(
                folderNode.Id,
                folderNode.WorkspaceId,
                folderNode.Name,
                folderNode.Type,
                null,
                0,
                folderNode.CreatedAt,
                folderNode.ParentId,
                roles.Select(r => r.Id).ToList(),
                folderNode.ProjectId,
                OwnerId: folderNode.CreatedBy
            );
        }

        // A kliens által küldött névből csak a fájlnév marad meg, útvonal-részek nélkül
        private static string GetSafeFileName(string clientFileName)
        {
            // A '\' Linuxon nem elválasztó, ezért egységesítjük
            var fileName = Path.GetFileName(clientFileName.Replace('\\', '/'));

            if (string.IsNullOrWhiteSpace(fileName) || fileName is "." or "..")
                throw new ArgumentException("Érvénytelen fájlnév.");

            if (fileName.Length > MaxFileNameLength)
                throw new ArgumentException($"A fájlnév legfeljebb {MaxFileNameLength} karakter lehet.");

            return fileName;
        }

        // A lemezen nem használható karakterek cseréje (platformtól függetlenül)
        private static string ToDiskFileName(string fileName) =>
            new(fileName.Select(c => char.IsControl(c) || "<>:\"/\\|?*".Contains(c) ? '_' : c).ToArray());

        // A megadott projekt és szülőmappa csak a cél munkaterülethez tartozhat
        private async Task EnsureSameWorkspaceAsync(Guid workspaceId, Guid? projectId, Guid? parentId)
        {
            if (projectId.HasValue
                && !await _context.Projects.AnyAsync(p => p.Id == projectId && p.WorkspaceId == workspaceId))
                throw new ArgumentException("A megadott projekt nem ehhez a munkaterülethez tartozik.");

            if (parentId.HasValue
                && !await _context.StorageNodes.AnyAsync(n => n.Id == parentId && n.WorkspaceId == workspaceId))
                throw new ArgumentException("A megadott szülőmappa nem ehhez a munkaterülethez tartozik.");
        }

        public async Task<(Stream FileStream, string ContentType, string FileName)?> GetFileStreamAsync(Guid nodeId)
        {
            var node = await _context.StorageNodes
                .AsNoTracking()
                .FirstOrDefaultAsync(n => n.Id == nodeId && n.Type == 2 && n.DeletedAt == null);

            if (node == null)
            {
                _logger.LogWarning("Fájlletöltés sikertelen: a node nem található vagy törölt. NodeId: {NodeId}", nodeId);
                return null;
            }

            var path = ResolvePhysicalPath(node.StoragePath);
            if (path == null || !File.Exists(path))
            {
                _logger.LogError(
                    "Adatinkonzisztencia: a fájl szerepel az adatbázisban, de hiányzik a fizikai lemezről. NodeId: {NodeId}, StoragePath: {StoragePath}",
                    nodeId, node.StoragePath);
                return null;
            }

            _logger.LogDebug("Fájl folyam megnyitva letöltéshez. NodeId: {NodeId}, Méret: {SizeBytes} bájt", nodeId, node.SizeBytes);

            var memoryStream = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read);
            var contentType = string.IsNullOrWhiteSpace(node.MimeType) ? "application/octet-stream" : node.MimeType;

            return (memoryStream, contentType, node.Name);
        }

        /// <summary>
        /// A tárolt abszolút útvonal; ha a projektmappa azóta átkerült, ugyanaz a fájlnév az aktuális Uploads könyvtárban.
        /// </summary>
        public static string? ResolvePhysicalPath(string? storedPath)
        {
            if (string.IsNullOrEmpty(storedPath) || File.Exists(storedPath)) return storedPath;
            return Path.Combine(Directory.GetCurrentDirectory(), "Uploads", Path.GetFileName(storedPath.Replace('\\', '/')));
        }

        public async Task<IEnumerable<StorageNodeResponseDto>> GetNodesByWorkspaceAsync(Guid workspaceId, Guid? viewerId = null, bool isSystemAdmin = false,
            bool ownedOnly = false)
        {
            // A felhasználói listázás biztosítja a "Projektek" gyökérmappát és a projektek hiányzó mappáit
            if (viewerId != null && !ownedOnly)
                await ProjectFolders.EnsureWorkspaceAsync(_context, workspaceId, viewerId);

            var all = await _context.StorageNodes
                .AsNoTracking()
                .Where(n => n.WorkspaceId == workspaceId && n.DeletedAt == null)
                .Include(n => n.Roles)
                .ToListAsync();

            var rootId = all.FirstOrDefault(ProjectFolders.IsRoot)?.Id;
            var visible = viewerId == null ? all : await FilterVisibleAsync(workspaceId, all, viewerId.Value, isSystemAdmin);

            var visibleIds = visible.Select(n => n.Id).ToHashSet();
            var existingIds = all.Select(n => n.Id).ToHashSet();
            if (ownedOnly)
                visible = visible.Where(n => n.CreatedBy == viewerId && !IsSystemFolder(n, rootId)).ToList();
            var listedIds = ownedOnly ? visible.Select(n => n.Id).ToHashSet() : visibleIds;

            // Ha a saját elem szülőmappája a hívó számára rejtett, az elem a gyökérben jelenik meg.
            return visible.Select(n =>
            {
                var dto = ToDto(n, rootId);
                return n.ParentId is { } parent && existingIds.Contains(parent) && !listedIds.Contains(parent)
                    ? dto with { ParentId = null }
                    : dto;
            }).ToList();
        }

        private static bool IsSystemFolder(StorageNode n, Guid? rootId) =>
            ProjectFolders.IsRoot(n) || ProjectFolders.IsProjectFolder(n, rootId);

        private static StorageNodeResponseDto ToDto(StorageNode n, Guid? rootId) => new(
            n.Id,
            n.WorkspaceId,
            n.Name,
            n.Type,
            n.MimeType,
            n.SizeBytes,
            n.CreatedAt,
            n.ParentId,
            n.Roles.Select(r => r.Id).ToList(),
            n.ProjectId,
            IsSystemFolder(n, rootId),
            // A rendszer által kezelt mappáknak nincs "tulajdonosuk" a kliens szemében.
            IsSystemFolder(n, rootId) ? null : n.CreatedBy,
            n.TaskId);

        // ---------- Szerepkör-alapú láthatóság ----------

        private sealed class Viewer
        {
            public bool IsAdmin { get; init; }
            public Guid? WorkspaceRoleId { get; init; }
            public HashSet<Guid> OwnProjects { get; } = new();
            public List<(Guid ProjectId, Guid RoleId)> ProjectRoles { get; } = new();
        }

        private async Task<Viewer> LoadViewerAsync(Guid workspaceId, Guid viewerId, bool isSystemAdmin)
        {
            var ownerId = await _context.Workspaces.AsNoTracking()
                .Where(w => w.Id == workspaceId).Select(w => (Guid?)w.OwnerId).FirstOrDefaultAsync();
            var membership = await _context.WorkspaceMembers.AsNoTracking()
                .Where(m => m.WorkspaceId == workspaceId && m.UserId == viewerId)
                .Select(m => new
                {
                    m.RoleId,
                    m.Role.Name,
                    CanManage = m.Role.Permissions.Any(p => p.Code == "workspace.manage")
                })
                .FirstOrDefaultAsync();

            var viewer = new Viewer
            {
                IsAdmin = isSystemAdmin || ownerId == viewerId
                    || (membership != null && (membership.Name == "Owner" || membership.Name == "Admin" || membership.CanManage)),
                WorkspaceRoleId = membership?.RoleId
            };

            foreach (var pm in await _context.ProjectMembers.AsNoTracking()
                         .Where(pm => pm.WorkspaceId == workspaceId && pm.UserId == viewerId)
                         .Select(pm => new { pm.ProjectId, pm.RoleId }).ToListAsync())
            {
                viewer.OwnProjects.Add(pm.ProjectId);
                viewer.ProjectRoles.Add((pm.ProjectId, pm.RoleId));
            }

            foreach (var id in await _context.Projects.AsNoTracking()
                         .Where(p => p.WorkspaceId == workspaceId && p.OwnerId == viewerId).Select(p => p.Id).ToListAsync())
                viewer.OwnProjects.Add(id);

            return viewer;
        }

        // Saját megszorítás: megadott szerepkörök esetén azok birtokosai; a projektmappa alapból a projekt tagjaié.
        private static bool PassesOwnRestriction(StorageNode n, Viewer v, Guid? rootId)
        {
            if (n.Roles.Count > 0)
                return n.Roles.Any(r => r.Id == v.WorkspaceRoleId
                    || v.ProjectRoles.Any(p => p.RoleId == r.Id && (n.ProjectId == null || p.ProjectId == n.ProjectId)));

            if (ProjectFolders.IsProjectFolder(n, rootId))
                return v.OwnProjects.Contains(n.ProjectId!.Value);

            return true;
        }

        private async Task<List<StorageNode>> FilterVisibleAsync(Guid workspaceId, List<StorageNode> all, Guid viewerId, bool isSystemAdmin)
        {
            var visible = await VisibleIdsAsync(workspaceId, all, viewerId, isSystemAdmin);
            return all.Where(n => visible.Contains(n.Id)).ToList();
        }

        // Egy elem csak akkor látható, ha az összes szülőmappája is az. A törölt projekt mappája senkinek sem látható.
        private async Task<HashSet<Guid>> VisibleIdsAsync(Guid workspaceId, List<StorageNode> all, Guid viewerId, bool isSystemAdmin)
        {
            var viewer = await LoadViewerAsync(workspaceId, viewerId, isSystemAdmin);
            var rootId = all.FirstOrDefault(ProjectFolders.IsRoot)?.Id;
            var deletedProjects = (await _context.Projects.AsNoTracking()
                .Where(p => p.WorkspaceId == workspaceId && p.DeletedAt != null).Select(p => p.Id).ToListAsync()).ToHashSet();
            var byId = all.ToDictionary(n => n.Id);
            var memo = new Dictionary<Guid, bool>();
            var isMember = await StorageOwnership.IsStillMemberAsync(_context, workspaceId, null, viewerId);

            bool InDeletedProject(StorageNode n)
            {
                for (var (current, depth) = (n, 0); depth <= 64; depth++)
                {
                    if (ProjectFolders.IsProjectFolder(current, rootId) && deletedProjects.Contains(current.ProjectId!.Value)) return true;
                    if (current.ParentId == null || !byId.TryGetValue(current.ParentId.Value, out var up)) return false;
                    current = up;
                }
                return false;
            }

            bool Visible(StorageNode n, int depth)
            {
                if (memo.TryGetValue(n.Id, out var known)) return known;

                bool result;
                if (ProjectFolders.IsProjectFolder(n, rootId) && deletedProjects.Contains(n.ProjectId!.Value))
                    result = false;
                else
                {
                    var own = viewer.IsAdmin || PassesOwnRestriction(n, viewer, rootId);
                    var parentOk = n.ParentId == null || depth > 64
                        || !byId.TryGetValue(n.ParentId.Value, out var parent) || Visible(parent, depth + 1);
                    result = own && parentOk;
                }

                memo[n.Id] = result;
                return result;
            }

            // A saját (feltöltött / létrehozott) elem a szülőmappa megszorításától függetlenül is elérhető.
            bool OwnedByViewer(StorageNode n) =>
                n.CreatedBy == viewerId && !IsSystemFolder(n, rootId)
                && (isMember || (n.ProjectId != null && viewer.OwnProjects.Contains(n.ProjectId.Value)))
                && !InDeletedProject(n);

            var result = new HashSet<Guid>();
            foreach (var n in all)
                if (Visible(n, 0) || OwnedByViewer(n))
                    result.Add(n.Id);

            // A saját mappa tartalma a saját mappán keresztül is elérhető, ha maga az elem nincs megszorítva.
            bool added;
            do
            {
                added = false;
                foreach (var n in all)
                    if (!result.Contains(n.Id) && n.ParentId is { } parent && result.Contains(parent)
                        && PassesOwnRestriction(n, viewer, rootId))
                        added = result.Add(n.Id) || added;
            } while (added);

            return result;
        }

        /// <summary>403, ha a felhasználó szerepköre nem fér hozzá az elemhez vagy valamelyik szülőmappájához.</summary>
        public async Task EnsureNodeVisibleAsync(Guid nodeId, Guid viewerId, bool isSystemAdmin)
        {
            var node = await _context.StorageNodes.AsNoTracking().Include(n => n.Roles).FirstOrDefaultAsync(n => n.Id == nodeId);
            if (node == null) return; // a hívó a megfelelő 404-et adja

            var all = await _context.StorageNodes.AsNoTracking()
                .Where(n => n.WorkspaceId == node.WorkspaceId && n.DeletedAt == null)
                .Include(n => n.Roles)
                .ToListAsync();
            if (all.All(n => n.Id != node.Id)) all.Add(node);

            var visible = await VisibleIdsAsync(node.WorkspaceId, all, viewerId, isSystemAdmin);
            if (!visible.Contains(node.Id))
            {
                _logger.LogWarning("Hozzáférés megtagadva szerepkör-megszorítás miatt. NodeId: {NodeId}, UserId: {UserId}", nodeId, viewerId);
                throw new UnauthorizedAccessException("A fájl vagy mappa a szerepköröd számára nem elérhető.");
            }
        }

        private async Task<StorageNode?> EnsureParentAccessibleAsync(Guid workspaceId, Guid? parentId, Guid userId, bool isSystemAdmin)
        {
            if (parentId == null) return null;
            await EnsureNodeVisibleAsync(parentId.Value, userId, isSystemAdmin);

            var parent = await _context.StorageNodes.AsNoTracking()
                .FirstOrDefaultAsync(n => n.Id == parentId && n.WorkspaceId == workspaceId && n.DeletedAt == null);
            if (parent == null || parent.Type != 1)
                throw new ArgumentException("A megadott szülőmappa nem található.");
            return parent;
        }

        private async Task<List<AppRole>> LoadRolesAsync(IEnumerable<Guid>? roleIds, Guid workspaceId)
        {
            var ids = (roleIds ?? Array.Empty<Guid>()).Distinct().ToList();
            if (ids.Count == 0) return new List<AppRole>();

            // Globális szerepkörök és a munkaterület saját egyedi szerepkörei választhatók
            var roles = await _context.AppRoles
                .Where(r => ids.Contains(r.Id) && (r.WorkspaceId == null || r.WorkspaceId == workspaceId))
                .ToListAsync();
            if (roles.Count != ids.Count)
                throw new ArgumentException("A megadott szerepkörök egyike nem létezik.");
            return roles;
        }

        public async Task<IReadOnlyList<StorageRoleDto>> GetVisibilityRolesAsync(Guid? workspaceId)
        {
            return await _context.AppRoles.AsNoTracking()
                .Where(r => r.WorkspaceId == null || r.WorkspaceId == workspaceId)
                .OrderBy(r => r.Name)
                .Select(r => new StorageRoleDto(r.Id, r.Name))
                .ToListAsync();
        }

        public async Task<IReadOnlyList<Guid>> SetNodeRolesAsync(Guid nodeId, IReadOnlyCollection<Guid> roleIds, Guid actorId, bool isSystemAdmin)
        {
            var node = await _context.StorageNodes.Include(n => n.Roles)
                .FirstOrDefaultAsync(n => n.Id == nodeId && n.DeletedAt == null)
                ?? throw new KeyNotFoundException("A fájl vagy mappa nem található.");

            if (ProjectFolders.IsRoot(node))
                throw new InvalidOperationException("A Projektek mappa láthatósága nem módosítható.");

            await EnsureNodeVisibleAsync(nodeId, actorId, isSystemAdmin);

            var roles = await LoadRolesAsync(roleIds, node.WorkspaceId);
            var oldRoleIds = node.Roles.Select(r => r.Id).ToList();
            node.Roles.Clear();
            foreach (var role in roles) node.Roles.Add(role);
            node.UpdatedBy = actorId;
            node.UpdatedAt = DateTime.UtcNow;
            await _context.SaveChangesAsync();
            await NotifySharedAsync(node, roles.Select(r => r.Id).Except(oldRoleIds).ToList(), oldRoleIds, actorId);

            _logger.LogInformation("Storage node láthatósága módosítva. NodeId: {NodeId}, Szerepkörök: {Count}", nodeId, roles.Count);
            return roles.Select(r => r.Id).ToList();
        }

        /// <summary>A projekt mappája (szükség esetén létrehozza); csak a láthatósági szabályoknak megfelelő felhasználónak.</summary>
        public async Task<StorageNodeResponseDto> GetProjectFolderAsync(Guid projectId, Guid viewerId, bool isSystemAdmin)
        {
            var project = await _context.Projects.AsNoTracking().FirstOrDefaultAsync(p => p.Id == projectId && p.DeletedAt == null)
                ?? throw new KeyNotFoundException("A projekt nem található.");

            var folder = await ProjectFolders.EnsureFolderAsync(_context, project, viewerId);
            await EnsureNodeVisibleAsync(folder.Id, viewerId, isSystemAdmin);

            var loaded = await _context.StorageNodes.AsNoTracking()
                .Include(n => n.Roles)
                .FirstAsync(n => n.Id == folder.Id);
            return ToDto(loaded, folder.ParentId);
        }

        public async Task<bool> ShareNodeWithRoleAsync(Guid nodeId, Guid roleId, Guid actorId)
        {
            var node = await _context.StorageNodes
                .Include(n => n.Roles)
                .FirstOrDefaultAsync(n => n.Id == nodeId && n.DeletedAt == null);

            var role = node == null ? null : await _context.AppRoles
                .FirstOrDefaultAsync(r => r.Id == roleId && (r.WorkspaceId == null || r.WorkspaceId == node.WorkspaceId));

            if (node == null || role == null)
            {
                _logger.LogWarning("Node jogosultság-megosztás sikertelen: érvénytelen node vagy role. NodeId: {NodeId}, RoleId: {RoleId}", nodeId, roleId);
                return false;
            }

            if (!node.Roles.Any(r => r.Id == roleId))
            {
                var previous = node.Roles.Select(r => r.Id).ToList();
                node.Roles.Add(role);
                await _context.SaveChangesAsync();
                await NotifySharedAsync(node, new[] { roleId }, previous, actorId);
                _logger.LogInformation("Storage node megosztva szerepkörrel. NodeId: {NodeId}, RoleId: {RoleId}", nodeId, roleId);
            }

            return true;
        }

        /// <summary>
        /// Értesíti azokat, akik a most hozzáadott szerepkörök révén kaptak hozzáférést az elemhez
        /// (a korábban is jogosultak és a megosztó nem kapnak értesítést).
        /// </summary>
        private async Task NotifySharedAsync(StorageNode node, IReadOnlyCollection<Guid> addedRoleIds,
            IReadOnlyCollection<Guid> previousRoleIds, Guid actorId)
        {
            if (addedRoleIds.Count == 0) return;

            var recipients = (await HoldersAsync(node, addedRoleIds))
                .Except(await HoldersAsync(node, previousRoleIds))
                .Where(id => id != actorId && id != node.CreatedBy)
                .ToList();
            if (recipients.Count == 0) return;

            var actor = await _context.AppUsers.AsNoTracking().Where(u => u.Id == actorId).Select(u => u.Name).FirstOrDefaultAsync();
            var kind = node.Type == 1 ? "mappát" : "fájlt";
            await _notifications.NotifyAsync(recipients, NotificationTypes.FileShared, node.Id,
                $"{actor} megosztott veled egy {kind}: {node.Name}");
        }

        private async Task<HashSet<Guid>> HoldersAsync(StorageNode node, IReadOnlyCollection<Guid> roleIds)
        {
            if (roleIds.Count == 0) return new HashSet<Guid>();

            var workspaceUsers = await _context.WorkspaceMembers.AsNoTracking()
                .Where(m => m.WorkspaceId == node.WorkspaceId && roleIds.Contains(m.RoleId) && m.User.DeletedAt == null)
                .Select(m => m.UserId)
                .ToListAsync();
            var projectUsers = await _context.ProjectMembers.AsNoTracking()
                .Where(m => m.WorkspaceId == node.WorkspaceId && roleIds.Contains(m.RoleId) && m.User.DeletedAt == null
                    && (node.ProjectId == null || m.ProjectId == node.ProjectId))
                .Select(m => m.UserId)
                .ToListAsync();

            return workspaceUsers.Concat(projectUsers).ToHashSet();
        }

        // A feladat projektjének azonosítója; 404, ha a feladat nem létezik / törölt, 400, ha más munkaterületé
        private async Task<Guid> GetTaskProjectIdAsync(Guid taskId, Guid workspaceId)
        {
            var task = await _context.ProjectTasks.AsNoTracking()
                .Where(t => t.Id == taskId && t.DeletedAt == null && t.Project.DeletedAt == null)
                .Select(t => new { t.ProjectId, t.Project.WorkspaceId })
                .FirstOrDefaultAsync()
                ?? throw new KeyNotFoundException("A megadott feladat nem található.");
            if (task.WorkspaceId != workspaceId)
                throw new ArgumentException("A megadott feladat nem ehhez a munkaterülethez tartozik.");
            return task.ProjectId;
        }

        /// <summary>Egy feladathoz csatolt, a hívó számára látható fájlok.</summary>
        public async Task<IReadOnlyList<StorageNodeResponseDto>> GetTaskFilesAsync(Guid taskId, Guid viewerId, bool isSystemAdmin)
        {
            var workspaceId = await _context.ProjectTasks.AsNoTracking()
                .Where(t => t.Id == taskId && t.DeletedAt == null)
                .Select(t => (Guid?)t.Project.WorkspaceId)
                .FirstOrDefaultAsync()
                ?? throw new KeyNotFoundException("A megadott feladat nem található.");

            var all = await _context.StorageNodes.AsNoTracking()
                .Where(n => n.WorkspaceId == workspaceId && n.DeletedAt == null)
                .Include(n => n.Roles)
                .ToListAsync();
            var rootId = all.FirstOrDefault(ProjectFolders.IsRoot)?.Id;
            var visible = (await FilterVisibleAsync(workspaceId, all, viewerId, isSystemAdmin)).Select(n => n.Id).ToHashSet();

            return all.Where(n => n.TaskId == taskId && n.Type == 2 && visible.Contains(n.Id))
                .OrderBy(n => n.CreatedAt)
                .Select(n => ToDto(n, rootId))
                .ToList();
        }

        /// <summary>Meglévő projektfájl csatolása egy feladathoz, vagy leválasztása (taskId = null).</summary>
        public async Task<StorageNodeResponseDto> SetNodeTaskAsync(Guid nodeId, Guid? taskId, Guid userId, bool isSystemAdmin)
        {
            var node = await _context.StorageNodes.Include(n => n.Roles)
                .FirstOrDefaultAsync(n => n.Id == nodeId && n.DeletedAt == null)
                ?? throw new KeyNotFoundException("A fájl nem található.");
            if (node.Type != 2)
                throw new ArgumentException("Csak fájl csatolható feladathoz.");

            if (taskId is { } id)
            {
                var projectId = await GetTaskProjectIdAsync(id, node.WorkspaceId);
                if (node.ProjectId != projectId)
                    throw new ArgumentException("Csak a feladat projektjéhez tartozó fájl csatolható.");
            }

            node.TaskId = taskId;
            node.UpdatedBy = userId;
            node.UpdatedAt = DateTime.UtcNow;
            await _context.SaveChangesAsync();

            _logger.LogInformation("Fájl feladathoz csatolva / leválasztva. NodeId: {NodeId}, TaskId: {TaskId}, UserId: {UserId}", nodeId, taskId, userId);
            var rootId = await _context.StorageNodes.AsNoTracking()
                .Where(n => n.WorkspaceId == node.WorkspaceId && n.DeletedAt == null).ToListAsync();
            return ToDto(node, rootId.FirstOrDefault(ProjectFolders.IsRoot)?.Id);
        }

        /// <summary>Elem áthelyezése másik mappába (null = a tárhely gyökere). A projektkötés a célmappát követi.</summary>
        public async Task<StorageNodeResponseDto> MoveNodeAsync(Guid nodeId, Guid? parentId, Guid userId, bool isSystemAdmin)
        {
            var node = await _context.StorageNodes.Include(n => n.Roles)
                .FirstOrDefaultAsync(n => n.Id == nodeId && n.DeletedAt == null)
                ?? throw new KeyNotFoundException("A fájl vagy mappa nem található.");

            await ProjectFolders.EnsureNotProtectedAsync(_context, node);
            var target = await EnsureParentAccessibleAsync(node.WorkspaceId, parentId, userId, isSystemAdmin);

            var all = await _context.StorageNodes
                .Where(n => n.WorkspaceId == node.WorkspaceId)
                .ToListAsync();
            var byId = all.ToDictionary(n => n.Id);
            for (var (current, depth) = (target?.Id, 0); current != null && depth <= 256; depth++)
            {
                if (current == node.Id)
                    throw new InvalidOperationException("Mappa nem helyezhető át saját magába vagy az almappájába.");
                current = byId.TryGetValue(current.Value, out var up) ? up.ParentId : null;
            }

            node.ParentId = target?.Id;
            var projectId = target?.ProjectId;
            var queue = new Queue<StorageNode>(new[] { node });
            var children = all.Where(n => n.ParentId.HasValue && n.Id != node.Id).ToLookup(n => n.ParentId!.Value);
            while (queue.Count > 0)
            {
                var current = queue.Dequeue();
                if (current.TaskId != null && current.ProjectId != projectId) current.TaskId = null;
                current.ProjectId = projectId;
                foreach (var child in children[current.Id]) queue.Enqueue(child);
            }
            node.UpdatedBy = userId;
            node.UpdatedAt = DateTime.UtcNow;
            await _context.SaveChangesAsync();

            _logger.LogInformation("Storage node áthelyezve. NodeId: {NodeId}, ÚjSzülő: {ParentId}, UserId: {UserId}", nodeId, parentId, userId);
            return ToDto(node, all.FirstOrDefault(ProjectFolders.IsRoot)?.Id);
        }

        public async Task<bool> SoftDeleteNodeAsync(Guid nodeId, Guid userId)
        {
            var node = await _context.StorageNodes.FindAsync(nodeId);
            if (node == null || node.DeletedAt != null)
            {
                _logger.LogWarning("Soft delete sikertelen: a node nem található vagy már törölve van. NodeId: {NodeId}, UserId: {UserId}", nodeId, userId);
                return false;
            }

            await ProjectFolders.EnsureNotProtectedAsync(_context, node);

            node.DeletedAt = DateTime.UtcNow;
            node.UpdatedBy = userId;

            await _context.SaveChangesAsync();
            _logger.LogInformation("Storage node lomtárba helyezve. NodeId: {NodeId}, UserId: {UserId}", nodeId, userId);
            return true;
        }

        public async Task<bool> RestoreNodeAsync(Guid nodeId)
        {
            var node = await _context.StorageNodes.FindAsync(nodeId);
            if (node == null || node.DeletedAt == null)
            {
                _logger.LogWarning("Node visszaállítása sikertelen: nem található vagy nincs a lomtárban. NodeId: {NodeId}", nodeId);
                return false;
            }

            node.DeletedAt = null;
            await _context.SaveChangesAsync();
            _logger.LogInformation("Storage node visszaállítva a lomtárból. NodeId: {NodeId}", nodeId);
            return true;
        }

        public async Task<NodeDataChangeResponseDto> ChangeNodeData(GetNodesRequestDto dto)
        {
            var node = await _context.StorageNodes.FindAsync(dto.NodeId);
            if (node == null || node.DeletedAt != null)
            {
                _logger.LogWarning("Node adatmódosítás sikertelen: nem található vagy törölt. NodeId: {NodeId}", dto.NodeId);
                throw new KeyNotFoundException("A megadott csomópont nem található vagy törölt.");
            }

            await ProjectFolders.EnsureNotProtectedAsync(_context, node);

            if (!string.IsNullOrWhiteSpace(dto.Name))
            {
                node.Name = dto.Name.Trim();
            }

            await _context.SaveChangesAsync();
            _logger.LogInformation("Storage node adatai módosítva. NodeId: {NodeId}, ÚjNév: {Name}", node.Id, node.Name);

            return new NodeDataChangeResponseDto(
                node.Id,
                node.WorkspaceId,
                node.Name,
                node.StoragePath
            );
        }
    }
}