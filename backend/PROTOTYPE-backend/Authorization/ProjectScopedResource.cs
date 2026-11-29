using Microsoft.AspNetCore.Authorization;
using System.Security.Claims;

namespace PROTOTYPE_backend.Authorization
{
    // Erőforrás-alapú ellenőrzéshez: projekthez kötött művelet, amelynek útvonalában nincs projektazonosító
    public record ProjectScopedResource(Guid ProjectId);

    public static class ProjectScopedResourceExtensions
    {
        /// <summary>A jogosultságot a projektben vagy annak munkaterületén követeli meg, különben 403.</summary>
        public static async Task EnsureProjectPermissionAsync(this IAuthorizationService authorizationService,
            ClaimsPrincipal user, string permission, Guid projectId)
        {
            var result = await authorizationService.AuthorizeAsync(user, new ProjectScopedResource(projectId), permission);
            if (!result.Succeeded)
                throw new UnauthorizedAccessException("Nincs jogosultságod a művelet végrehajtásához.");
        }
    }
}
