using Okligon_backend.DTOs.Chat;

namespace Okligon_backend.Services.Chat
{
    public interface IChatService
    {
        Task<ChatRoomDto> CreateRoomAsync(Guid userId, CreateChatRoomDto dto);

        Task<ChatRoomDto> GetOrCreateDirectRoomAsync(Guid userId, Guid workspaceId, Guid targetUserId);

        Task<IEnumerable<ChatRoomDto>> GetUserRoomsByWorkspaceAsync(Guid userId, Guid workspaceId);

        Task<ChatMessageDto?> SaveMessageAsync(Guid userId, SendMessageDto dto);

        Task<IEnumerable<ChatMessageDto>> GetRoomMessagesAsync(Guid userId, Guid roomId, int page = 1, int limit = 50);

        Task<bool> IsUserMemberOfRoomAsync(Guid userId, Guid roomId);
        Task DeleteMessageAsync(Guid userId, Guid messageId);
        Task<ChatUnreadSummaryDto> GetUnreadSummaryAsync(Guid userId);
        Task MarkRoomAsReadAsync(Guid userId, Guid roomId);
        Task<ChatMessageDto> SendMessageAsync(Guid userId, Guid roomId, SendMessageDto dto);

        // A szoba munkaterülete (404, ha nincs ilyen szoba)
        Task<Guid> GetRoomWorkspaceIdAsync(Guid roomId);
        // Munkaterület-tagok felvétele egy csoportos / projektszobába (a hívó a szoba tagja vagy SystemAdmin)
        Task<ChatRoomDto> AddMembersAsync(Guid callerId, Guid roomId, List<Guid> userIds, bool isSystemAdmin = false);
        // Tag eltávolítása; ha userId == callerId, kilépés a szobából
        Task RemoveMemberAsync(Guid callerId, Guid roomId, Guid userId, bool isSystemAdmin = false);
        // A hívó saját szobanémítása
        Task SetMutedAsync(Guid userId, Guid roomId, bool muted);
    }
}