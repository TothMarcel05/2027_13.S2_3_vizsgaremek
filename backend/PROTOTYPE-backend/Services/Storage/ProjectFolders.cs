using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using PROTOTYPE_backend.Data;
using PROTOTYPE_backend.Models;

namespace PROTOTYPE_backend.Services.Storage
{
    /// <summary>
    /// A munkaterület "Projektek" gyökérmappája és a projektenkénti almappák kezelése.
    /// A mappák a projekt létrehozásakor jönnek létre; a hiányzókat (pl. a tesztadatokét) lustán pótoljuk.
    /// </summary>
    public static class ProjectFolders
    {
        public const string RootName = "Projektek";
        private const int MaxNameLength = 255;

        // Egyidejű kérések ne hozzanak létre kétszer ugyanazt a mappát
        private static readonly SemaphoreSlim Gate = new(1, 1);

        public static bool IsRoot(StorageNode node) =>
            node.Type == 1 && node.ParentId == null && node.ProjectId == null && node.Name == RootName;

        /// <summary>A projekt mappája: a gyökérmappa közvetlen gyermeke, a projekthez kötve.</summary>
        public static bool IsProjectFolder(StorageNode node, Guid? rootId) =>
            node.Type == 1 && node.ProjectId != null && rootId != null && node.ParentId == rootId;

        /// <summary>A Projektek gyökérmappa és a projektek mappái nem nevezhetők át és nem törölhetők közvetlenül.</summary>
        public static async Task EnsureNotProtectedAsync(AppDbContext db, StorageNode node)
        {
            if (node.Type != 1) return;
            if (IsRoot(node))
                throw new InvalidOperationException("A Projektek mappa nem nevezhető át és nem törölhető.");

            if (node.ProjectId != null && node.ParentId != null
                && await db.StorageNodes.AnyAsync(p => p.Id == node.ParentId && p.Type == 1
                    && p.ParentId == null && p.ProjectId == null && p.Name == RootName))
                throw new InvalidOperationException("A projekt mappája a projekttel együtt kezelendő, közvetlenül nem nevezhető át és nem törölhető.");
        }

        public static string FolderName(Project project)
        {
            var name = string.IsNullOrWhiteSpace(project.Name) ? project.Code : project.Name.Trim();
            return name.Length > MaxNameLength ? name[..MaxNameLength] : name;
        }

        public static async Task<StorageNode> EnsureRootAsync(AppDbContext db, Guid workspaceId, Guid? userId)
        {
            await Gate.WaitAsync();
            try { return await EnsureRootCoreAsync(db, workspaceId, userId); }
            finally { Gate.Release(); }
        }

        private static async Task<StorageNode> EnsureRootCoreAsync(AppDbContext db, Guid workspaceId, Guid? userId)
        {
            var root = await db.StorageNodes.FirstOrDefaultAsync(n =>
                n.WorkspaceId == workspaceId && n.Type == 1 && n.ParentId == null && n.ProjectId == null && n.Name == RootName);

            if (root != null)
            {
                if (root.DeletedAt != null)
                {
                    root.DeletedAt = null;
                    await db.SaveChangesAsync();
                }
                return root;
            }

            root = new StorageNode
            {
                Id = Guid.NewGuid(),
                WorkspaceId = workspaceId,
                Name = RootName,
                Type = 1,
                CreatedBy = userId,
                CreatedAt = DateTime.UtcNow,
            };
            db.StorageNodes.Add(root);
            await db.SaveChangesAsync();
            return root;
        }

        /// <summary>Létrehozza a projekt mappáját, ha hiányzik, és a nevét a projekt nevéhez igazítja.</summary>
        public static async Task<StorageNode> EnsureFolderAsync(AppDbContext db, Project project, Guid? userId)
        {
            await Gate.WaitAsync();
            try { return await EnsureFolderCoreAsync(db, project, userId); }
            finally { Gate.Release(); }
        }

        private static async Task<StorageNode> EnsureFolderCoreAsync(AppDbContext db, Project project, Guid? userId)
        {
            var root = await EnsureRootCoreAsync(db, project.WorkspaceId, userId);
            var folder = await db.StorageNodes.FirstOrDefaultAsync(n =>
                n.ProjectId == project.Id && n.Type == 1 && n.ParentId == root.Id);

            var name = FolderName(project);
            if (folder == null)
            {
                folder = new StorageNode
                {
                    Id = Guid.NewGuid(),
                    WorkspaceId = project.WorkspaceId,
                    ProjectId = project.Id,
                    ParentId = root.Id,
                    Name = name,
                    Type = 1,
                    CreatedBy = userId,
                    CreatedAt = DateTime.UtcNow,
                };
                db.StorageNodes.Add(folder);
                await db.SaveChangesAsync();
                return folder;
            }

            if (folder.DeletedAt != null || folder.Name != name)
            {
                folder.DeletedAt = null;
                folder.Name = name;
                await db.SaveChangesAsync();
            }
            return folder;
        }

        /// <summary>Átnevezett projektnél a mappa nevét igazítja; hiányzó mappát nem hoz létre.</summary>
        public static async Task SyncNameAsync(AppDbContext db, Project project)
        {
            var folder = await db.StorageNodes.FirstOrDefaultAsync(n =>
                n.ProjectId == project.Id && n.Type == 1 && n.Parent != null && n.Parent.ParentId == null
                && n.Parent.ProjectId == null && n.Parent.Name == RootName);
            var name = FolderName(project);
            if (folder == null || folder.Name == name) return;

            folder.Name = name;
            await db.SaveChangesAsync();
        }

        /// <summary>A munkaterület gyökérmappája és az összes aktív projekt mappája létezzen (listázáskor, lustán).</summary>
        public static async Task EnsureWorkspaceAsync(AppDbContext db, Guid workspaceId, Guid? userId)
        {
            await Gate.WaitAsync();
            try
            {
                await EnsureRootCoreAsync(db, workspaceId, userId);
                var missing = await db.Projects.AsNoTracking()
                    .Where(p => p.WorkspaceId == workspaceId && p.DeletedAt == null)
                    .Where(p => !db.StorageNodes.Any(n => n.ProjectId == p.Id && n.Type == 1
                        && n.Parent != null && n.Parent.ParentId == null && n.Parent.ProjectId == null && n.Parent.Name == RootName))
                    .ToListAsync();
                foreach (var project in missing)
                    await EnsureFolderCoreAsync(db, project, userId);
            }
            finally { Gate.Release(); }
        }

        /// <summary>Pótolja a projektek hiányzó mappáit (indításkor). Visszaadja a létrehozottak számát.</summary>
        public static async Task<int> EnsureAllAsync(AppDbContext db, ILogger logger)
        {
            var projects = await db.Projects.AsNoTracking()
                .Where(p => p.DeletedAt == null && p.Workspace.DeletedAt == null)
                .Where(p => !db.StorageNodes.Any(n => n.ProjectId == p.Id && n.Type == 1
                    && n.Parent != null && n.Parent.ParentId == null && n.Parent.ProjectId == null && n.Parent.Name == RootName))
                .ToListAsync();

            foreach (var project in projects)
                await EnsureFolderAsync(db, project, null);

            if (projects.Count > 0)
                logger.LogInformation("Hiányzó projektmappák pótolva: {Count}", projects.Count);
            return projects.Count;
        }
    }
}
