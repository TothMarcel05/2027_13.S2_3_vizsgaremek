using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Okligon_backend.Authorization;
using Okligon_backend.DTOs.Notification;
using Okligon_backend.Extensions;
using Okligon_backend.Services.Notification;
using Okligon_backend.Services.Projects;

namespace Okligon_backend.Controllers
{
    [Authorize]
    [ApiController]
    [Route("api/projects/{projectId:guid}/notifications")]
    public class ProjectNotificationsController : ControllerBase
    {
        public const string SendPermission = "project.notifications.send";

        private readonly IProjectBroadcastService _broadcast;
        private readonly IProjectService _projectService;
        private readonly IAuthorizationService _authorizationService;

        public ProjectNotificationsController(IProjectBroadcastService broadcast, IProjectService projectService, IAuthorizationService authorizationService)
        {
            _broadcast = broadcast;
            _projectService = projectService;
            _authorizationService = authorizationService;
        }

        // GET /api/projects/{projectId}/notifications/targets -> küldhet-e a hívó, és kiknek
        [HttpGet("targets")]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status403Forbidden)]
        [ProducesResponseType(StatusCodes.Status404NotFound)]
        public async Task<IActionResult> GetTargets(Guid projectId)
        {
            if (!User.IsSystemAdmin())
                await _projectService.EnsureProjectAccessAsync(projectId, User.GetUserId());

            var canSend = (await _authorizationService.AuthorizeAsync(User, new ProjectScopedResource(projectId), SendPermission)).Succeeded;
            return Ok(await _broadcast.GetTargetsAsync(projectId, User.GetUserId(), canSend));
        }

        // POST /api/projects/{projectId}/notifications -> körüzenet mindenkinek, szerepköröknek vagy személyeknek
        [HttpPost]
        [ProducesResponseType(StatusCodes.Status201Created)]
        [ProducesResponseType(StatusCodes.Status400BadRequest)]
        [ProducesResponseType(StatusCodes.Status403Forbidden)]
        [ProducesResponseType(StatusCodes.Status404NotFound)]
        public async Task<IActionResult> Send(Guid projectId, [FromBody] SendBroadcastDto dto)
        {
            await _authorizationService.EnsureProjectPermissionAsync(User, SendPermission, projectId);
            var result = await _broadcast.SendAsync(projectId, User.GetUserId(), dto);
            return StatusCode(StatusCodes.Status201Created, result);
        }
    }
}
