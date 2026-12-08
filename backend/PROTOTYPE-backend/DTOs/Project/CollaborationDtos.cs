using System.ComponentModel.DataAnnotations;

namespace PROTOTYPE_backend.DTOs.Project
{
    // ---------- Projekttagok ----------

    public record ProjectMemberRoleDto(Guid RoleId, string RoleName);

    public record ProjectMemberDto(
        Guid UserId,
        string Name,
        string? Email,
        string? AvatarUrl,
        List<ProjectMemberRoleDto> Roles,
        DateTime? AssignedAt
    );

    /// <summary>A tag projektbeli szerepköreinek teljes listája (felülírja a korábbiakat). Legalább egy szerepkör kell.</summary>
    public record SetProjectMemberRolesDto(
        [Required] List<Guid> RoleIds
    );

    // ---------- Feladatkommentek ----------

    public record CreateCommentDto(
        [Required(ErrorMessage = "A komment szövege kötelező.")]
        [StringLength(4000, MinimumLength = 1, ErrorMessage = "A komment legfeljebb 4000 karakter lehet.")]
        string Content
    );

    public record TaskCommentDto(
        Guid Id,
        Guid TaskId,
        Guid UserId,
        string AuthorName,
        string? AuthorAvatarUrl,
        string Content,
        DateTime? CreatedAt
    );

    // ---------- Tevékenységnapló ----------

    public record ActivityEntryDto(
        Guid Id,
        Guid? ProjectId,
        Guid? TaskId,
        string? TaskTitle,
        Guid? UserId,
        string? UserName,
        string Action,
        string? Details,
        DateTime? CreatedAt
    );
}
