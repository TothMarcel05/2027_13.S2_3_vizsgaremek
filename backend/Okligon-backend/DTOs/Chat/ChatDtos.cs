using System.ComponentModel.DataAnnotations;

namespace Okligon_backend.DTOs.Chat
{
    // Szoba létrehozási kérelem
    public record CreateChatRoomDto(
        [Required]
        Guid WorkspaceId,

        string? Name,

        [Required]
        sbyte Type, // 1 = direct, 2 = group, 3 = project_channel

        bool IsPrivate = false,
        Guid? ProjectId = null,
        List<Guid>? MemberUserIds = null
    );

    // Tagok hozzáadása egy meglévő (nem direct) szobához
    public record AddRoomMembersDto(
        [Required] List<Guid> UserIds
    );

    // Szoba adatai
    public record ChatRoomDto(
        Guid Id,
        Guid WorkspaceId,
        Guid? ProjectId,
        string? Name,
        sbyte Type,
        bool IsPrivate,
        Guid? CreatedBy,
        DateTime? CreatedAt,
        ChatMessageDto? LastMessage,
        List<ChatRoomMemberDto> Members,
        // A kapcsolt projekt vizuális azonosítója; projekt nélküli szobánál null
        string? ProjectCode,
        string? ProjectColor,
        // A hívó elnémította-e a szobát
        bool IsMuted = false
    );

    public record MuteRoomDto(bool Muted);

    // Szobatag (a direct szobáknál ebből derül ki a másik fél)
    public record ChatRoomMemberDto(
        Guid UserId,
        string Name,
        string? AvatarUrl,
        string? Bio = null
    );

    // Melléklet DTO
    public record ChatMessageAttachmentDto(
        Guid Id,
        string FileUrl,
        string FileName,
        Guid? StorageNodeId
    );

    // Üzenet küldése (API & SignalR)
    public record SendMessageDto(
        [Required]
        Guid RoomId,

        // Üres is lehet, ha van melléklet (a szolgáltatás ellenőrzi).
        string? MessageText = null,

        Guid? ParentId = null,
        List<ChatMessageAttachmentDto>? Attachments = null
    );

    // Üzenet válasz DTO
    public record ChatMessageDto(
        Guid Id,
        Guid RoomId,
        Guid? SenderId,
        string? SenderName,
        string? SenderAvatarUrl,
        string MessageText,
        Guid? ParentId,
        DateTime? CreatedAt,
        List<ChatMessageAttachmentDto> Attachments,
        // A küldő rendszeradminisztrátor (GlobalRole = 2)
        bool IsSystemAdmin
    );

    // Olvasatlan üzenetek összesítése (GET /api/chat/unread)
    public record ChatUnreadSummaryDto(
        int TotalCount,
        List<ChatRoomUnreadDto> Rooms,
        // A legújabb olvasatlan üzenetek, a legfrissebbel kezdve
        List<ChatUnreadMessageDto> Messages
    );

    public record ChatRoomUnreadDto(
        Guid RoomId,
        int UnreadCount
    );

    public record ChatUnreadMessageDto(
        Guid MessageId,
        Guid RoomId,
        Guid WorkspaceId,
        sbyte RoomType,
        // Direct szobánál null: ott a feladó neve azonosítja a beszélgetést
        string? RoomName,
        string? SenderName,
        string? SenderAvatarUrl,
        string Preview,
        DateTime? CreatedAt
    );
}