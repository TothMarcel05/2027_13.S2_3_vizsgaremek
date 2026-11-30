using System;
using System.ComponentModel.DataAnnotations;

namespace PROTOTYPE_backend.DTOs.SoftDelete
{
    public record SoftDeleteRequestDto(
        [Required] string EntityName, 
        [Required] string EntityId,
        [Required] Guid UserId
    );

    public record RestoreRequestDto(
        [Required] string EntityName,
        [Required] string EntityId
    );

    public record DeletedItemDto(
        string EntityName,
        string EntityId,
        DateTime DeletedAt,
        DateTime RetentionExpiresAt,
        bool CanRestore,
        string Name,
        sbyte? NodeType, // csak StorageNode esetén: 1 = mappa, 2 = fájl
        Guid WorkspaceId
    );
}