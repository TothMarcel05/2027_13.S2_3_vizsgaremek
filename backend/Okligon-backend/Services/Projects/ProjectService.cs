using Microsoft.EntityFrameworkCore;
using Okligon_backend.Services.Storage;
using Microsoft.Extensions.Logging;
using Okligon_backend.Data;
using Okligon_backend.DTOs.Project;
using Okligon_backend.DTOs.Workspace;
using Okligon_backend.Models;
using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;

namespace Okligon_backend.Services.Projects
{
    public class ProjectService : IProjectService
    {
        private readonly AppDbContext _context;
        private readonly ILogger<ProjectService> _logger;
        private const int MaxNameLength = 255;

        // Csak nem törölt projekt nem törölt feladata látható és módosítható
        private IQueryable<ProjectTask> ActiveTasks =>
            _context.ProjectTasks.Where(t => t.DeletedAt == null && t.Project.DeletedAt == null);

        // Ezzel a jogosultsággal a más szerepkörre meghirdetett feladatok is láthatók
        private const string SeeAllTasksPermission = "task.assign";

        // Szerepkörre meghirdetett feladatot a szerepkör projekttagjai, a létrehozó, a felelős, a munkaterület
        // tulajdonosa és a task.assign jogosultságúak látják. A projekthez való hozzáférést ez nem helyettesíti.
        private IQueryable<ProjectTask> VisibleTo(IQueryable<ProjectTask> query, Guid? viewerId)
        {
            if (viewerId == null)
                return query;

            var userId = viewerId.Value;
            return query.Where(t => t.AssigneeRoleId == null
                || t.CreatedBy == userId
                || t.AssigneeUserId == userId
                || t.Project.Workspace.OwnerId == userId
                || t.Project.Workspace.WorkspaceMembers.Any(m => m.UserId == userId
                    && m.Role.Permissions.Any(p => p.Code == SeeAllTasksPermission))
                || t.Project.ProjectMembers.Any(m => m.UserId == userId
                    && (m.RoleId == t.AssigneeRoleId
                        || m.Role.Permissions.Any(p => p.Code == SeeAllTasksPermission))));
        }

        public ProjectService(AppDbContext context, ILogger<ProjectService> logger)
        {
            _context = context;
            _logger = logger;
        }

        public async Task<List<ProjectResponseDto>> GetWorkspaceByIdAsync(Guid workspaceId)
        {
            var workspaceExists = await _context.Workspaces.AnyAsync(w => w.Id == workspaceId && w.DeletedAt == null);
            if (!workspaceExists)
            {
                _logger.LogWarning("Projektek lekérdezése sikertelen: nem létező munkaterület. WorkspaceId: {WorkspaceId}", workspaceId);
                throw new KeyNotFoundException("Nem létezik a munkaterület!");
            }

            return await _context.Projects
                .AsNoTracking()
                .Where(p => p.WorkspaceId == workspaceId && p.DeletedAt == null)
                .Select(p => new ProjectResponseDto(p.Id, p.Name, p.WorkspaceId, p.Code, p.Color))
                .ToListAsync();
        }

        // Nem létező projektnél nem dob hibát, a végpont a saját válaszát adja
        public async Task EnsureProjectAccessAsync(Guid projectId, Guid userId)
        {
            var project = await _context.Projects
                .AsNoTracking()
                .Where(p => p.Id == projectId)
                .Select(p => new
                {
                    HasAccess = p.Workspace.OwnerId == userId
                        || p.Workspace.WorkspaceMembers.Any(m => m.UserId == userId)
                        || _context.ProjectMembers.Any(m => m.ProjectId == p.Id && m.UserId == userId)
                })
                .FirstOrDefaultAsync();

            if (project != null && !project.HasAccess)
            {
                _logger.LogWarning("Jogosulatlan projekt-lekérdezés! UserId: {UserId}, ProjectId: {ProjectId}", userId, projectId);
                throw new UnauthorizedAccessException("Nincs hozzáférésed ehhez a projekthez!");
            }
        }

        public async Task<ProjectDataDto?> GetProjectByIdAsync(Guid projectId)
        {
            var project = await _context.Projects
                .AsNoTracking()
                .Where(p => p.Id == projectId && p.DeletedAt == null)
                .Select(p => new ProjectDataDto(
                    p.Name,
                    p.Description,
                    p.Status,
                    p.Deadline,
                    p.OwnerId,
                    p.CreatedAt,
                    p.UpdatedAt,
                    p.Code,
                    p.Color
                ))
                .FirstOrDefaultAsync();

            if (project == null)
            {
                _logger.LogDebug("Projekt lekérdezése: nem található rekord. ProjectId: {ProjectId}", projectId);
            }

            return project;
        }

        public async Task<List<ProjectTaskListDto>> GetProjectTasksAsync(Guid projectId, Guid? viewerId, sbyte? status = null, byte? priority = null)
        {
            if (!await _context.Projects.AnyAsync(p => p.Id == projectId && p.DeletedAt == null))
            {
                throw new KeyNotFoundException("A megadott projekt nem található.");
            }

            var query = VisibleTo(ActiveTasks, viewerId)
                .AsNoTracking()
                .Where(t => t.ProjectId == projectId);

            if (status.HasValue)
            {
                query = query.Where(t => t.Status == status.Value);
            }

            if (priority.HasValue)
            {
                query = query.Where(t => t.Priority == (sbyte)priority.Value);
            }

            return await query
                .OrderBy(t => t.CreatedAt).ThenBy(t => t.Id)
                .Select(t => new ProjectTaskListDto(
                    t.Id,
                    t.ProjectId,
                    t.Title,
                    t.Description,
                    t.Priority,
                    t.Status,
                    t.DueDate,
                    t.AssigneeUserId,
                    t.CreatedAt,
                    t.AssigneeRoleId,
                    t.Version
                ))
                .ToListAsync();
        }

        public async Task<ProjectTaskResponseDto?> GetProjectTaskAsync(Guid taskId)
        {
            var task = await ActiveTasks
                .AsNoTracking()
                .Where(p => p.Id == taskId)
                .Select(t => new ProjectTaskResponseDto(
                    t.Id,
                    t.ProjectId,
                    t.Title,
                    t.Description,
                    t.Priority,
                    t.Status,
                    t.DueDate,
                    t.AssigneeUserId,
                    t.CreatedAt,
                    t.AssigneeRoleId,
                    t.Version
                ))
                .FirstOrDefaultAsync();

            if (task == null)
            {
                _logger.LogDebug("Feladat lekérdezése: nem található rekord. TaskId: {TaskId}", taskId);
            }

            return task;
        }

        // A nem látható feladat ugyanúgy 404, mint a nem létező. Nem létező feladatnál nem dob hibát,
        // a végpont a saját válaszát adja.
        public async Task EnsureTaskVisibleAsync(Guid taskId, Guid? viewerId)
        {
            if (viewerId == null)
                return;

            var task = ActiveTasks.Where(t => t.Id == taskId);
            if (await VisibleTo(task, viewerId).AnyAsync() || !await task.AnyAsync())
                return;

            _logger.LogWarning("Más szerepkörre meghirdetett feladat elérése elutasítva. TaskId: {TaskId}, UserId: {UserId}", taskId, viewerId);
            throw new KeyNotFoundException("A megadott feladat nem található.");
        }

        public async Task<List<ProjectRoleDto>> GetProjectRolesAsync(Guid projectId)
        {
            var projectWorkspaceId = await _context.Projects
                .Where(p => p.Id == projectId && p.DeletedAt == null)
                .Select(p => (Guid?)p.WorkspaceId)
                .FirstOrDefaultAsync();
            if (projectWorkspaceId == null)
            {
                throw new KeyNotFoundException("A megadott projekt nem található.");
            }

            return await _context.AppRoles
                .AsNoTracking()
                .Where(r => r.WorkspaceId == null || r.WorkspaceId == projectWorkspaceId)
                .OrderBy(r => r.Name)
                .Select(r => new ProjectRoleDto(r.Id, r.Name, r.ProjectMembers.Count(m => m.ProjectId == projectId)))
                .ToListAsync();
        }

        public async Task<ProjectTask> CreateTaskAsync(Guid projectId, string title, string? description, byte priority, DateTime? dueDate, Guid? assigneeId, Guid createdBy, Guid? assigneeRoleId = null)
        {
            if (!await _context.Projects.AnyAsync(p => p.Id == projectId && p.DeletedAt == null))
            {
                throw new KeyNotFoundException("A megadott projekt nem található.");
            }

            EnsureValidTitle(title);
            EnsureValidPriority(priority);
            if (assigneeRoleId.HasValue)
            {
                await EnsureRoleExistsAsync(assigneeRoleId.Value);
            }
            if (assigneeId.HasValue)
            {
                await EnsureAssignableAsync(projectId, assigneeId.Value);
                if (assigneeRoleId.HasValue)
                {
                    await EnsureHasProjectRoleAsync(projectId, assigneeId.Value, assigneeRoleId.Value);
                }
            }

            var task = new ProjectTask
            {
                ProjectId = projectId,
                Title = title,
                Description = description,
                Priority = (sbyte)priority,
                Status = 1,
                DueDate = dueDate.HasValue ? DateOnly.FromDateTime(dueDate.Value) : (DateOnly?)null,
                AssigneeUserId = assigneeId,
                AssigneeRoleId = assigneeRoleId,
                CreatedBy = createdBy,
                CreatedAt = DateTime.UtcNow
            };

            _context.ProjectTasks.Add(task);
            await _context.SaveChangesAsync();

            _logger.LogInformation(
                "Új projektfeladat létrehozva. TaskId: {TaskId}, ProjectId: {ProjectId}, Priority: {Priority}, AssigneeUserId: {AssigneeUserId}",
                task.Id, projectId, task.Priority, assigneeId);

            return task;
        }

        public async Task<bool> UpdateTaskStatusAsync(Guid taskId, byte newStatus)
        {
            var task = await ActiveTasks.FirstOrDefaultAsync(t => t.Id == taskId);
            if (task == null)
            {
                _logger.LogWarning("Feladat státuszának frissítése sikertelen: a feladat nem található. TaskId: {TaskId}", taskId);
                return false;
            }

            EnsureValidTaskStatus(newStatus);

            var oldStatus = task.Status;
            task.Status = (sbyte)newStatus;
            task.Version++;
            task.UpdatedAt = DateTime.UtcNow;

            await _context.SaveChangesAsync();

            _logger.LogInformation(
                "Feladat státusza módosítva. TaskId: {TaskId}, ProjectId: {ProjectId}, RégiStátusz: {OldStatus}, ÚjStátusz: {NewStatus}",
                task.Id, task.ProjectId, oldStatus, task.Status);

            return true;
        }

        public async Task<ProjectDataDto?> UpdateProjectAsync(Guid projectId, UpdateProjectDto dto)
        {
            var project = await _context.Projects.FirstOrDefaultAsync(p => p.Id == projectId && p.DeletedAt == null);
            if (project == null)
            {
                _logger.LogWarning("Projekt módosítása sikertelen: a projekt nem található. ProjectId: {ProjectId}", projectId);
                return null;
            }

            if (dto.Name.Length > MaxNameLength)
            {
                throw new ArgumentException($"A projekt neve legfeljebb {MaxNameLength} karakter lehet.");
            }
            if (dto.Status is < 1 or > 5)
            {
                throw new ArgumentException("A projekt státusza 1 és 5 közötti érték lehet.");
            }

            // Előbb ellenőrzünk mindent, hogy hibás kérés ne módosítson semmit
            var code = dto.Code == null ? project.Code : ProjectVisual.NormalizeCode(dto.Code);
            var color = dto.Color == null ? project.Color : ProjectVisual.NormalizeColor(dto.Color);

            var oldStatus = project.Status;
            project.Name = dto.Name;
            project.Code = code;
            project.Color = color;
            project.Description = dto.Description;
            project.Status = dto.Status;
            project.Deadline = dto.Deadline;
            project.UpdatedAt = DateTime.UtcNow;

            await _context.SaveChangesAsync();
            await ProjectFolders.SyncNameAsync(_context, project);

            _logger.LogInformation(
                "Projekt adatai frissítve. ProjectId: {ProjectId}, WorkspaceId: {WorkspaceId}, RégiStátusz: {OldStatus}, ÚjStátusz: {NewStatus}, Deadline: {Deadline}",
                project.Id, project.WorkspaceId, oldStatus, project.Status, project.Deadline);

            return new ProjectDataDto(
                project.Name,
                project.Description,
                project.Status,
                project.Deadline,
                project.OwnerId,
                project.CreatedAt,
                project.UpdatedAt,
                project.Code,
                project.Color
            );
        }

        public async Task<bool> DeleteProjectAsync(Guid projectId)
        {
            var project = await _context.Projects.FirstOrDefaultAsync(p => p.Id == projectId && p.DeletedAt == null);
            if (project == null)
            {
                _logger.LogWarning("Projekt törlése sikertelen: a projekt nem található. ProjectId: {ProjectId}", projectId);
                return false;
            }

            project.DeletedAt = DateTime.UtcNow;
            project.UpdatedAt = DateTime.UtcNow;
            await _context.SaveChangesAsync();

            _logger.LogWarning("Projekt lomtárba helyezve (soft delete). ProjectId: {ProjectId}, WorkspaceId: {WorkspaceId}", projectId, project.WorkspaceId);

            return true;
        }

        public async Task<ProjectTaskResponseDto?> UpdateTaskAsync(Guid taskId, UpdateTaskDto dto)
        {
            var task = await ActiveTasks.FirstOrDefaultAsync(t => t.Id == taskId);
            if (task == null)
            {
                _logger.LogWarning("Feladat módosítása sikertelen: a feladat nem található. TaskId: {TaskId}", taskId);
                return null;
            }

            // A betöltés utáni módosítást a Version konkurrencia-token fogja meg mentéskor
            if (dto.ExpectedVersion.HasValue && dto.ExpectedVersion != task.Version)
            {
                _logger.LogWarning("Feladat módosítása elutasítva: elavult verzió. TaskId: {TaskId}, Küldött: {Expected}, Aktuális: {Actual}",
                    task.Id, dto.ExpectedVersion, task.Version);
                throw new InvalidOperationException("A feladatot közben módosították. Töltsd újra, és próbáld meg ismét.");
            }

            EnsureValidTitle(dto.Title);
            EnsureValidTaskStatus(dto.Status);
            EnsureValidPriority(dto.Priority);
            // Csak az új felelőst ellenőrizzük: egy közben kilépett tag nem akadályozhatja a feladat többi módosítását
            if (dto.AssigneeUserId.HasValue && dto.AssigneeUserId != task.AssigneeUserId)
            {
                await EnsureAssignableAsync(task.ProjectId, dto.AssigneeUserId.Value);
            }
            var roleChanged = dto.AssigneeRoleId != task.AssigneeRoleId;
            if (roleChanged && dto.AssigneeRoleId.HasValue)
            {
                await EnsureRoleExistsAsync(dto.AssigneeRoleId.Value);
            }
            if ((roleChanged || dto.AssigneeUserId != task.AssigneeUserId)
                && dto.AssigneeRoleId.HasValue && dto.AssigneeUserId.HasValue)
            {
                await EnsureHasProjectRoleAsync(task.ProjectId, dto.AssigneeUserId.Value, dto.AssigneeRoleId.Value);
            }

            task.Title = dto.Title;
            task.Description = dto.Description;
            task.Priority = dto.Priority;
            task.Status = dto.Status;
            task.DueDate = dto.DueDate;
            task.AssigneeUserId = dto.AssigneeUserId;
            task.AssigneeRoleId = dto.AssigneeRoleId;
            task.Version++;
            task.UpdatedAt = DateTime.UtcNow;

            await _context.SaveChangesAsync();

            _logger.LogInformation(
                "Projektfeladat módosítva. TaskId: {TaskId}, ProjectId: {ProjectId}, Státusz: {Status}, Prioritás: {Priority}, AssigneeUserId: {AssigneeUserId}",
                task.Id, task.ProjectId, task.Status, task.Priority, task.AssigneeUserId);

            return new ProjectTaskResponseDto(
                task.Id,
                task.ProjectId,
                task.Title,
                task.Description,
                task.Priority,
                task.Status,
                task.DueDate,
                task.AssigneeUserId,
                task.CreatedAt,
                task.AssigneeRoleId,
                task.Version
            );
        }

        public async Task<bool> DeleteTaskAsync(Guid taskId)
        {
            var task = await ActiveTasks.FirstOrDefaultAsync(t => t.Id == taskId);
            if (task == null)
            {
                _logger.LogWarning("Feladat törlése sikertelen: a feladat nem található. TaskId: {TaskId}", taskId);
                return false;
            }

            var projectId = task.ProjectId;
            _context.ProjectTasks.Remove(task);
            await _context.SaveChangesAsync();

            _logger.LogInformation("Projektfeladat törölve. TaskId: {TaskId}, ProjectId: {ProjectId}", taskId, projectId);

            return true;
        }

        private static void EnsureValidTitle(string title)
        {
            if (title.Length > MaxNameLength)
                throw new ArgumentException($"A feladat címe legfeljebb {MaxNameLength} karakter lehet.");
        }

        private static void EnsureValidTaskStatus(int status)
        {
            if (status is < 1 or > 3)
                throw new ArgumentException("A feladat státusza 1 és 3 közötti érték lehet.");
        }

        private static void EnsureValidPriority(int priority)
        {
            if (priority is < 1 or > 4)
                throw new ArgumentException("A feladat prioritása 1 és 4 közötti érték lehet.");
        }

        private async Task EnsureRoleExistsAsync(Guid roleId)
        {
            if (!await _context.AppRoles.AnyAsync(r => r.Id == roleId))
                throw new ArgumentException("A megadott szerepkör nem létezik.");
        }

        // Szerepkörre meghirdetett feladat felelőse csak a szerepkört a projektben viselő tag lehet
        private async Task EnsureHasProjectRoleAsync(Guid projectId, Guid userId, Guid roleId)
        {
            if (!await _context.ProjectMembers.AnyAsync(m => m.ProjectId == projectId && m.UserId == userId && m.RoleId == roleId))
                throw new ArgumentException("A feladat felelősének a projektben rendelkeznie kell a feladat szerepkörével.");
        }

        // Felelős csak aktív felhasználó lehet, aki a munkaterület tulajdonosa vagy tagja, illetve a projekt tagja
        private async Task EnsureAssignableAsync(Guid projectId, Guid userId)
        {
            var isAssignable = await _context.AppUsers.AnyAsync(u =>
                u.Id == userId && u.DeletedAt == null && u.IsActive == true
                && (_context.Projects.Any(p => p.Id == projectId
                        && (p.Workspace.OwnerId == userId || p.Workspace.WorkspaceMembers.Any(m => m.UserId == userId)))
                    || _context.ProjectMembers.Any(m => m.ProjectId == projectId && m.UserId == userId)));

            if (!isAssignable)
                throw new ArgumentException("A feladat felelőse csak a munkaterület vagy a projekt aktív tagja lehet.");
        }
    }
}