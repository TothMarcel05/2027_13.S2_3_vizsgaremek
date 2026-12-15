using Microsoft.EntityFrameworkCore;
using Okligon_backend.Data;

namespace Okligon_backend.Services.Storage
{
    /// <summary>
    /// Tulajdonosi felülbírálat: aki egy fájlt vagy mappát feltöltött / létrehozott, az azon teljes jogú
    /// (olvasás, átnevezés, áthelyezés, megosztás, láthatóság, törlés, visszaállítás), a szerepköre
    /// alapértelmezéseitől függetlenül. Feltétele, hogy még tagja legyen a munkaterületnek (vagy az elem
    /// projektjének). A rendszer által kezelt "Projektek" gyökér- és projektmappákra nem vonatkozik.
    /// </summary>
    public static class StorageOwnership
    {
        public static readonly IReadOnlySet<string> Permissions = new HashSet<string>
        {
            "storage.read", "storage.write", "storage.delete", "storage.share", "trash.manage"
        };

        public static async Task<bool> IsOwnerAsync(AppDbContext db, Guid nodeId, Guid userId)
        {
            var node = await db.StorageNodes.AsNoTracking()
                .FirstOrDefaultAsync(n => n.Id == nodeId && n.CreatedBy == userId && n.Workspace.DeletedAt == null);
            if (node == null || !await IsStillMemberAsync(db, node.WorkspaceId, node.ProjectId, userId))
                return false;

            return !await IsSystemFolderAsync(db, node.ParentId, node.Type, node.ProjectId, node.Name);
        }

        public static async Task<bool> IsStillMemberAsync(AppDbContext db, Guid workspaceId, Guid? projectId, Guid userId) =>
            await db.Workspaces.AsNoTracking().AnyAsync(w => w.Id == workspaceId
                && (w.OwnerId == userId || w.WorkspaceMembers.Any(m => m.UserId == userId)))
            || (projectId != null && await db.ProjectMembers.AsNoTracking()
                .AnyAsync(m => m.ProjectId == projectId && m.UserId == userId));

        private static async Task<bool> IsSystemFolderAsync(AppDbContext db, Guid? parentId, sbyte type, Guid? projectId, string name)
        {
            if (type != 1) return false;
            if (parentId == null) return projectId == null && name == ProjectFolders.RootName;
            return projectId != null && await db.StorageNodes.AsNoTracking().AnyAsync(p => p.Id == parentId
                && p.ParentId == null && p.ProjectId == null && p.Type == 1 && p.Name == ProjectFolders.RootName);
        }
    }
}
