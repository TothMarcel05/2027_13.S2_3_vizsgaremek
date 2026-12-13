using Microsoft.AspNetCore.Authorization;
using Okligon_backend.DTOs.SoftDelete;
using System.Security.Claims;

namespace Okligon_backend.Authorization
{
    public static class TrashAccessExtensions
    {
        private const string Permission = "trash.manage";

        /// <summary>
        /// trash.manage az érintett elem munkaterületén; fájlnál / mappánál a tulajdonosi felülbírálat is érvényes.
        /// Nem értelmezhető azonosítónál az aktív munkaterület jogosultsága dönt.
        /// </summary>
        public static async Task EnsureTrashPermissionAsync(this IAuthorizationService authorizationService,
            ClaimsPrincipal user, string entityName, string entityId)
        {
            if (Guid.TryParse(entityId, out var id))
                await authorizationService.EnsurePermissionOnAsync(user, Permission, entityName, id);
            else if (!(await authorizationService.AuthorizeAsync(user, Permission)).Succeeded)
                throw new UnauthorizedAccessException("Nincs jogosultságod a művelet végrehajtásához.");
        }

        /// <summary>trash.manage nélkül csak a saját törölt fájlok / mappák adhatók vissza; ha nincs ilyen, 403.</summary>
        public static async Task<IEnumerable<DeletedItemDto>> FilterTrashAsync(this IAuthorizationService authorizationService,
            ClaimsPrincipal user, IEnumerable<DeletedItemDto> items)
        {
            if ((await authorizationService.AuthorizeAsync(user, Permission)).Succeeded)
                return items;

            var own = items.Where(i => i.EntityName == "StorageNode").ToList();
            if (own.Count == 0)
                throw new UnauthorizedAccessException("Nincs jogosultságod a művelet végrehajtásához.");
            return own;
        }
    }
}
