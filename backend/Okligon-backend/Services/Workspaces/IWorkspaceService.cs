using System;
using System.Collections.Generic;
using System.Threading.Tasks;
using Okligon_backend.DTOs.Admin;
using Okligon_backend.DTOs.Workspace;

namespace Okligon_backend.Services.Workspaces
{
    public interface IWorkspaceService
    {
        Task<List<WorkspaceResponseDto>> GetUserWorkspacesAsync(Guid userId, int page = 1, int limit = 20);
        Task<WorkspaceDataResponseDto> CreateWorkspaceAsync(Guid userId, CreateWorkspaceDto dto);
        Task EnsureWorkspaceAccessAsync(Guid workspaceId, Guid userId);
        Task EnsureCanManageMemberAsync(Guid callerId, Guid workspaceId, Guid memberId, Guid? newRoleId = null);
        Task<WorkspaceDataResponseDto?> GetWorkspaceDataAsync(Guid workspaceId);
        Task<List<WorkspaceProjectResponseDto>> GetWorkspaceProjectsAsync(Guid workspaceId, int page = 1, int limit = 20, sbyte? status = null);
        Task<List<WorkspaceMemberResponseDto>> GetWorkspaceMembersAsync(Guid workspaceId, int page = 1, int limit = 50, Guid? role = null);
        Task<WorkspaceProjectResponseDto> CreateProjectAsync(Guid workspaceId, CreateProjectDto dto);
        Task<string> SwitchWorkspaceAsync(Guid userId, Guid workspaceId, Guid? sessionId = null);
        Task<bool> DeleteWorkspaceAsync(Guid workspaceId);
        Task<WorkspaceStorageUsageResponseDto?> GetWorkspaceStorageAsync(Guid workspaceId);
        Task<WorkspaceDataChangeResponseDto?> UpdateWorkspaceAsync(Guid workspaceId, WorkspaceDataChangeDto dto);
        Task<WorkspaceOwnerChangeResponseDto?> ChangeWorkspaceOwnerAsync(Guid workspaceId, WorkspaceOwnerChangeDto dto);
        Task<WorkspaceMemberRoleChangeResponseDto?> UpdateMemberRoleAsync(Guid workspaceId, Guid userId, WorkspaceMemberRoleChangeDto dto);
        Task<List<UserRoleResponseDto>> GetWorkspaceRolesAsync(Guid workspaceId, bool isSystemAdmin);
        Task<UserRoleResponseDto> CreateWorkspaceRoleAsync(Guid callerId, bool isSystemAdmin, Guid workspaceId, AdminCreateRoleDto dto);
        Task UpdateWorkspaceRolePermissionsAsync(Guid callerId, bool isSystemAdmin, Guid workspaceId, Guid roleId, UpdateRolePermissionsDto dto);
        Task DeleteWorkspaceRoleAsync(Guid workspaceId, Guid roleId);
        Task<bool> RemoveMemberAsync(Guid workspaceId, Guid userId, bool notify = false);
        Task<ReserveTaskResultDto> ReserveTaskAsync(ReserveTaskDto dto);
        Task<bool> UnReserveTaskAsync(ReserveTaskDto dto);
    }
}