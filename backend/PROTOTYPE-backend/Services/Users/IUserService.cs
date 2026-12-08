using PROTOTYPE_backend.DTOs.Users;

namespace PROTOTYPE_backend.Services.Users
{
    public interface IUserService
    {
        // Saját fiók kezelése
        Task<UserResponseDto?> GetUserProfileAsync(Guid userId);
        Task<UserModfiyResponseDto?> UpdateUserProfileAsync(Guid userId, UserModifyRequestDto dto);
        Task<UserDeleteResponseDto?> DeleteUserAccountAsync(Guid userId);

        // Biztonsági műveletek
        Task<bool> ChangePasswordAsync(Guid userId, ChangePasswordRequestDto dto, Guid? currentSessionId = null);

        // Saját munkamenetek
        Task<List<MySessionDto>> GetMySessionsAsync(Guid userId, Guid? currentSessionId);
        Task RevokeMySessionAsync(Guid userId, Guid sessionId);
        Task<int> RevokeOtherSessionsAsync(Guid userId, Guid? currentSessionId);

        // Csapatmunka és keresés
        Task<UserPublicDto?> GetPublicProfileByIdAsync(Guid targetUserId, Guid callerId, bool isSystemAdmin);
        Task<IEnumerable<UserPublicDto>> SearchUsersAsync(string searchTerm, Guid callerId, bool isSystemAdmin);
    }
}
