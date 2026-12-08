using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Logging;
using PROTOTYPE_backend.Authorization;
using PROTOTYPE_backend.DTOs.SoftDelete;
using PROTOTYPE_backend.DTOs.Storage;
using PROTOTYPE_backend.Extensions;
using PROTOTYPE_backend.Services.SoftDelete;
using PROTOTYPE_backend.Services.Storage;

namespace PROTOTYPE_backend.Controllers
{
    [Authorize]
    [ApiController]
    [Route("api/storage")]
    public class StorageController : ControllerBase
    {
        private readonly IStorageService _storageService;
        private readonly ISoftDeleteService _softDeleteService;
        private readonly ILogger<StorageController> _logger;

        private readonly IAuthorizationService _authorizationService;

        public StorageController(
            IStorageService storageService,
            ISoftDeleteService softDeleteService,
            ILogger<StorageController> logger,
            IAuthorizationService authorizationService)
        {
            _authorizationService = authorizationService;
            _storageService = storageService;
            _softDeleteService = softDeleteService;
            _logger = logger;
        }

        // 1. MUNKATERÜLET FÁJLJAINAK ÉS MAPPÁINAK LISTÁZÁSA
        [HttpGet("nodes")]
        [Authorize(Policy = "storage.read")]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status400BadRequest)]
        [ProducesResponseType(StatusCodes.Status401Unauthorized)]
        [ProducesResponseType(StatusCodes.Status403Forbidden)]
        [ProducesResponseType(StatusCodes.Status500InternalServerError)]
        public async Task<IActionResult> GetNodes([FromQuery] Guid workspaceId)
        {
            if (workspaceId == Guid.Empty)
            {
                return BadRequest(new { error = new { message = "A 'workspaceId' megadása kötelező.", code = "ERVENYTELEN_KERES" } });
            }

            await _authorizationService.EnsurePermissionOnAsync(User, "storage.read", "Workspace", workspaceId);

            var nodes = await _storageService.GetNodesByWorkspaceAsync(workspaceId, User.GetUserId(), User.IsSystemAdmin());
            return Ok(nodes);
            
        }

        // 2. FÁJL LETÖLTÉSE
        [HttpGet("nodes/{id:guid}/download")]
        [Authorize(Policy = "storage.read")]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status401Unauthorized)]
        [ProducesResponseType(StatusCodes.Status403Forbidden)]
        [ProducesResponseType(StatusCodes.Status404NotFound)]
        [ProducesResponseType(StatusCodes.Status500InternalServerError)]
        public async Task<IActionResult> DownloadFile(Guid id)
        {
            await _authorizationService.EnsurePermissionOnAsync(User, "storage.read", "StorageNode", id);
            await _storageService.EnsureNodeVisibleAsync(id, User.GetUserId(), User.IsSystemAdmin());

            var fileData = await _storageService.GetFileStreamAsync(id);

            if (fileData == null)
            {
                return NotFound(new { error = new { message = "A fájl nem található vagy törölve lett.", code = "NEM_TALALHATO" } });
            }

            var (fileStream, contentType, fileName) = fileData.Value;
            return File(fileStream, contentType, fileName);
            
        }

        // 3. FÁJL FELTÖLTÉSE
        [HttpPost("upload")]
        [Authorize(Policy = "storage.write")]
        [Consumes("multipart/form-data")]
        // 25 MB fájl + a multipart keret tartaléka; a pontos fájlméret-korlátot a StorageService ellenőrzi (400).
        [RequestSizeLimit(StorageService.MaxUploadBytes + 1024 * 1024)]
        [RequestFormLimits(MultipartBodyLengthLimit = StorageService.MaxUploadBytes + 1024 * 1024)]
        [ProducesResponseType(StatusCodes.Status201Created)]
        [ProducesResponseType(StatusCodes.Status400BadRequest)]
        [ProducesResponseType(StatusCodes.Status401Unauthorized)]
        [ProducesResponseType(StatusCodes.Status403Forbidden)]
        [ProducesResponseType(StatusCodes.Status404NotFound)]
        [ProducesResponseType(StatusCodes.Status500InternalServerError)]
        public async Task<IActionResult> UploadFile([FromForm] UploadFileDto dto)
        {
            if (dto.File == null || dto.File.Length == 0)
            {
                return BadRequest(new { error = new { message = "A feltöltendő fájl nem lehet üres.", code = "ERVENYTELEN_KERES" } });
            }

            if (dto.WorkspaceId == Guid.Empty)
            {
                return BadRequest(new { error = new { message = "A 'WorkspaceId' megadása kötelező.", code = "ERVENYTELEN_KERES" } });
            }

            await _authorizationService.EnsurePermissionOnAsync(User, "storage.write", "Workspace", dto.WorkspaceId);

            if (dto.RoleIds is { Count: > 0 })
                await _authorizationService.EnsurePermissionOnAsync(User, "storage.share", "Workspace", dto.WorkspaceId);

            var userId = User.GetUserId();
            var updatedDto = dto with { UserId = userId };

            var result = await _storageService.UploadFileAsync(updatedDto, User.IsSystemAdmin());
            return CreatedAtAction(nameof(DownloadFile), new { id = result.Id }, result);
            
        }

        // 4. MAPPA LÉTREHOZÁSA
        [HttpPost("folders")]
        [Authorize(Policy = "storage.write")]
        [ProducesResponseType(StatusCodes.Status201Created)]
        [ProducesResponseType(StatusCodes.Status400BadRequest)]
        [ProducesResponseType(StatusCodes.Status401Unauthorized)]
        [ProducesResponseType(StatusCodes.Status403Forbidden)]
        [ProducesResponseType(StatusCodes.Status500InternalServerError)]
        public async Task<IActionResult> CreateFolder([FromBody] CreateFolderDto dto)
        {
            if (dto.WorkspaceId == Guid.Empty || string.IsNullOrWhiteSpace(dto.FolderName))
            {
                return BadRequest(new { error = new { message = "A munkaterület azonosítója és a mappa neve kötelező.", code = "ERVENYTELEN_KERES" } });
            }

            await _authorizationService.EnsurePermissionOnAsync(User, "storage.write", "Workspace", dto.WorkspaceId);

            if (dto.RoleIds is { Count: > 0 })
                await _authorizationService.EnsurePermissionOnAsync(User, "storage.share", "Workspace", dto.WorkspaceId);

            var userId = User.GetUserId();
            var folder = await _storageService.CreateFolderAsync(
                dto.WorkspaceId,
                dto.ProjectId,
                dto.ParentId,
                dto.FolderName,
                userId,
                dto.RoleIds,
                User.IsSystemAdmin()
            );

            return StatusCode(StatusCodes.Status201Created, folder);
            
        }

        // 5. CSOMÓPONT ADATAINAK MÓDOSÍTÁSA
        [HttpPut("nodes/change-data")]
        [Authorize(Policy = "storage.write")]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status400BadRequest)]
        [ProducesResponseType(StatusCodes.Status401Unauthorized)]
        [ProducesResponseType(StatusCodes.Status403Forbidden)]
        [ProducesResponseType(StatusCodes.Status404NotFound)]
        [ProducesResponseType(StatusCodes.Status500InternalServerError)]
        public async Task<IActionResult> ChangeNodeData([FromBody] GetNodesRequestDto dto)
        {
            if (dto.NodeId == Guid.Empty)
            {
                return BadRequest(new { error = new { message = "A 'NodeId' megadása kötelező.", code = "ERVENYTELEN_KERES" } });
            }

            await _authorizationService.EnsurePermissionOnAsync(User, "storage.write", "StorageNode", dto.NodeId.GetValueOrDefault());
            await _storageService.EnsureNodeVisibleAsync(dto.NodeId.GetValueOrDefault(), User.GetUserId(), User.IsSystemAdmin());

            var result = await _storageService.ChangeNodeData(dto);
            return Ok(result);
            
        }

        // 6. TÁRHELY ELEM LOMTÁRBA HELYEZÉSE
        [HttpDelete("nodes/{id:guid}")]
        [Authorize(Policy = "storage.delete")]
        [ProducesResponseType(StatusCodes.Status204NoContent)]
        [ProducesResponseType(StatusCodes.Status401Unauthorized)]
        [ProducesResponseType(StatusCodes.Status403Forbidden)]
        [ProducesResponseType(StatusCodes.Status404NotFound)]
        [ProducesResponseType(StatusCodes.Status500InternalServerError)]
        public async Task<IActionResult> SoftDeleteNode(Guid id)
        {
            await _authorizationService.EnsurePermissionOnAsync(User, "storage.delete", "StorageNode", id);
            await _storageService.EnsureNodeVisibleAsync(id, User.GetUserId(), User.IsSystemAdmin());

            var userId = User.GetUserId();
            var success = await _storageService.SoftDeleteNodeAsync(id, userId);

            if (!success)
            {
                return NotFound(new { error = new { message = "A fájl vagy mappa nem található, vagy már törölve lett.", code = "NEM_TALALHATO" } });
            }

            return NoContent();
            
        }

        // 7. MEGOSZTÁS SZEREPKÖRREL
        [HttpPost("nodes/{id:guid}/share/{roleId:guid}")]
        [Authorize(Policy = "storage.share")]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status401Unauthorized)]
        [ProducesResponseType(StatusCodes.Status403Forbidden)]
        [ProducesResponseType(StatusCodes.Status404NotFound)]
        [ProducesResponseType(StatusCodes.Status500InternalServerError)]
        public async Task<IActionResult> ShareWithRole(Guid id, Guid roleId)
        {
            await _authorizationService.EnsurePermissionOnAsync(User, "storage.share", "StorageNode", id);
            await _storageService.EnsureNodeVisibleAsync(id, User.GetUserId(), User.IsSystemAdmin());

            var success = await _storageService.ShareNodeWithRoleAsync(id, roleId);

            if (!success)
            {
                return NotFound(new { error = new { message = "A fájl/mappa vagy a szerepkör nem található.", code = "NEM_TALALHATO" } });
            }

            return Ok(new { message = "A hozzáférés sikeresen megadva." });
            
        }

        // 7/b. LÁTHATÓSÁG BEÁLLÍTÁSA SZEREPKÖRÖKKEL (üres lista = a munkaterület minden tagja láthatja)
        [HttpPut("nodes/{id:guid}/roles")]
        [Authorize(Policy = "storage.share")]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status400BadRequest)]
        [ProducesResponseType(StatusCodes.Status401Unauthorized)]
        [ProducesResponseType(StatusCodes.Status403Forbidden)]
        [ProducesResponseType(StatusCodes.Status404NotFound)]
        [ProducesResponseType(StatusCodes.Status409Conflict)]
        [ProducesResponseType(StatusCodes.Status500InternalServerError)]
        public async Task<IActionResult> SetNodeRoles(Guid id, [FromBody] SetNodeRolesDto dto)
        {
            await _authorizationService.EnsurePermissionOnAsync(User, "storage.share", "StorageNode", id);

            var roleIds = await _storageService.SetNodeRolesAsync(id, dto.RoleIds ?? new List<Guid>(), User.GetUserId(), User.IsSystemAdmin());
            return Ok(new { nodeId = id, roleIds });
        }

        // 7/a. A LÁTHATÓSÁGHOZ VÁLASZTHATÓ SZEREPKÖRÖK
        [HttpGet("roles")]
        [Authorize(Policy = "storage.share")]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status401Unauthorized)]
        [ProducesResponseType(StatusCodes.Status403Forbidden)]
        [ProducesResponseType(StatusCodes.Status500InternalServerError)]
        public async Task<IActionResult> GetVisibilityRoles([FromQuery] Guid? workspaceId = null)
        {
            // Csak az aktív munkaterület szerepkörei kérdezhetők le (a SystemAdmin bármelyikét kérheti)
            var activeWorkspace = Guid.TryParse(User.FindFirst("active_workspace_id")?.Value, out var active) ? active : (Guid?)null;
            var roles = await _storageService.GetVisibilityRolesAsync(User.IsSystemAdmin() ? workspaceId ?? activeWorkspace : activeWorkspace);
            return Ok(roles);
        }

        // 7/c. A PROJEKT MAPPÁJA ("Projektek/<projekt neve>"), SZÜKSÉG ESETÉN LÉTREHOZVA
        [HttpGet("projects/{projectId:guid}/folder")]
        [Authorize(Policy = "storage.read")]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status401Unauthorized)]
        [ProducesResponseType(StatusCodes.Status403Forbidden)]
        [ProducesResponseType(StatusCodes.Status404NotFound)]
        [ProducesResponseType(StatusCodes.Status500InternalServerError)]
        public async Task<IActionResult> GetProjectFolder(Guid projectId)
        {
            await _authorizationService.EnsurePermissionOnAsync(User, "storage.read", "Project", projectId);

            var folder = await _storageService.GetProjectFolderAsync(projectId, User.GetUserId(), User.IsSystemAdmin());
            return Ok(folder);
        }

        // 8. TÁRHELY ELEM VISSZAÁLLÍTÁSA
        [HttpPost("nodes/{id:guid}/restore")]
        [Authorize(Policy = "trash.manage")]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status401Unauthorized)]
        [ProducesResponseType(StatusCodes.Status403Forbidden)]
        [ProducesResponseType(StatusCodes.Status404NotFound)]
        [ProducesResponseType(StatusCodes.Status500InternalServerError)]
        public async Task<IActionResult> RestoreNode(Guid id)
        {
            await _authorizationService.EnsurePermissionOnAsync(User, "trash.manage", "StorageNode", id);
            await _storageService.EnsureNodeVisibleAsync(id, User.GetUserId(), User.IsSystemAdmin());

            var success = await _storageService.RestoreNodeAsync(id);

            if (!success)
            {
                return NotFound(new { error = new { message = "A fájl vagy mappa nem található, vagy nincs törölt állapotban.", code = "NEM_TALALHATO" } });
            }

            return Ok(new { message = "Sikeresen helyreállítva." });
            
        }

        // 9. ÁLTALÁNOS SOFT DELETE (LOMTÁRBA HELYEZÉS)
        [HttpPost("delete")]
        [Authorize(Policy = "trash.manage")]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status400BadRequest)]
        [ProducesResponseType(StatusCodes.Status401Unauthorized)]
        [ProducesResponseType(StatusCodes.Status403Forbidden)]
        [ProducesResponseType(StatusCodes.Status500InternalServerError)]
        public async Task<IActionResult> SoftDelete([FromBody] SoftDeleteRequestDto dto)
        {
            if (string.IsNullOrWhiteSpace(dto.EntityName) || string.IsNullOrWhiteSpace(dto.EntityId))
            {
                return BadRequest(new { error = new { message = "Az 'EntityName' és az 'EntityId' megadása kötelező.", code = "ERVENYTELEN_KERES" } });
            }

            var currentUserId = User.GetUserId();
            var secureDto = dto with { UserId = currentUserId };

            if (dto.EntityName == "AppUser" && !User.IsSystemAdmin())
                throw new UnauthorizedAccessException("Felhasználói fiókot csak rendszeradminisztrátor helyezhet lomtárba.");

            if (Guid.TryParse(dto.EntityId, out var entityId))
                await _authorizationService.EnsurePermissionOnAsync(User, "trash.manage", dto.EntityName, entityId);

            var success = await _softDeleteService.SoftDeleteAsync(secureDto);
            if (!success)
            {
                return BadRequest(new { error = new { message = "A törlés nem hajtható végre vagy az elem nem található.", code = "ERVENYTELEN_KERES" } });
            }

            return Ok(new { message = "Az elem sikeresen Soft-Delete állapotba került." });
            
        }

        // 10. ÁLTALÁNOS VISSZAÁLLÍTÁS A LOMTÁRBÓL
        [HttpPost("restore")]
        [Authorize(Policy = "trash.manage")]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status400BadRequest)]
        [ProducesResponseType(StatusCodes.Status401Unauthorized)]
        [ProducesResponseType(StatusCodes.Status403Forbidden)]
        [ProducesResponseType(StatusCodes.Status500InternalServerError)]
        public async Task<IActionResult> Restore([FromBody] RestoreRequestDto dto)
        {
            if (string.IsNullOrWhiteSpace(dto.EntityName) || string.IsNullOrWhiteSpace(dto.EntityId))
            {
                return BadRequest(new { error = new { message = "Az 'EntityName' és az 'EntityId' megadása kötelező.", code = "ERVENYTELEN_KERES" } });
            }

            if (dto.EntityName == "AppUser" && !User.IsSystemAdmin())
                throw new UnauthorizedAccessException("Felhasználói fiókot csak rendszeradminisztrátor állíthat vissza.");

            if (Guid.TryParse(dto.EntityId, out var entityId))
                await _authorizationService.EnsurePermissionOnAsync(User, "trash.manage", dto.EntityName, entityId);

            var success = await _softDeleteService.RestoreAsync(dto);
            if (!success)
            {
                return BadRequest(new { error = new { message = "A visszaállítás nem lehetséges (a megőrzési idő lejárt vagy az elem nem található).", code = "ERVENYTELEN_KERES" } });
            }

            return Ok(new { message = "Az elem sikeresen visszaállításra került." });
            
        }

        // 11. LOMTÁR LEKÉRDEZÉSE
        [HttpGet("trash")]
        [Authorize(Policy = "trash.manage")]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status401Unauthorized)]
        [ProducesResponseType(StatusCodes.Status403Forbidden)]
        [ProducesResponseType(StatusCodes.Status500InternalServerError)]
        public async Task<IActionResult> GetMyTrash()
        {
            var userId = User.GetUserId();
            var deletedItems = await _softDeleteService.GetDeletedItemsAsync(userId);
            return Ok(deletedItems);
            
        }

        // 12. LEJÁRT REKORDOK VÉGLEGES TÖRLÉSE
        [HttpDelete("purge-expired")]
        [Authorize(Policy = "system.trash.purge")]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status401Unauthorized)]
        [ProducesResponseType(StatusCodes.Status403Forbidden)]
        [ProducesResponseType(StatusCodes.Status500InternalServerError)]
        public async Task<IActionResult> PurgeExpired()
        {
            var count = await _softDeleteService.HardDeleteExpiredItemsAsync();
            return Ok(new
            {
                deletedCount = count,
                message = $"{count} db lejárt rekord véglegesen törölve lett."
            });
            
        }
    }
}