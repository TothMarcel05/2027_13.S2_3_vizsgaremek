using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using PROTOTYPE_backend.Data;
using PROTOTYPE_backend.DTOs.Storage;
using PROTOTYPE_backend.Models;

namespace PROTOTYPE_backend.Services.Storage
{
    public class StorageService : IStorageService
    {
        // A lemezen a GUID előtaggal (37 karakter) együtt is beleférjen a 255 karakteres korlátba
        private const int MaxFileNameLength = 200;

        private readonly AppDbContext _context;
        private readonly ILogger<StorageService> _logger;

        public StorageService(AppDbContext context, ILogger<StorageService> logger)
        {
            _context = context;
            _logger = logger;
        }

        public async Task<StorageNodeResponseDto> UploadFileAsync(UploadFileDto dto, bool isSystemAdmin = false)
        {
            var workspace = await _context.Workspaces.FindAsync(dto.WorkspaceId);
            if (workspace == null)
            {
                _logger.LogWarning(
                    "Fájlfeltöltés elutasítva: a munkaterület nem található. WorkspaceId: {WorkspaceId}, UserId: {UserId}",
                    dto.WorkspaceId, dto.UserId);
                throw new KeyNotFoundException("A megadott munkaterület nem található.");
            }

            await EnsureSameWorkspaceAsync(dto.WorkspaceId, dto.ProjectId, dto.ParentId);
            var parent = await EnsureParentAccessibleAsync(dto.WorkspaceId, dto.ParentId, dto.UserId, isSystemAdmin);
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

                if (dto.Labels != null && dto.Labels.Any())
                {
                    foreach (var labelText in dto.Labels)
                    {
                        _context.StorageNodeLabels.Add(new StorageNodeLabel
                        {
                            Id = Guid.NewGuid(),
                            NodeId = nodeId,
                            Label = labelText,
                            CreatedAt = DateTime.UtcNow
                        });
                    }
                }

                await _context.SaveChangesAsync();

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
                    dto.Labels ?? new List<string>(),
                    node.ParentId,
                    roles.Select(r => r.Id).ToList(),
                    node.ProjectId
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
                new List<string>(),
                folderNode.ParentId,
                roles.Select(r => r.Id).ToList(),
                folderNode.ProjectId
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

            if (string.IsNullOrEmpty(node.StoragePath) || !File.Exists(node.StoragePath))
            {
                _logger.LogError(
                    "Adatinkonzisztencia: a fájl szerepel az adatbázisban, de hiányzik a fizikai lemezről. NodeId: {NodeId}, StoragePath: {StoragePath}",
                    nodeId, node.StoragePath);
                return null;
            }

            _logger.LogDebug("Fájl folyam megnyitva letöltéshez. NodeId: {NodeId}, Méret: {SizeBytes} bájt", nodeId, node.SizeBytes);

            var memoryStream = new FileStream(node.StoragePath, FileMode.Open, FileAccess.Read, FileShare.Read);
            var contentType = string.IsNullOrWhiteSpace(node.MimeType) ? "application/octet-stream" : node.MimeType;

            return (memoryStream, contentType, node.Name);
        }

        public async Task<IEnumerable<StorageNodeResponseDto>> GetNodesByWorkspaceAsync(Guid workspaceId, string? tagFilter, Guid? viewerId = null, bool isSystemAdmin = false)
        {
            // A felhasználói listázás biztosítja a "Projektek" gyökérmappát és a projektek hiányzó mappáit
            if (viewerId != null)
                await ProjectFolders.EnsureWorkspaceAsync(_context, workspaceId, viewerId);

            var all = await _context.StorageNodes
                .AsNoTracking()
                .Where(n => n.WorkspaceId == workspaceId && n.DeletedAt == null)
                .Include(n => n.StorageNodeLabels)
                .Include(n => n.Roles)
                .ToListAsync();

            var rootId = all.FirstOrDefault(ProjectFolders.IsRoot)?.Id;
            var visible = viewerId == null ? all : await FilterVisibleAsync(workspaceId, all, viewerId.Value, isSystemAdmin);

            IEnumerable<StorageNode> nodes = visible;
            if (!string.IsNullOrWhiteSpace(tagFilter))
            {
                nodes = nodes.Where(n => n.StorageNodeLabels.Any(l => string.Equals(l.Label, tagFilter, StringComparison.OrdinalIgnoreCase)));
            }

            return nodes.Select(n => ToDto(n, rootId)).ToList();
        }

        private static StorageNodeResponseDto ToDto(StorageNode n, Guid? rootId) => new(
            n.Id,
            n.WorkspaceId,
            n.Name,
            n.Type,
            n.MimeType,
            n.SizeBytes,
            n.CreatedAt,
            n.StorageNodeLabels.Select(l => l.Label).ToList(),
            n.ParentId,
            n.Roles.Select(r => r.Id).ToList(),
            n.ProjectId,
            ProjectFolders.IsRoot(n) || ProjectFolders.IsProjectFolder(n, rootId));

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

            return all.Where(n => Visible(n, 0)).Select(n => n.Id).ToHashSet();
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
            node.Roles.Clear();
            foreach (var role in roles) node.Roles.Add(role);
            node.UpdatedBy = actorId;
            node.UpdatedAt = DateTime.UtcNow;
            await _context.SaveChangesAsync();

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
                .Include(n => n.StorageNodeLabels).Include(n => n.Roles)
                .FirstAsync(n => n.Id == folder.Id);
            return ToDto(loaded, folder.ParentId);
        }

        public async Task<bool> ShareNodeWithRoleAsync(Guid nodeId, Guid roleId)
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
                node.Roles.Add(role);
                await _context.SaveChangesAsync();
                _logger.LogInformation("Storage node megosztva szerepkörrel. NodeId: {NodeId}, RoleId: {RoleId}", nodeId, roleId);
            }

            return true;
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