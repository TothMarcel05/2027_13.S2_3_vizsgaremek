using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Logging;
using Okligon_backend.Authorization;
using Okligon_backend.DTOs.SoftDelete;
using Okligon_backend.DTOs.Storage;
using Okligon_backend.Extensions;
using Okligon_backend.Services.Projects;
using Okligon_backend.Services.SoftDelete;
using Okligon_backend.Services.Storage;

namespace Okligon_backend.Controllers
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
        private readonly IProjectService _projectService;

        public StorageController(
            IStorageService storageService,
            ISoftDeleteService softDeleteService,
            ILogger<StorageController> logger,
            IAuthorizationService authorizationService,
            IProjectService projectService)
        {
            _projectService = projectService;
            _authorizationService = authorizationService;
            _storageService = storageService;
            _softDeleteService = softDeleteService;
            _logger = logger;
        }

        // 1. MUNKATERÜLET FÁJLJAINAK ÉS MAPPÁINAK LISTÁZÁSA
        // storage.read nélkül a tag csak a saját fájljait és mappáit látja.
        [HttpGet("nodes")]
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

            var canReadAll = (await _authorizationService.AuthorizeAsync(User,
                new WorkspaceOwnedResource("Workspace", workspaceId), "storage.read")).Succeeded;

            var nodes = await _storageService.GetNodesByWorkspaceAsync(workspaceId, User.GetUserId(), User.IsSystemAdmin(), ownedOnly: !canReadAll);
            if (!canReadAll && !nodes.Any())
                throw new UnauthorizedAccessException("Nincs jogosultságod a művelet végrehajtásához.");
            return Ok(nodes);
            
        }

        // 2. FÁJL LETÖLTÉSE
        [HttpGet("nodes/{id:guid}/download")]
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

            // Az új fájl a feltöltőé, ezért a láthatóságát külön storage.share jog nélkül is beállíthatja.
            await EnsureCanCreateInAsync(dto.WorkspaceId, dto.ParentId, dto.ProjectId);
            if (dto.TaskId is { } linkTaskId)
                await EnsureCanAccessTaskAsync(linkTaskId);

            var userId = User.GetUserId();
            var updatedDto = dto with { UserId = userId };

            var result = await _storageService.UploadFileAsync(updatedDto, User.IsSystemAdmin());
            return CreatedAtAction(nameof(DownloadFile), new { id = result.Id }, result);
            
        }

        // 4. MAPPA LÉTREHOZÁSA
        [HttpPost("folders")]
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

            await EnsureCanCreateInAsync(dto.WorkspaceId, dto.ParentId, dto.ProjectId);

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

        // 5/a. FELADATHOZ CSATOLT FÁJLOK (a feladatot és a projektet látó tagoknak, szerepkör-láthatóság szerint szűrve)
        [HttpGet("tasks/{taskId:guid}/files")]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status403Forbidden)]
        [ProducesResponseType(StatusCodes.Status404NotFound)]
        public async Task<IActionResult> GetTaskFiles(Guid taskId)
        {
            await EnsureCanAccessTaskAsync(taskId);
            return Ok(await _storageService.GetTaskFilesAsync(taskId, User.GetUserId(), User.IsSystemAdmin()));
        }

        // 5/a-2. MEGLÉVŐ PROJEKTFÁJL CSATOLÁSA FELADATHOZ / LEVÁLASZTÁSA (TaskId = null)
        [HttpPut("nodes/{id:guid}/task")]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status400BadRequest)]
        [ProducesResponseType(StatusCodes.Status403Forbidden)]
        [ProducesResponseType(StatusCodes.Status404NotFound)]
        public async Task<IActionResult> SetNodeTask(Guid id, [FromBody] SetNodeTaskDto dto)
        {
            await _authorizationService.EnsurePermissionOnAsync(User, "storage.write", "StorageNode", id);
            await _storageService.EnsureNodeVisibleAsync(id, User.GetUserId(), User.IsSystemAdmin());
            if (dto.TaskId is { } taskId)
                await EnsureCanAccessTaskAsync(taskId);

            return Ok(await _storageService.SetNodeTaskAsync(id, dto.TaskId, User.GetUserId(), User.IsSystemAdmin()));
        }

        // A feladat projektjének tagja (vagy SystemAdmin) és a feladat számára látható
        private async Task EnsureCanAccessTaskAsync(Guid taskId)
        {
            var task = await _projectService.GetProjectTaskAsync(taskId)
                ?? throw new KeyNotFoundException("A megadott feladat nem található.");
            if (!User.IsSystemAdmin())
            {
                await _projectService.EnsureProjectAccessAsync(task.projectId, User.GetUserId());
                await _projectService.EnsureTaskVisibleAsync(taskId, User.GetUserId());
            }
        }

        // 5/b. ÁTHELYEZÉS MÁSIK MAPPÁBA
        [HttpPut("nodes/{id:guid}/move")]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status400BadRequest)]
        [ProducesResponseType(StatusCodes.Status403Forbidden)]
        [ProducesResponseType(StatusCodes.Status404NotFound)]
        [ProducesResponseType(StatusCodes.Status409Conflict)]
        public async Task<IActionResult> MoveNode(Guid id, [FromBody] MoveNodeDto dto)
        {
            await _authorizationService.EnsurePermissionOnAsync(User, "storage.write", "StorageNode", id);
            await _storageService.EnsureNodeVisibleAsync(id, User.GetUserId(), User.IsSystemAdmin());

            // A célmappa: a saját mappa, vagy ahol a hívó írhat. A gyökérbe a saját elem mindig visszavihető.
            if (dto.ParentId is { } target)
                await _authorizationService.EnsurePermissionOnAsync(User, "storage.write", "StorageNode", target);

            return Ok(await _storageService.MoveNodeAsync(id, dto.ParentId, User.GetUserId(), User.IsSystemAdmin()));
        }

        // Saját mappába szerepkörtől függetlenül lehet tölteni; egyébként storage.write kell a munkaterületen.
        private async Task EnsureCanCreateInAsync(Guid workspaceId, Guid? parentId, Guid? projectId)
        {
            if (parentId is { } parent && projectId == null
                && (await _authorizationService.AuthorizeAsync(User, new WorkspaceOwnedResource("StorageNode", parent), "storage.write")).Succeeded)
                return;

            await _authorizationService.EnsurePermissionOnAsync(User, "storage.write", "Workspace", workspaceId);
        }

        // 6. TÁRHELY ELEM LOMTÁRBA HELYEZÉSE
        [HttpDelete("nodes/{id:guid}")]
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
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status401Unauthorized)]
        [ProducesResponseType(StatusCodes.Status403Forbidden)]
        [ProducesResponseType(StatusCodes.Status404NotFound)]
        [ProducesResponseType(StatusCodes.Status500InternalServerError)]
        public async Task<IActionResult> ShareWithRole(Guid id, Guid roleId)
        {
            await _authorizationService.EnsurePermissionOnAsync(User, "storage.share", "StorageNode", id);
            await _storageService.EnsureNodeVisibleAsync(id, User.GetUserId(), User.IsSystemAdmin());

            var success = await _storageService.ShareNodeWithRoleAsync(id, roleId, User.GetUserId());

            if (!success)
            {
                return NotFound(new { error = new { message = "A fájl/mappa vagy a szerepkör nem található.", code = "NEM_TALALHATO" } });
            }

            return Ok(new { message = "A hozzáférés sikeresen megadva." });
            
        }

        // 7/b. LÁTHATÓSÁG BEÁLLÍTÁSA SZEREPKÖRÖKKEL (üres lista = a munkaterület minden tagja láthatja)
        [HttpPut("nodes/{id:guid}/roles")]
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
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status401Unauthorized)]
        [ProducesResponseType(StatusCodes.Status403Forbidden)]
        [ProducesResponseType(StatusCodes.Status500InternalServerError)]
        public async Task<IActionResult> GetVisibilityRoles([FromQuery] Guid? workspaceId = null)
        {
            // Csak az aktív munkaterület szerepkörei kérdezhetők le (a SystemAdmin bármelyikét kérheti)
            var activeWorkspace = Guid.TryParse(User.FindFirst("active_workspace_id")?.Value, out var active) ? active : (Guid?)null;

            // storage.share nélkül az kérheti le, akinek van saját eleme az aktív munkaterületen.
            if (!(await _authorizationService.AuthorizeAsync(User, "storage.share")).Succeeded
                && !(activeWorkspace is { } ws && (await _storageService.GetNodesByWorkspaceAsync(ws, User.GetUserId(), false, ownedOnly: true)).Any()))
                throw new UnauthorizedAccessException("Nincs jogosultságod a művelet végrehajtásához.");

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

            await _authorizationService.EnsureTrashPermissionAsync(User, dto.EntityName, dto.EntityId);

            var success = await _softDeleteService.SoftDeleteAsync(secureDto);
            if (!success)
            {
                return BadRequest(new { error = new { message = "A törlés nem hajtható végre vagy az elem nem található.", code = "ERVENYTELEN_KERES" } });
            }

            return Ok(new { message = "Az elem sikeresen Soft-Delete állapotba került." });
            
        }

        // 10. ÁLTALÁNOS VISSZAÁLLÍTÁS A LOMTÁRBÓL
        [HttpPost("restore")]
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

            await _authorizationService.EnsureTrashPermissionAsync(User, dto.EntityName, dto.EntityId);

            var success = await _softDeleteService.RestoreAsync(dto);
            if (!success)
            {
                return BadRequest(new { error = new { message = "A visszaállítás nem lehetséges (a megőrzési idő lejárt vagy az elem nem található).", code = "ERVENYTELEN_KERES" } });
            }

            return Ok(new { message = "Az elem sikeresen visszaállításra került." });
            
        }

        // 11. LOMTÁR LEKÉRDEZÉSE
        // trash.manage nélkül csak a saját törölt fájlok és mappák jelennek meg.
        [HttpGet("trash")]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status401Unauthorized)]
        [ProducesResponseType(StatusCodes.Status403Forbidden)]
        [ProducesResponseType(StatusCodes.Status500InternalServerError)]
        public async Task<IActionResult> GetMyTrash()
        {
            var userId = User.GetUserId();
            var deletedItems = await _softDeleteService.GetDeletedItemsAsync(userId);
            return Ok(await _authorizationService.FilterTrashAsync(User, deletedItems));
            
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