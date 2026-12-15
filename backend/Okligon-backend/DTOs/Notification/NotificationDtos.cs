namespace Okligon_backend.DTOs.Notification
{

    #region Request DTOs

    #endregion

    #region Response DTOs
    public record NotificationResultDto
    (
        Guid id,
        string content,
        bool isRead,
        DateTime? createdAt,
        string? type = null,
        Guid? referenceId = null
    );

    /// <summary>Projekt-körüzenet. Target: "all", "roles" (RoleIds) vagy "users" (UserIds).</summary>
    public record SendBroadcastDto(string Target, string Message, List<Guid>? RoleIds = null, List<Guid>? UserIds = null);

    public record BroadcastResultDto(int RecipientCount);
    public record BroadcastRoleDto(Guid Id, string Name, int MemberCount);
    public record BroadcastUserDto(Guid Id, string Name);
    public record BroadcastTargetsDto(bool CanSend, List<BroadcastRoleDto> Roles, List<BroadcastUserDto> Users);

    public record NotificationUnreadResponseDto(
        Guid notificationId,
        string content
    );
    #endregion

}
