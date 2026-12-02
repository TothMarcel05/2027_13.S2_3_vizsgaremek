using System;
using System.Collections.Generic;
using System.IO;
using System.Threading.Tasks;
using PROTOTYPE_backend.DTOs.Storage;

namespace PROTOTYPE_backend.Services.Storage
{
    public interface IStorageService
    {

        Task<NodeDataChangeResponseDto> ChangeNodeData(GetNodesRequestDto dto);
        Task<StorageNodeResponseDto> UploadFileAsync(UploadFileDto dto, bool isSystemAdmin = false);
        Task<StorageNodeResponseDto> CreateFolderAsync(Guid workspaceId, Guid? projectId, Guid? parentId, string folderName, Guid userId,
            IReadOnlyCollection<Guid>? roleIds = null, bool isSystemAdmin = false);
        Task<(Stream FileStream, string ContentType, string FileName)?> GetFileStreamAsync(Guid nodeId);

        Task<IEnumerable<StorageNodeResponseDto>> GetNodesByWorkspaceAsync(Guid workspaceId, string? tagFilter, Guid? viewerId = null, bool isSystemAdmin = false);

        Task EnsureNodeVisibleAsync(Guid nodeId, Guid viewerId, bool isSystemAdmin);
        Task<IReadOnlyList<StorageRoleDto>> GetVisibilityRolesAsync(Guid? workspaceId);
        Task<IReadOnlyList<Guid>> SetNodeRolesAsync(Guid nodeId, IReadOnlyCollection<Guid> roleIds, Guid actorId, bool isSystemAdmin);
        Task<StorageNodeResponseDto> GetProjectFolderAsync(Guid projectId, Guid viewerId, bool isSystemAdmin);

        Task<bool> ShareNodeWithRoleAsync(Guid nodeId, Guid roleId);

        Task<bool> SoftDeleteNodeAsync(Guid nodeId, Guid userId);
        Task<bool> RestoreNodeAsync(Guid nodeId);
    }
}