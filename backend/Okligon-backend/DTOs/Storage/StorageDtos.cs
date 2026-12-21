using System;
using System.Collections.Generic;
using System.ComponentModel.DataAnnotations;
using Microsoft.AspNetCore.Http;

namespace Okligon_backend.DTOs.Storage
{

    #region Request DTOs


    public record UploadFileDto(
        [Required] Guid WorkspaceId,
        Guid? ProjectId,
        Guid? ParentId,
        [Required] IFormFile File,
        [Required] Guid UserId,
        List<Guid>? RoleIds = null,
        Guid? TaskId = null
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
        Guid? ParentId,
        List<Guid>? RoleIds = null,
        Guid? ProjectId = null,
        bool IsProtected = false,
        Guid? OwnerId = null,
        Guid? TaskId = null
    );

    /// <summary>Fájl csatolása egy feladathoz; TaskId = null leválasztja a fájlt a feladatról.</summary>
    public record SetNodeTaskDto(Guid? TaskId);

    /// <summary>Áthelyezés: a célmappa azonosítója, null = a tárhely gyökere.</summary>
    public record MoveNodeDto(Guid? ParentId);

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