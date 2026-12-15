using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Okligon_backend.Authorization;
using Okligon_backend.Data;
using Okligon_backend.DTOs.Notification;
using Okligon_backend.DTOs.Project;
using Okligon_backend.Models;
using Okligon_backend.Services.Notification;

namespace Okligon_backend.Services.Projects
{
    /// <summary>A tevékenységnapló műveletkódjai (project_activity_log.action).</summary>
    public static class ActivityActions
    {
        public const string TaskCreated = "task_created";
        public const string TaskUpdated = "task_updated";
        public const string StatusChanged = "status_changed";
        public const string TaskDeleted = "task_deleted";
        public const string TaskReserved = "task_reserved";
        public const string TaskUnreserved = "task_unreserved";
        public const string CommentAdded = "comment_added";
        public const string MemberAdded = "member_added";
        public const string MemberRolesChanged = "member_roles_changed";
        public const string MemberRemoved = "member_removed";
        public const string MemberLeft = "member_left";
    }

    public interface IProjectCollaborationService
    {
        Task<List<ProjectMemberDto>> GetMembersAsync(Guid projectId);
        Task<ProjectMemberDto> SetMemberRolesAsync(Guid projectId, Guid userId, List<Guid> roleIds, Guid callerId, bool isSystemAdmin);
        Task RemoveMemberAsync(Guid projectId, Guid userId, Guid callerId, bool isSystemAdmin);

        Task<Guid> GetTaskProjectIdAsync(Guid taskId);
        Task<List<TaskCommentDto>> GetCommentsAsync(Guid taskId);
        Task<TaskCommentDto> AddCommentAsync(Guid taskId, Guid authorId, string content);
        Task<(Guid TaskId, Guid AuthorId)> GetCommentOwnerAsync(Guid commentId);
        Task DeleteCommentAsync(Guid commentId);

        Task<PagedResultDto<ActivityEntryDto>> GetActivityAsync(Guid projectId, int page, int limit);
        Task RecordAsync(Guid projectId, Guid? taskId, Guid? userId, string action, object? details = null);
    }

    /// <summary>
    /// Projekttagság-kezelés, feladatkommentek és a projekt tevékenységnaplója.
    /// A jogosultság-ellenőrzés (projekt olvasása / project.edit / task.edit) a kontrollerben történik;
    /// a szerepkör-kiosztás szabályait (RoleGrantRules) itt érvényesítjük.
    /// </summary>
    public class ProjectCollaborationService : IProjectCollaborationService
    {
        private readonly AppDbContext _context;
        private readonly INotificationPublisher _notifications;
        private readonly ILogger<ProjectCollaborationService> _logger;

        public ProjectCollaborationService(AppDbContext context, INotificationPublisher notifications, ILogger<ProjectCollaborationService> logger)
        {
            _context = context;
            _notifications = notifications;
            _logger = logger;
        }

        // ---------- Projekttagok ----------

        private async Task<Project> ActiveProjectAsync(Guid projectId) =>
            await _context.Projects.FirstOrDefaultAsync(p => p.Id == projectId && p.DeletedAt == null)
            ?? throw new KeyNotFoundException("A megadott projekt nem található.");

        public async Task<List<ProjectMemberDto>> GetMembersAsync(Guid projectId)
        {
            await ActiveProjectAsync(projectId);

            var rows = await _context.ProjectMembers
                .AsNoTracking()
                .Where(m => m.ProjectId == projectId && m.User.DeletedAt == null)
                .Select(m => new { m.UserId, m.User.Name, m.User.Email, m.User.AvatarUrl, m.RoleId, RoleName = m.Role.Name, m.AssignedAt })
                .ToListAsync();

            return rows
                .GroupBy(r => r.UserId)
                .Select(g => new ProjectMemberDto(
                    g.Key, g.First().Name, g.First().Email, g.First().AvatarUrl,
                    g.OrderBy(r => r.RoleName).Select(r => new ProjectMemberRoleDto(r.RoleId, r.RoleName)).ToList(),
                    g.Min(r => r.AssignedAt)))
                .OrderBy(m => m.Name)
                .ThenBy(m => m.UserId)
                .ToList();
        }

        public async Task<ProjectMemberDto> SetMemberRolesAsync(Guid projectId, Guid userId, List<Guid> roleIds, Guid callerId, bool isSystemAdmin)
        {
            var project = await ActiveProjectAsync(projectId);
            var wanted = (roleIds ?? new List<Guid>()).Where(id => id != Guid.Empty).Distinct().ToArray();
            if (wanted.Length == 0)
                throw new ArgumentException("Legalább egy szerepkört meg kell adni. A tag eltávolításához használd a törlést.");

            var isWorkspaceMember = await _context.WorkspaceMembers.AnyAsync(m => m.WorkspaceId == project.WorkspaceId && m.UserId == userId
                && m.User.DeletedAt == null && m.User.IsActive == true);
            if (!isWorkspaceMember)
                throw new ArgumentException("Csak a munkaterület aktív tagja adható a projekthez.");

            var existing = await _context.ProjectMembers.Where(m => m.ProjectId == projectId && m.UserId == userId).ToListAsync();

            foreach (var roleId in wanted)
                await _context.EnsureRoleAssignableInWorkspaceAsync(project.WorkspaceId, roleId);

            if (!isSystemAdmin)
            {
                // A hívó sem új, sem elvett szerepkört nem kezelhet, amelynél kevesebb jogosultsága van.
                var touched = wanted.Concat(existing.Select(m => m.RoleId)).Distinct().ToArray();
                await _context.EnsureCallerCoversRolesAsync(callerId, project.WorkspaceId, projectId, touched);
            }

            var assignedAt = existing.Min(m => m.AssignedAt) ?? DateTime.UtcNow;
            var oldRoles = existing.Select(m => m.RoleId).ToList();
            _context.ProjectMembers.RemoveRange(existing.Where(m => !wanted.Contains(m.RoleId)));
            foreach (var roleId in wanted.Where(id => !oldRoles.Contains(id)))
            {
                _context.ProjectMembers.Add(new ProjectMember
                {
                    ProjectId = projectId,
                    WorkspaceId = project.WorkspaceId,
                    UserId = userId,
                    RoleId = roleId,
                    IsWorkspaceMember = true,
                    AssignedAt = assignedAt
                });
            }

            AddActivity(projectId, null, callerId,
                existing.Count == 0 ? ActivityActions.MemberAdded : ActivityActions.MemberRolesChanged,
                new { user_id = userId, old_roles = oldRoles, new_roles = wanted });
            await _context.SaveChangesAsync();

            if (userId != callerId && !oldRoles.ToHashSet().SetEquals(wanted))
            {
                var names = await _context.AppRoles.Where(r => wanted.Contains(r.Id)).OrderBy(r => r.Name).Select(r => r.Name).ToListAsync();
                var text = existing.Count == 0
                    ? $"Hozzáadtak a(z) {project.Name} projekthez. Szerepköröd: {string.Join(", ", names)}"
                    : $"Módosult a szerepköröd a(z) {project.Name} projektben: {string.Join(", ", names)}";
                await _notifications.NotifyAsync([userId], NotificationTypes.RoleAssigned, projectId, text);
            }

            _logger.LogInformation("Projekttag szerepkörei beállítva. ProjectId: {ProjectId}, UserId: {UserId}, Szerepkörök: {Roles}, Hívó: {CallerId}",
                projectId, userId, string.Join(",", wanted), callerId);

            return (await GetMembersAsync(projectId)).First(m => m.UserId == userId);
        }

        public async Task RemoveMemberAsync(Guid projectId, Guid userId, Guid callerId, bool isSystemAdmin)
        {
            var project = await ActiveProjectAsync(projectId);
            var rows = await _context.ProjectMembers.Where(m => m.ProjectId == projectId && m.UserId == userId).ToListAsync();
            if (rows.Count == 0)
                throw new KeyNotFoundException("A felhasználó nem tagja a projektnek.");

            var leaving = userId == callerId;
            if (!leaving && !isSystemAdmin)
                await _context.EnsureCallerCoversRolesAsync(callerId, project.WorkspaceId, projectId, rows.Select(r => r.RoleId).Distinct().ToArray());

            _context.ProjectMembers.RemoveRange(rows);
            // A projekt csevegőszobáiból is kikerül.
            _context.ChatRoomMembers.RemoveRange(await _context.ChatRoomMembers
                .Where(m => m.UserId == userId && m.Room.ProjectId == projectId)
                .ToListAsync());

            AddActivity(projectId, null, callerId, leaving ? ActivityActions.MemberLeft : ActivityActions.MemberRemoved, new { user_id = userId });
            await _context.SaveChangesAsync();

            if (!leaving)
                await _notifications.NotifyAsync([userId], NotificationTypes.AccessRemoved, projectId,
                    $"Eltávolítottak a(z) {project.Name} projektből.");

            _logger.LogInformation("Projekttag eltávolítva. ProjectId: {ProjectId}, UserId: {UserId}, Kilépés: {Leaving}, Hívó: {CallerId}",
                projectId, userId, leaving, callerId);
        }

        // ---------- Feladatkommentek ----------

        public async Task<Guid> GetTaskProjectIdAsync(Guid taskId) =>
            await _context.ProjectTasks.AsNoTracking()
                .Where(t => t.Id == taskId && t.DeletedAt == null && t.Project.DeletedAt == null)
                .Select(t => (Guid?)t.ProjectId)
                .FirstOrDefaultAsync()
            ?? throw new KeyNotFoundException("A megadott feladat nem található.");

        private IQueryable<TaskCommentDto> CommentQuery(IQueryable<ProjectComment> comments) =>
            comments.Select(c => new TaskCommentDto(c.Id, c.TaskId, c.UserId, c.User.Name, c.User.AvatarUrl, c.Content, c.CreatedAt));

        public async Task<List<TaskCommentDto>> GetCommentsAsync(Guid taskId) =>
            await CommentQuery(_context.ProjectComments.AsNoTracking()
                    .Where(c => c.TaskId == taskId && c.DeletedAt == null)
                    .OrderBy(c => c.CreatedAt).ThenBy(c => c.Id))
                .ToListAsync();

        public async Task<TaskCommentDto> AddCommentAsync(Guid taskId, Guid authorId, string content)
        {
            var text = content?.Trim() ?? string.Empty;
            if (text.Length == 0) throw new ArgumentException("A komment szövege nem lehet üres.");
            if (text.Length > 4000) throw new ArgumentException("A komment legfeljebb 4000 karakter lehet.");

            var task = await _context.ProjectTasks
                .Where(t => t.Id == taskId && t.DeletedAt == null)
                .Select(t => new { t.Id, t.Title, t.ProjectId, t.AssigneeUserId, t.CreatedBy })
                .FirstOrDefaultAsync()
                ?? throw new KeyNotFoundException("A megadott feladat nem található.");

            var comment = new ProjectComment
            {
                Id = Guid.NewGuid(),
                TaskId = taskId,
                UserId = authorId,
                Content = text,
                CreatedAt = DateTime.UtcNow
            };
            _context.ProjectComments.Add(comment);
            AddActivity(task.ProjectId, taskId, authorId, ActivityActions.CommentAdded, new { comment_id = comment.Id });
            await _context.SaveChangesAsync();

            // A feladat felelőse és létrehozója értesítést kap (a szerző nem).
            var author = await _context.AppUsers.AsNoTracking().Where(u => u.Id == authorId).Select(u => u.Name).FirstAsync();
            var recipients = new[] { task.AssigneeUserId, task.CreatedBy }
                .Where(id => id != null && id != authorId).Select(id => id!.Value).Distinct().ToList();
            await _notifications.NotifyAsync(recipients, "comment", taskId,
                $"{author} hozzászólt a(z) {task.Title} feladathoz.");

            _logger.LogInformation("Feladatkomment létrehozva. CommentId: {CommentId}, TaskId: {TaskId}, UserId: {UserId}", comment.Id, taskId, authorId);
            return await CommentQuery(_context.ProjectComments.AsNoTracking().Where(c => c.Id == comment.Id)).FirstAsync();
        }

        public async Task<(Guid TaskId, Guid AuthorId)> GetCommentOwnerAsync(Guid commentId)
        {
            var row = await _context.ProjectComments.AsNoTracking()
                .Where(c => c.Id == commentId && c.DeletedAt == null && c.Task.DeletedAt == null)
                .Select(c => new { c.TaskId, c.UserId })
                .FirstOrDefaultAsync()
                ?? throw new KeyNotFoundException("A komment nem található.");
            return (row.TaskId, row.UserId);
        }

        public async Task DeleteCommentAsync(Guid commentId)
        {
            var comment = await _context.ProjectComments.FirstOrDefaultAsync(c => c.Id == commentId && c.DeletedAt == null)
                ?? throw new KeyNotFoundException("A komment nem található.");
            comment.DeletedAt = DateTime.UtcNow;
            await _context.SaveChangesAsync();
            _logger.LogInformation("Feladatkomment törölve (soft delete). CommentId: {CommentId}", commentId);
        }

        // ---------- Tevékenységnapló ----------

        public async Task<PagedResultDto<ActivityEntryDto>> GetActivityAsync(Guid projectId, int page, int limit)
        {
            await ActiveProjectAsync(projectId);
            var query = _context.ProjectActivityLogs.AsNoTracking().Where(a => a.ProjectId == projectId);

            var total = await query.CountAsync();
            var items = await query
                .OrderByDescending(a => a.CreatedAt).ThenByDescending(a => a.Id)
                .Skip((page - 1) * limit).Take(limit)
                .Select(a => new ActivityEntryDto(a.Id, a.ProjectId, a.TaskId, a.Task != null ? a.Task.Title : null,
                    a.UserId, a.User != null ? a.User.Name : null, a.Action, a.Details, a.CreatedAt))
                .ToListAsync();

            return new PagedResultDto<ActivityEntryDto> { Items = items, TotalCount = total, Page = page, PageSize = limit };
        }

        public async Task RecordAsync(Guid projectId, Guid? taskId, Guid? userId, string action, object? details = null)
        {
            AddActivity(projectId, taskId, userId, action, details);
            await _context.SaveChangesAsync();
        }

        private void AddActivity(Guid projectId, Guid? taskId, Guid? userId, string action, object? details) =>
            _context.ProjectActivityLogs.Add(new ProjectActivityLog
            {
                Id = Guid.NewGuid(),
                ProjectId = projectId,
                TaskId = taskId,
                UserId = userId,
                Action = action,
                Details = details == null ? null : JsonSerializer.Serialize(details),
                CreatedAt = DateTime.UtcNow
            });
    }
}
