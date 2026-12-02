using System;
using System.Collections.Generic;
using System.ComponentModel.DataAnnotations;
using Microsoft.AspNetCore.Http;

namespace PROTOTYPE_backend.DTOs.Storage
{

    #region Request DTOs


    public record UploadFileDto(
        [Required] Guid WorkspaceId,
        Guid? ProjectId,
        Guid? ParentId,
        [Required] IFormFile File,
        List<string>? Labels,
        [Required] Guid UserId,
        List<Guid>? RoleIds = null
    );

    public record CreateFolderDto(
        [Required] Guid WorkspaceId,
        Guid? ProjectId,
        Guid? ParentId,
        [Required] string FolderName,
        List<Guid>? RoleIds = null
    );

    /// <summary>A fájl/mappa látható szerepköreinek teljes cseréje; üres lista = a munkaterület minden tagja láthatja.</summary>
    public record StorageRoleDto(Guid Id, string Name);

public record SetNodeRolesDto(List<Guid>? RoleIds);

    public record ShareNodeDto(
        [Required] Guid NodeId,
        [Required] Guid RoleId
    );

    public record StorageNodeResponseDto(
        Guid Id,
        Guid WorkspaceId,
        string Name,
        sbyte Type,
        string? MimeType,
        ulong? SizeBytes,
        DateTime? CreatedAt,
        List<string> Labels,
        Guid? ParentId,
        List<Guid>? RoleIds = null,
        Guid? ProjectId = null,
        bool IsProtected = false
    );

    public record GetNodesRequestDto(
    [Required] Guid WorkspaceId,
    [Required] Guid? NodeId,
    [Required] string Name
    );
    #endregion

    #region Response DTOs
    public record NodeDataChangeResponseDto(
        Guid Id,
        Guid WorkspaceId,
        string Name,
        string? StoragePath

    );

    #endregion 
}