using PROTOTYPE_backend.Models;
using PROTOTYPE_backend.DTOs.Project;

namespace PROTOTYPE_backend.Services.Projects
{
    public interface IProjectService
    {
        Task EnsureProjectAccessAsync(Guid projectId, Guid userId);
        Task<ProjectDataDto?> GetProjectByIdAsync(Guid projectId);
        Task<List<ProjectTaskListDto>> GetProjectTasksAsync(Guid projectId, Guid? viewerId, sbyte? status = null, byte? priority = null);
        // A viewerId null értéke (SystemAdmin) kikapcsolja a szerepkör szerinti szűrést
        Task EnsureTaskVisibleAsync(Guid taskId, Guid? viewerId);
        Task<List<ProjectRoleDto>> GetProjectRolesAsync(Guid projectId);
        Task<ProjectTaskResponseDto> GetProjectTaskAsync(Guid taskId);
        Task<List<ProjectResponseDto>> GetWorkspaceByIdAsync(Guid workspaceId);
        Task<ProjectTask> CreateTaskAsync(Guid projectId, string title, string? description, byte priority, DateTime? dueDate, Guid? assigneeId, Guid createdBy, Guid? assigneeRoleId = null);
        Task<bool> UpdateTaskStatusAsync(Guid taskId, byte newStatus);
        Task<ProjectDataDto?> UpdateProjectAsync(Guid projectId, UpdateProjectDto dto);
        Task<bool> DeleteProjectAsync(Guid projectId);
        Task<ProjectTaskResponseDto?> UpdateTaskAsync(Guid taskId, UpdateTaskDto dto);
        Task<bool> DeleteTaskAsync(Guid taskId);
    }
}
