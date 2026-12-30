using Microsoft.EntityFrameworkCore;
using Okligon_backend.Data;

namespace Okligon_backend.Authorization
{
    /// <summary>
    /// A felhasználó jogosultságai egy munkaterületen, mindig az adatbázisból: a kulcs a munkaterület,
    /// illetve a munkaterület azon projektjeinek azonosítója, amelyeknek a felhasználó tagja.
    /// </summary>
    public interface IPermissionLoader
    {
        Task<Dictionary<string, List<string>>> LoadAsync(Guid userId, Guid workspaceId);
    }

    /// <summary>
    /// Kérésenként (scope) egyszer kérdez le. Szándékosan nincs kérések közötti gyorsítótár,
    /// hogy a visszavonás azonnal hasson.
    /// </summary>
    public class PermissionLoader : IPermissionLoader
    {
        private readonly AppDbContext _db;
        private readonly Dictionary<(Guid UserId, Guid WorkspaceId), Dictionary<string, List<string>>> _loaded = new();

        public PermissionLoader(AppDbContext db) => _db = db;

        public async Task<Dictionary<string, List<string>>> LoadAsync(Guid userId, Guid workspaceId)
        {
            if (_loaded.TryGetValue((userId, workspaceId), out var cached)) return cached;

            var result = new Dictionary<string, List<string>>();

            var workspacePermissions = await _db.WorkspaceMembers
                .AsNoTracking()
                .Where(m => m.UserId == userId && m.WorkspaceId == workspaceId)
                .Select(m => m.Role.Permissions.Select(p => p.Code).ToList())
                .FirstOrDefaultAsync();
            if (workspacePermissions != null)
                result[workspaceId.ToString()] = workspacePermissions.Distinct().ToList();

            var projectMemberships = await _db.ProjectMembers
                .AsNoTracking()
                .Where(m => m.UserId == userId && m.WorkspaceId == workspaceId)
                .Select(m => new { m.ProjectId, Permissions = m.Role.Permissions.Select(p => p.Code).ToList() })
                .ToListAsync();
            foreach (var project in projectMemberships.GroupBy(m => m.ProjectId))
                result[project.Key.ToString()] = project.SelectMany(m => m.Permissions).Distinct().ToList();

            _loaded[(userId, workspaceId)] = result;
            return result;
        }
    }
}
