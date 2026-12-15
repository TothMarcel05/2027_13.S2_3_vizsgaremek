using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Okligon_backend.Authorization;
using Okligon_backend.DTOs.Admin;
using Okligon_backend.DTOs.Auth;
using Okligon_backend.DTOs.Workspace;
using Okligon_backend.Extensions;
using Okligon_backend.Services.Projects;
using Okligon_backend.Services.Workspaces;
using System;
using System.Collections.Generic;
using System.Threading.Tasks;

namespace Okligon_backend.Controllers
{
    [ApiController]
    [Route("api/workspaces")]
    [Authorize]
    public class WorkspaceController : ControllerBase
    {
        private readonly IWorkspaceService _workspaceService;
        private readonly IAuthorizationService _authorizationService;
        private readonly IProjectCollaborationService _activity;

        public WorkspaceController(IWorkspaceService workspaceService, IAuthorizationService authorizationService, IProjectCollaborationService activity)
        {
            _workspaceService = workspaceService;
            _authorizationService = authorizationService;
            _activity = activity;
        }

        // Munkaterület adatait csak a tulajdonos, a tagok és a SystemAdmin olvashatják
        private Task EnsureCanReadWorkspaceAsync(Guid workspaceId) =>
            User.IsSystemAdmin()
                ? Task.CompletedTask
                : _workspaceService.EnsureWorkspaceAccessAsync(workspaceId, User.GetUserId());

        // 1. SAJÁT MUNKATERÜLETEK LISTÁZÁSA
        [HttpGet("my")]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status400BadRequest)]
        [ProducesResponseType(StatusCodes.Status401Unauthorized)]
        public async Task<IActionResult> GetMyWorkspaces([FromQuery] int page = 1, [FromQuery] int limit = 20)
        {
            if (page < 1 || limit < 1 || limit > 100)
                throw new ArgumentException("Érvénytelen lapozási paraméterek (page >= 1, 1 <= limit <= 100).");

            var userId = User.GetUserId();
            var workspaces = await _workspaceService.GetUserWorkspacesAsync(userId, page, limit);
            return Ok(workspaces);
        }

        // 2. EGYEDI MUNKATERÜLET ADATAI ([Authorize])
        [HttpGet("{workspaceId:guid}")]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status404NotFound)]
        public async Task<IActionResult> GetWorkspaceData(Guid workspaceId)
        {
            await EnsureCanReadWorkspaceAsync(workspaceId);

            var workspace = await _workspaceService.GetWorkspaceDataAsync(workspaceId)
                ?? throw new KeyNotFoundException("A megadott munkaterület nem található.");

            return Ok(workspace);
        }

        // 3. MUNKATERÜLET TAGJAINAK LISTÁZÁSA ([Authorize])
        [HttpGet("{workspaceId:guid}/members")]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status400BadRequest)]
        public async Task<IActionResult> GetWorkspaceMembers(
            Guid workspaceId,
            [FromQuery] int page = 1,
            [FromQuery] int limit = 50,
            [FromQuery] Guid? role = null)
        {
            if (page < 1 || limit < 1 || limit > 100)
                throw new ArgumentException("Érvénytelen lapozási paraméterek (page >= 1, 1 <= limit <= 100).");

            await EnsureCanReadWorkspaceAsync(workspaceId);

            var members = await _workspaceService.GetWorkspaceMembersAsync(workspaceId, page, limit, role);
            return Ok(members);
        }

        // 4. MUNKATERÜLET TÁRHELY-HASZNÁLATA ([Authorize])
        [HttpGet("{workspaceId:guid}/storage")]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status404NotFound)]
        public async Task<IActionResult> GetWorkspaceStorage(Guid workspaceId)
        {
            await EnsureCanReadWorkspaceAsync(workspaceId);

            var storage = await _workspaceService.GetWorkspaceStorageAsync(workspaceId)
                ?? throw new KeyNotFoundException("A megadott munkaterület nem található.");

            return Ok(storage);
        }

        // 5. MUNKATERÜLET PROJEKTJEINEK LISTÁZÁSA ([Authorize])
        [HttpGet("{workspaceId:guid}/projects")]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status400BadRequest)]
        public async Task<IActionResult> GetWorkspaceProjects(
            Guid workspaceId,
            [FromQuery] int page = 1,
            [FromQuery] int limit = 20,
            [FromQuery] sbyte? status = null)
        {
            if (page < 1 || limit < 1 || limit > 100)
                throw new ArgumentException("Érvénytelen lapozási paraméterek (page >= 1, 1 <= limit <= 100).");

            await EnsureCanReadWorkspaceAsync(workspaceId);

            var projects = await _workspaceService.GetWorkspaceProjectsAsync(workspaceId, page, limit, status);
            return Ok(projects);
        }

        // 6. ÚJ MUNKATERÜLET LÉTREHOZÁSA ([Authorize])
        [HttpPost]
        [ProducesResponseType(StatusCodes.Status201Created)]
        [ProducesResponseType(StatusCodes.Status400BadRequest)]
        [ProducesResponseType(StatusCodes.Status409Conflict)]
        public async Task<IActionResult> CreateWorkspace([FromBody] CreateWorkspaceDto dto)
        {
            if (string.IsNullOrWhiteSpace(dto.workspaceName))
                throw new ArgumentException("A munkaterület neve nem lehet üres.");

            var userId = User.GetUserId();
            // Ha a Service-ben már létezik a név, dobjon ott: throw new InvalidOperationException("Már létezik ilyen nevű munkaterület.");
            var workspace = await _workspaceService.CreateWorkspaceAsync(userId, dto);
            return CreatedAtAction(nameof(GetWorkspaceData), new { workspaceId = workspace.workspaceId }, workspace);
        }

        // 7. ÚJ PROJEKT LÉTREHOZÁSA A MUNKATERÜLETEN BELÜL
        [HttpPost("{workspaceId:guid}/project")]
        [Authorize(Policy = "project.create")]
        [ProducesResponseType(StatusCodes.Status201Created)]
        [ProducesResponseType(StatusCodes.Status400BadRequest)]
        public async Task<IActionResult> CreateProject(Guid workspaceId, [FromBody] CreateProjectDto dto)
        {
            if (string.IsNullOrWhiteSpace(dto.name))
                throw new ArgumentException("A projekt neve nem lehet üres.");

            var project = await _workspaceService.CreateProjectAsync(workspaceId, dto);
            return StatusCode(StatusCodes.Status201Created, project);
        }

        // 8. MUNKATERÜLET-VÁLTÁS
        [HttpPost("{workspaceId:guid}/switch")]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status403Forbidden)]
        public async Task<ActionResult<WorkspaceTokenDto>> SwitchWorkspace(Guid workspaceId)
        {
            var userId = User.GetUserId();
            // A Service által dobott UnauthorizedAccessException-t a GlobalExceptionHandler automatikusan 403-ra alakítja
            var token = await _workspaceService.SwitchWorkspaceAsync(userId, workspaceId, User.GetSessionId());
            return Ok(new WorkspaceTokenDto(token));
        }

        // 9. MUNKATERÜLET TÖRLÉSE
        [HttpDelete("{workspaceId:guid}")]
        [Authorize(Policy = "workspace.manage")]
        [ProducesResponseType(StatusCodes.Status204NoContent)]
        [ProducesResponseType(StatusCodes.Status404NotFound)]
        public async Task<IActionResult> DeleteWorkspace(Guid workspaceId)
        {
            var result = await _workspaceService.DeleteWorkspaceAsync(workspaceId);
            if (!result)
                throw new KeyNotFoundException("A megadott munkaterület nem található.");

            return NoContent();
        }

        // 10. MUNKATERÜLET ADATAINAK MÓDOSÍTÁSA
        [HttpPut("{workspaceId:guid}")]
        [Authorize(Policy = "workspace.manage")]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status400BadRequest)]
        [ProducesResponseType(StatusCodes.Status404NotFound)]
        public async Task<IActionResult> UpdateWorkspace(Guid workspaceId, [FromBody] WorkspaceDataChangeDto dto)
        {
            if (string.IsNullOrWhiteSpace(dto.workspaceName))
                throw new ArgumentException("A munkaterület neve nem lehet üres.");

            var result = await _workspaceService.UpdateWorkspaceAsync(workspaceId, dto)
                ?? throw new KeyNotFoundException("A megadott munkaterület nem található.");

            return Ok(result);
        }

        // 11. TULAJDONOSVÁLTÁS
        [HttpPut("{workspaceId:guid}/owner")]
        [Authorize(Policy = "workspace.ownership.transfer")]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status400BadRequest)]
        [ProducesResponseType(StatusCodes.Status404NotFound)]
        public async Task<IActionResult> ChangeWorkspaceOwner(Guid workspaceId, [FromBody] WorkspaceOwnerChangeDto dto)
        {
            if (dto.newOwnerId == Guid.Empty)
                throw new ArgumentException("Az új tulajdonos azonosítójának megadása kötelező.");

            var result = await _workspaceService.ChangeWorkspaceOwnerAsync(workspaceId, dto)
                ?? throw new KeyNotFoundException("A megadott munkaterület nem található.");

            return Ok(result);
        }

        // 12. TAG SZEREPKÖRÉNEK MÓDOSÍTÁSA
        [HttpPut("{workspaceId:guid}/members/{userId:guid}")]
        [Authorize(Policy = "workspace.members.manage")]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status404NotFound)]
        public async Task<IActionResult> UpdateMemberRole(Guid workspaceId, Guid userId, [FromBody] WorkspaceMemberRoleChangeDto dto)
        {
            if (!User.IsSystemAdmin())
                await _workspaceService.EnsureCanManageMemberAsync(User.GetUserId(), workspaceId, userId, dto.roleId);

            var result = await _workspaceService.UpdateMemberRoleAsync(workspaceId, userId, dto)
                ?? throw new KeyNotFoundException("A tag vagy munkaterület nem található.");

            return Ok(result);
        }

        // 12/a. MUNKATERÜLET SZEREPKÖREI: globális alapértelmezettek + a munkaterület egyedi szerepkörei
        [HttpGet("{workspaceId:guid}/roles")]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status403Forbidden)]
        [ProducesResponseType(StatusCodes.Status404NotFound)]
        public async Task<IActionResult> GetWorkspaceRoles(Guid workspaceId)
        {
            await EnsureCanReadWorkspaceAsync(workspaceId);
            return Ok(await _workspaceService.GetWorkspaceRolesAsync(workspaceId, User.IsSystemAdmin()));
        }

        // 12/b. EGYEDI SZEREPKÖR LÉTREHOZÁSA A MUNKATERÜLETEN
        [HttpPost("{workspaceId:guid}/roles")]
        [Authorize(Policy = "workspace.roles.manage")]
        [ProducesResponseType(StatusCodes.Status201Created)]
        [ProducesResponseType(StatusCodes.Status400BadRequest)]
        [ProducesResponseType(StatusCodes.Status403Forbidden)]
        [ProducesResponseType(StatusCodes.Status409Conflict)]
        public async Task<IActionResult> CreateWorkspaceRole(Guid workspaceId, [FromBody] AdminCreateRoleDto dto)
        {
            var role = await _workspaceService.CreateWorkspaceRoleAsync(User.GetUserId(), User.IsSystemAdmin(), workspaceId, dto);
            return Created($"api/workspaces/{workspaceId}/roles", role);
        }

        // 12/c. EGYEDI SZEREPKÖR JOGOSULTSÁGAINAK MÓDOSÍTÁSA (az alapértelmezett szerepkörök tiltottak)
        [HttpPut("{workspaceId:guid}/roles/{roleId:guid}/permissions")]
        [Authorize(Policy = "workspace.roles.manage")]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status400BadRequest)]
        [ProducesResponseType(StatusCodes.Status403Forbidden)]
        [ProducesResponseType(StatusCodes.Status404NotFound)]
        public async Task<IActionResult> UpdateWorkspaceRolePermissions(Guid workspaceId, Guid roleId, [FromBody] UpdateRolePermissionsDto dto)
        {
            if (dto.Permissions == null)
                throw new ArgumentException("A jogosultságok listája nem lehet null.");

            await _workspaceService.UpdateWorkspaceRolePermissionsAsync(User.GetUserId(), User.IsSystemAdmin(), workspaceId, roleId, dto);
            return Ok(new { message = "Jogosultságok frissítve." });
        }

        // 12/d. EGYEDI SZEREPKÖR TÖRLÉSE (az alapértelmezett szerepkörök tiltottak)
        [HttpDelete("{workspaceId:guid}/roles/{roleId:guid}")]
        [Authorize(Policy = "workspace.roles.manage")]
        [ProducesResponseType(StatusCodes.Status204NoContent)]
        [ProducesResponseType(StatusCodes.Status403Forbidden)]
        [ProducesResponseType(StatusCodes.Status404NotFound)]
        [ProducesResponseType(StatusCodes.Status409Conflict)]
        public async Task<IActionResult> DeleteWorkspaceRole(Guid workspaceId, Guid roleId)
        {
            await _workspaceService.DeleteWorkspaceRoleAsync(workspaceId, roleId);
            return NoContent();
        }

        // 13. TAG ELTÁVOLÍTÁSA A MUNKATERÜLETRŐL
        [HttpDelete("{workspaceId:guid}/members/{userId:guid}")]
        [Authorize(Policy = "workspace.members.manage")]
        [ProducesResponseType(StatusCodes.Status204NoContent)]
        [ProducesResponseType(StatusCodes.Status401Unauthorized)]
        [ProducesResponseType(StatusCodes.Status403Forbidden)]
        [ProducesResponseType(StatusCodes.Status404NotFound)]
        public async Task<IActionResult> RemoveMember(Guid workspaceId, Guid userId)
        {
            if (!User.IsSystemAdmin())
                await _workspaceService.EnsureCanManageMemberAsync(User.GetUserId(), workspaceId, userId);

            var result = await _workspaceService.RemoveMemberAsync(workspaceId, userId, notify: userId != User.GetUserId());
            if (!result)
                throw new KeyNotFoundException("A tag vagy munkaterület nem található.");

            return NoContent();
        }

        // 14. FELADAT LEFOGLALÁSA
        [HttpPost("tasks/reserve")]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status403Forbidden)]
        [ProducesResponseType(StatusCodes.Status404NotFound)]
        [ProducesResponseType(StatusCodes.Status409Conflict)]
        public async Task<IActionResult> ReserveTask([FromBody] ReserveTaskDto dto)
        {
            // A projekt a kérés törzsében érkezik, ezért a jogosultságot itt, a projektre ellenőrizzük
            await _authorizationService.EnsureProjectPermissionAsync(User, "task.reserve", dto.projectId);

            var currentUserId = User.GetUserId();
            var secureDto = dto with { assigneeId = currentUserId };

            // A Service által dobott KeyNotFoundException (404), InvalidOperationException (409) 
            // és UnauthorizedAccessException (403) automatikusan a megfelelő JSON választ adja!
            var result = await _workspaceService.ReserveTaskAsync(secureDto);
            await _activity.RecordAsync(dto.projectId, dto.id, currentUserId, ActivityActions.TaskReserved, new { reserved_by = currentUserId });
            return Ok(result);
        }

        // 15. FELADAT LEFOGLALÁSÁNAK LEMONDÁSA
        [HttpPost("tasks/unreserve")]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status403Forbidden)]
        [ProducesResponseType(StatusCodes.Status404NotFound)]
        [ProducesResponseType(StatusCodes.Status409Conflict)]
        public async Task<IActionResult> UnReserveTask([FromBody] ReserveTaskDto dto)
        {
            // A projekt a kérés törzsében érkezik, ezért a jogosultságot itt, a projektre ellenőrizzük
            await _authorizationService.EnsureProjectPermissionAsync(User, "task.reserve", dto.projectId);

            var currentUserId = User.GetUserId();
            var secureDto = dto with { assigneeId = currentUserId };

            await _workspaceService.UnReserveTaskAsync(secureDto);
            await _activity.RecordAsync(dto.projectId, dto.id, currentUserId, ActivityActions.TaskUnreserved, new { released_by = currentUserId });
            return Ok(new { message = "A feladat lefoglalása sikeresen lemondva." });
        }

        // 16. KILÉPÉS A MUNKATERÜLETRŐL (saját tagság megszüntetése)
        // A tulajdonos nem léphet ki (409): előbb át kell ruháznia a tulajdonjogot.
        // A munkaterület projekt- és csevegőszoba-tagságai is megszűnnek.
        [HttpPost("{workspaceId:guid}/leave")]
        [ProducesResponseType(StatusCodes.Status204NoContent)]
        [ProducesResponseType(StatusCodes.Status401Unauthorized)]
        [ProducesResponseType(StatusCodes.Status404NotFound)]
        [ProducesResponseType(StatusCodes.Status409Conflict)]
        public async Task<IActionResult> LeaveWorkspace(Guid workspaceId)
        {
            var result = await _workspaceService.RemoveMemberAsync(workspaceId, User.GetUserId());
            if (!result)
                throw new KeyNotFoundException("Nem vagy tagja ennek a munkaterületnek.");

            return NoContent();
        }
    }
}