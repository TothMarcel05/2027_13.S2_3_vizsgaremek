using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Logging;
using PROTOTYPE_backend.Authorization;
using PROTOTYPE_backend.DTOs.Project;
using PROTOTYPE_backend.DTOs.Workspace;
using PROTOTYPE_backend.Extensions;
using PROTOTYPE_backend.Services.Notification;
using PROTOTYPE_backend.Services.Projects;
using PROTOTYPE_backend.Services.Workspaces;
using System;
using System.Threading.Tasks;

namespace PROTOTYPE_backend.Controllers
{
    [Authorize]
    [ApiController]
    [Route("api/projects")]
    public class ProjectController : ControllerBase
    {
        private readonly IProjectService _projectService;
        private readonly ILogger<ProjectController> _logger;

        private readonly IWorkspaceService _workspaceService;
        private readonly IAuthorizationService _authorizationService;
        private readonly IProjectCollaborationService _activity;
        private readonly INotificationPublisher _notifications;

        public ProjectController(IProjectService projectService, ILogger<ProjectController> logger, IWorkspaceService workspaceService,
            IAuthorizationService authorizationService, IProjectCollaborationService activity, INotificationPublisher notifications)
        {
            _activity = activity;
            _notifications = notifications;
            _authorizationService = authorizationService;
            _workspaceService = workspaceService;
            _projectService = projectService;
            _logger = logger;
        }

        // Projektet és feladatot a munkaterület tulajdonosa és tagjai, a projekt tagjai és a SystemAdmin olvashatnak
        private Task EnsureCanReadProjectAsync(Guid projectId) =>
            User.IsSystemAdmin()
                ? Task.CompletedTask
                : _projectService.EnsureProjectAccessAsync(projectId, User.GetUserId());

        // A szerepkör szerinti feladatszűrés alanya; SystemAdmin esetén nincs szűrés
        private Guid? TaskViewerId => User.IsSystemAdmin() ? null : User.GetUserId();

        // 1. MUNKATERÜLET PROJEKTJEINEK LISTÁZÁSA ([Authorize])
        [HttpGet("{workspaceId:guid}/projects")]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status401Unauthorized)]
        [ProducesResponseType(StatusCodes.Status404NotFound)]
        [ProducesResponseType(StatusCodes.Status500InternalServerError)]
        public async Task<IActionResult> GetWorkspaceProjects(
            Guid workspaceId,
            [FromQuery] int page = 1,
            [FromQuery] int limit = 20,
            [FromQuery] sbyte? status = null)
        {
            if (!User.IsSystemAdmin())
                await _workspaceService.EnsureWorkspaceAccessAsync(workspaceId, User.GetUserId());

            var projects = await _projectService.GetWorkspaceByIdAsync(workspaceId);
            return Ok(projects);
            
        }

        // 2. EGYEDI PROJEKT ADATAINAK LEKÉRDEZÉSE ([Authorize])
        [HttpGet("{projectId:guid}")]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status401Unauthorized)]
        [ProducesResponseType(StatusCodes.Status404NotFound)]
        [ProducesResponseType(StatusCodes.Status500InternalServerError)]
        public async Task<IActionResult> GetProjectData(Guid projectId)
        {
            await EnsureCanReadProjectAsync(projectId);

            var project = await _projectService.GetProjectByIdAsync(projectId);

            if (project == null)
            {
                return NotFound(new { error = new { message = "A megadott projekt nem található.", code = "NEM_TALALHATO" } });
            }

            return Ok(project);
            
        }

        // 3. PROJEKT FELADATAINAK LISTÁZÁSA ([Authorize])
        [HttpGet("{projectId:guid}/tasks")]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status401Unauthorized)]
        [ProducesResponseType(StatusCodes.Status500InternalServerError)]
        public async Task<IActionResult> GetProjectTaskList(
            Guid projectId,
            [FromQuery] sbyte? status = null,
            [FromQuery] byte? priority = null)
        {
            await EnsureCanReadProjectAsync(projectId);

            var tasks = await _projectService.GetProjectTasksAsync(projectId, TaskViewerId, status, priority);
            return Ok(tasks);
            
        }

        // 4. EGYEDI FELADAT LEKÉRDEZÉSE ([Authorize])
        [HttpGet("tasks/{taskId:guid}")]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status401Unauthorized)]
        [ProducesResponseType(StatusCodes.Status404NotFound)]
        [ProducesResponseType(StatusCodes.Status500InternalServerError)]
        public async Task<IActionResult> GetProjectTask(Guid taskId)
        {
            var task = await _projectService.GetProjectTaskAsync(taskId);
            if (task == null)
            {
                return NotFound(new { error = new { message = "A megadott feladat nem található.", code = "NEM_TALALHATO" } });
            }

            await EnsureCanReadProjectAsync(task.projectId);
            await _projectService.EnsureTaskVisibleAsync(taskId, TaskViewerId);

            return Ok(task);
            
        }

        // 5. ÚJ FELADAT LÉTREHOZÁSA
        [HttpPost("{projectId:guid}/task")]
        [Authorize(Policy = "task.create")]
        [ProducesResponseType(StatusCodes.Status201Created)]
        [ProducesResponseType(StatusCodes.Status400BadRequest)]
        [ProducesResponseType(StatusCodes.Status401Unauthorized)]
        [ProducesResponseType(StatusCodes.Status403Forbidden)]
        [ProducesResponseType(StatusCodes.Status500InternalServerError)]
        public async Task<IActionResult> CreateTask(Guid projectId, [FromBody] CreateTaskRequestDto dto)
        {
            if (string.IsNullOrWhiteSpace(dto.Title))
            {
                return BadRequest(new { error = new { message = "A feladat címe nem lehet üres.", code = "ERVENYTELEN_KERES" } });
            }

            var callerId = User.GetUserId();
            var task = await _projectService.CreateTaskAsync(projectId, dto.Title, dto.Description, dto.Priority, dto.DueDate, dto.AssigneeId, callerId, dto.AssigneeRoleId);
            await _activity.RecordAsync(projectId, task.Id, callerId, ActivityActions.TaskCreated, new { title = task.Title });
            await NotifyAssigneeAsync(task.AssigneeUserId, null, task.Id, task.Title);
            return CreatedAtAction(nameof(GetProjectTask), new { taskId = task.Id }, task);
            
        }

        // 6. FELADAT STÁTUSZÁNAK MÓDOSÍTÁSA
        [HttpPut("task/{taskId:guid}/status")]
        [Authorize(Policy = "task.edit")]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status401Unauthorized)]
        [ProducesResponseType(StatusCodes.Status403Forbidden)]
        [ProducesResponseType(StatusCodes.Status404NotFound)]
        [ProducesResponseType(StatusCodes.Status500InternalServerError)]
        public async Task<IActionResult> UpdateTaskStatus(Guid taskId, [FromBody] ProjectDtos dto)
        {
            await _projectService.EnsureTaskVisibleAsync(taskId, TaskViewerId);

            var before = await _projectService.GetProjectTaskAsync(taskId);
            var success = await _projectService.UpdateTaskStatusAsync(taskId, dto.NewStatus);
            if (!success)
            {
                return NotFound(new { error = new { message = "A megadott feladat nem található.", code = "NEM_TALALHATO" } });
            }

            if (before != null && before.status != (sbyte)dto.NewStatus)
                await _activity.RecordAsync(before.projectId, taskId, User.GetUserId(), ActivityActions.StatusChanged,
                    new { old_status = before.status, new_status = dto.NewStatus });

            return Ok(new { message = "A feladat státusza sikeresen frissítve." });
            
        }

        // 7. PROJEKT ADATAINAK MÓDOSÍTÁSA
        [HttpPut("{projectId:guid}")]
        [Authorize(Policy = "project.edit")]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status400BadRequest)]
        [ProducesResponseType(StatusCodes.Status401Unauthorized)]
        [ProducesResponseType(StatusCodes.Status403Forbidden)]
        [ProducesResponseType(StatusCodes.Status404NotFound)]
        [ProducesResponseType(StatusCodes.Status500InternalServerError)]
        public async Task<IActionResult> UpdateProject(Guid projectId, [FromBody] UpdateProjectDto dto)
        {
            if (string.IsNullOrWhiteSpace(dto.Name))
            {
                return BadRequest(new { error = new { message = "A projekt neve nem lehet üres.", code = "ERVENYTELEN_KERES" } });
            }

            var updatedProject = await _projectService.UpdateProjectAsync(projectId, dto);
            if (updatedProject == null)
            {
                return NotFound(new { error = new { message = "A megadott projekt nem található.", code = "NEM_TALALHATO" } });
            }

            return Ok(updatedProject);
            
        }

        // 8. FELADAT MÓDOSÍTÁSA
        [HttpPut("tasks/{taskId:guid}")]
        [Authorize(Policy = "task.edit")]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status400BadRequest)]
        [ProducesResponseType(StatusCodes.Status401Unauthorized)]
        [ProducesResponseType(StatusCodes.Status403Forbidden)]
        [ProducesResponseType(StatusCodes.Status404NotFound)]
        [ProducesResponseType(StatusCodes.Status500InternalServerError)]
        public async Task<IActionResult> UpdateTask(Guid taskId, [FromBody] UpdateTaskDto dto)
        {
            if (string.IsNullOrWhiteSpace(dto.Title))
            {
                return BadRequest(new { error = new { message = "A feladat címe nem lehet üres.", code = "ERVENYTELEN_KERES" } });
            }

            await _projectService.EnsureTaskVisibleAsync(taskId, TaskViewerId);

            var before = await _projectService.GetProjectTaskAsync(taskId);
            var updatedTask = await _projectService.UpdateTaskAsync(taskId, dto);
            if (updatedTask == null)
            {
                return NotFound(new { error = new { message = "A megadott feladat nem található.", code = "NEM_TALALHATO" } });
            }

            await _activity.RecordAsync(updatedTask.projectId, taskId, User.GetUserId(),
                before != null && before.status != updatedTask.status ? ActivityActions.StatusChanged : ActivityActions.TaskUpdated,
                before != null && before.status != updatedTask.status
                    ? (object)new { old_status = before.status, new_status = updatedTask.status }
                    : new { title = updatedTask.title });
            await NotifyAssigneeAsync(updatedTask.assigneeUserId, before?.assigneeUserId, taskId, updatedTask.title);

            return Ok(updatedTask);
            
        }

        // 9. PROJEKT TÖRLÉSE
        [HttpDelete("{projectId:guid}")]
        [Authorize(Policy = "project.delete")]
        [ProducesResponseType(StatusCodes.Status204NoContent)]
        [ProducesResponseType(StatusCodes.Status401Unauthorized)]
        [ProducesResponseType(StatusCodes.Status403Forbidden)]
        [ProducesResponseType(StatusCodes.Status404NotFound)]
        [ProducesResponseType(StatusCodes.Status500InternalServerError)]
        public async Task<IActionResult> DeleteProject(Guid projectId)
        {
            var success = await _projectService.DeleteProjectAsync(projectId);
            if (!success)
            {
                return NotFound(new { error = new { message = "A megadott projekt nem található.", code = "NEM_TALALHATO" } });
            }

            return NoContent();
            
        }

        // 10. FELADAT TÖRLÉSE
        [HttpDelete("tasks/{taskId:guid}")]
        [Authorize(Policy = "task.delete")]
        [ProducesResponseType(StatusCodes.Status204NoContent)]
        [ProducesResponseType(StatusCodes.Status401Unauthorized)]
        [ProducesResponseType(StatusCodes.Status403Forbidden)]
        [ProducesResponseType(StatusCodes.Status404NotFound)]
        [ProducesResponseType(StatusCodes.Status500InternalServerError)]
        public async Task<IActionResult> DeleteTask(Guid taskId)
        {
            await _projectService.EnsureTaskVisibleAsync(taskId, TaskViewerId);

            var before = await _projectService.GetProjectTaskAsync(taskId);
            var success = await _projectService.DeleteTaskAsync(taskId);
            if (!success)
            {
                return NotFound(new { error = new { message = "A megadott feladat nem található.", code = "NEM_TALALHATO" } });
            }

            if (before != null)
                // A feladat sora már nem létezik, ezért az azonosító csak a részletekben szerepel.
                await _activity.RecordAsync(before.projectId, null, User.GetUserId(), ActivityActions.TaskDeleted, new { task_id = taskId, title = before.title });

            return NoContent();

        }

        /// <summary>Az új felelős értesítést kap, ha nem saját magát jelölte ki.</summary>
        private async Task NotifyAssigneeAsync(Guid? assigneeId, Guid? previousAssigneeId, Guid taskId, string title)
        {
            if (assigneeId == null || assigneeId == previousAssigneeId || assigneeId == User.GetUserId()) return;
            await _notifications.NotifyAsync([assigneeId.Value], "task_assigned", taskId, $"Új feladatot kaptál: {title}");
        }

        // 11. FELADATHOZ VÁLASZTHATÓ SZEREPKÖRÖK
        [HttpGet("{projectId:guid}/roles")]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status401Unauthorized)]
        [ProducesResponseType(StatusCodes.Status403Forbidden)]
        [ProducesResponseType(StatusCodes.Status404NotFound)]
        public async Task<IActionResult> GetProjectRoles(Guid projectId)
        {
            // Feladatot létrehozni vagy szerkeszteni jogosultak kérhetik le; a két jogosultság közül egy elég
            var resource = new ProjectScopedResource(projectId);
            if (!(await _authorizationService.AuthorizeAsync(User, resource, "task.create")).Succeeded
                && !(await _authorizationService.AuthorizeAsync(User, resource, "task.edit")).Succeeded)
            {
                throw new UnauthorizedAccessException("Nincs jogosultságod a művelet végrehajtásához.");
            }

            return Ok(await _projectService.GetProjectRolesAsync(projectId));
        }
    }
}