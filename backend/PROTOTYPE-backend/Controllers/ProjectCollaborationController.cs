using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using PROTOTYPE_backend.Authorization;
using PROTOTYPE_backend.DTOs.Project;
using PROTOTYPE_backend.Extensions;
using PROTOTYPE_backend.Services.Projects;

namespace PROTOTYPE_backend.Controllers
{
    /// <summary>
    /// Projekttagok kezelése, feladatkommentek és a projekt tevékenységnaplója.
    /// Olvasás: a projekt olvasására jogosultak (munkaterület- vagy projekttag, SystemAdmin).
    /// </summary>
    [Authorize]
    [ApiController]
    [Route("api/projects")]
    public class ProjectCollaborationController : ControllerBase
    {
        private readonly IProjectCollaborationService _collaboration;
        private readonly IProjectService _projectService;
        private readonly IAuthorizationService _authorizationService;

        public ProjectCollaborationController(IProjectCollaborationService collaboration, IProjectService projectService, IAuthorizationService authorizationService)
        {
            _collaboration = collaboration;
            _projectService = projectService;
            _authorizationService = authorizationService;
        }

        private Task EnsureCanReadProjectAsync(Guid projectId) =>
            User.IsSystemAdmin() ? Task.CompletedTask : _projectService.EnsureProjectAccessAsync(projectId, User.GetUserId());

        /// <summary>A feladat létezik, a projektje olvasható, és a hívó szerepköre szerint is látja.</summary>
        private async Task<Guid> EnsureCanSeeTaskAsync(Guid taskId)
        {
            var projectId = await _collaboration.GetTaskProjectIdAsync(taskId);
            await EnsureCanReadProjectAsync(projectId);
            await _projectService.EnsureTaskVisibleAsync(taskId, User.IsSystemAdmin() ? null : User.GetUserId());
            return projectId;
        }

        // ---------- Projekttagok ----------

        // GET /api/projects/{projectId}/members -> A projekt tagjai a szerepköreikkel
        [HttpGet("{projectId:guid}/members")]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status403Forbidden)]
        [ProducesResponseType(StatusCodes.Status404NotFound)]
        public async Task<IActionResult> GetMembers(Guid projectId)
        {
            await EnsureCanReadProjectAsync(projectId);
            return Ok(await _collaboration.GetMembersAsync(projectId));
        }

        // PUT /api/projects/{projectId}/members/{userId} -> Munkaterület-tag felvétele a projektbe / szerepköreinek cseréje
        [HttpPut("{projectId:guid}/members/{userId:guid}")]
        [Authorize(Policy = "project.edit")]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status400BadRequest)]
        [ProducesResponseType(StatusCodes.Status403Forbidden)]
        [ProducesResponseType(StatusCodes.Status404NotFound)]
        public async Task<IActionResult> SetMemberRoles(Guid projectId, Guid userId, [FromBody] SetProjectMemberRolesDto dto)
        {
            var member = await _collaboration.SetMemberRolesAsync(projectId, userId, dto.RoleIds, User.GetUserId(), User.IsSystemAdmin());
            return Ok(member);
        }

        // DELETE /api/projects/{projectId}/members/{userId} -> Tag eltávolítása (project.edit), vagy saját kilépés a projektből
        [HttpDelete("{projectId:guid}/members/{userId:guid}")]
        [ProducesResponseType(StatusCodes.Status204NoContent)]
        [ProducesResponseType(StatusCodes.Status403Forbidden)]
        [ProducesResponseType(StatusCodes.Status404NotFound)]
        public async Task<IActionResult> RemoveMember(Guid projectId, Guid userId)
        {
            var callerId = User.GetUserId();
            if (userId == callerId)
                await EnsureCanReadProjectAsync(projectId);
            else
                await _authorizationService.EnsureProjectPermissionAsync(User, "project.edit", projectId);

            await _collaboration.RemoveMemberAsync(projectId, userId, callerId, User.IsSystemAdmin());
            return NoContent();
        }

        // ---------- Tevékenységnapló ----------

        // GET /api/projects/{projectId}/activity?page=1&limit=30 -> Legújabb bejegyzések elöl
        [HttpGet("{projectId:guid}/activity")]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status400BadRequest)]
        [ProducesResponseType(StatusCodes.Status403Forbidden)]
        [ProducesResponseType(StatusCodes.Status404NotFound)]
        public async Task<IActionResult> GetActivity(Guid projectId, [FromQuery] int page = 1, [FromQuery] int limit = 30)
        {
            if (page < 1 || limit < 1 || limit > 100)
                return BadRequest(new { error = new { message = "Érvénytelen lapozási paraméterek (page >= 1, 1 <= limit <= 100).", code = "ERVENYTELEN_KERES" } });

            await EnsureCanReadProjectAsync(projectId);
            return Ok(await _collaboration.GetActivityAsync(projectId, page, limit));
        }

        // ---------- Feladatkommentek ----------

        // GET /api/projects/tasks/{taskId}/comments -> A feladat kommentjei időrendben
        [HttpGet("tasks/{taskId:guid}/comments")]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status403Forbidden)]
        [ProducesResponseType(StatusCodes.Status404NotFound)]
        public async Task<IActionResult> GetComments(Guid taskId)
        {
            await EnsureCanSeeTaskAsync(taskId);
            return Ok(await _collaboration.GetCommentsAsync(taskId));
        }

        // POST /api/projects/tasks/{taskId}/comments -> Új komment (aki látja a feladatot, hozzászólhat)
        [HttpPost("tasks/{taskId:guid}/comments")]
        [ProducesResponseType(StatusCodes.Status201Created)]
        [ProducesResponseType(StatusCodes.Status400BadRequest)]
        [ProducesResponseType(StatusCodes.Status403Forbidden)]
        [ProducesResponseType(StatusCodes.Status404NotFound)]
        public async Task<IActionResult> AddComment(Guid taskId, [FromBody] CreateCommentDto dto)
        {
            await EnsureCanSeeTaskAsync(taskId);
            var comment = await _collaboration.AddCommentAsync(taskId, User.GetUserId(), dto.Content);
            return StatusCode(StatusCodes.Status201Created, comment);
        }

        // DELETE /api/projects/tasks/comments/{commentId} -> A szerző, vagy task.edit jogosultsággal bárki törölheti
        [HttpDelete("tasks/comments/{commentId:guid}")]
        [ProducesResponseType(StatusCodes.Status204NoContent)]
        [ProducesResponseType(StatusCodes.Status403Forbidden)]
        [ProducesResponseType(StatusCodes.Status404NotFound)]
        public async Task<IActionResult> DeleteComment(Guid commentId)
        {
            var (taskId, authorId) = await _collaboration.GetCommentOwnerAsync(commentId);
            var projectId = await EnsureCanSeeTaskAsync(taskId);
            if (authorId != User.GetUserId())
                await _authorizationService.EnsureProjectPermissionAsync(User, "task.edit", projectId);

            await _collaboration.DeleteCommentAsync(commentId);
            return NoContent();
        }
    }
}
