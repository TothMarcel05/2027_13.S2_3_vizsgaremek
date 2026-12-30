using System.ComponentModel.DataAnnotations;

namespace Okligon_backend.DTOs.Project
{
    #region Request DTOs

    public record ProjectDtos(
        [Required] byte NewStatus
    );
    public record CreateTaskRequestDto(
     [Required] string Title,
     string? Description,
     byte Priority,
     DateTime? DueDate,
     Guid? AssigneeId = null,
     Guid? AssigneeRoleId = null);

    public record UpdateProjectDto(
        [Required] string Name,
        string? Description,
        sbyte Status,
        DateOnly? Deadline,
        // Ha elmarad (null), a tárolt érték nem változik
        string? Code = null,
        string? Color = null
    );

    public record UpdateTaskDto(
        [Required] string Title,
        string? Description,
        sbyte Priority,
        sbyte Status,
        DateOnly? DueDate,
        Guid? AssigneeUserId,
        Guid? AssigneeRoleId = null,
        // Ha meg van adva és a feladat közben módosult, a kérés 409-cel elutasul
        int? ExpectedVersion = null
    );

    #endregion

    #region Response DTOs

    public record ProjectResponseDto(
        Guid projectId,
        string projectName,
        Guid workspaceId,
        string code,
        string color
        );


    public record ProjectDataDto(
        string projectName,
        string? description,
        sbyte status,
        DateOnly? deadline,
        Guid? ownerId,
        DateTime? createdAt,
        DateTime? updatedAt,
        string code,
        string color
    );

    public record ProjectRoleDto(
        Guid id,
        string name,
        int memberCount
    );

    public record ProjectTaskListDto(
        Guid id,
        Guid projectId,
        string title,
        string? description,
        sbyte priority,
        sbyte status,
        DateOnly? dueDate,
        Guid? assigneeUserId,
        DateTime? createdAt,
        Guid? assigneeRoleId,
        int version
    );

    public record ProjectTaskResponseDto(
        Guid id,
        Guid projectId,
        string title,
        string? description,
        sbyte priority,
        sbyte status,
        DateOnly? dueDate,
        Guid? assigneeUserId,
        DateTime? createdAt,
        Guid? assigneeRoleId,
        int version
    );



    #endregion
}
