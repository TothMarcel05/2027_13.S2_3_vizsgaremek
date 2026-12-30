using Okligon_backend.DTOs;
using Okligon_backend.DTOs.Auth;
using Okligon_backend.Models;

namespace Okligon_backend.Services.Auth
{
    public interface IAuthService
    {
        Task<UserDto> CreateUserAsync(RegisterDto dto);
        Task<LoginResultDto> LoginAsync(LoginDto dto);
        Task LogoutAsync(Guid userId, string refreshToken);
        Task<AuthResponseDto> RefreshAsync(string refreshToken);
        Task<AuthResponseDto> IssueTokensAsync(AppUser user, string? deviceId = null);
        Task<AuthResponseDto> VerifyTwoFactorAsync(TwoFactorLoginDto dto);
        Task<TwoFactorSetupDto> BeginTwoFactorSetupAsync(Guid userId, string password);
        Task<List<string>> EnableTwoFactorAsync(Guid userId, string code);
        Task<PermissionResultDtos> GetPermissionsByCatAsync(string query);
        Task<RolesResultDto> GetRolesAsync(string query);
        Task<SpecificRoleResultDto> GetSpecificRoleAsync(Guid roleId);
        Task<CreateRoleResultDto> CreateRoleAsync(CreateRoleDto dto);
        Task<ModifyRoleResultDto> ModifyRoleAsync(Guid roleId, ModifyRoleDto dto);
        Task<bool> RemoveRoleAsync(Guid roleId);
        Task<AddPermToRoleResultDto> AddPermissionToRoleAsync(Guid roleId, AddPermToRoletDto dto);
        Task<bool> CloseSessionAsync(Guid id);
        Task<bool> CloseSessionsAsync(Guid userId);
        Task<DisabledTwoFactorResultDto> DisableTwoFactorAsync(Guid userId, string password);
        Task<List<UserSessionsResponseDto>> GetSessionsAsync(int page, int limit);
        Task RequestPasswordResetAsync(string email);
        Task<bool> ResetPasswordAsync(string email, string token, ResetPwdDto dto);
        Task<List<string>> EnableEmailTwoFactorAsync(Guid userId, string password);
        Task<List<string>> RegenerateRecoveryCodesAsync(Guid userId, string password);
        Task ResendTwoFactorEmailCodeAsync(string twoFactorToken);
        Task<bool> VerifyPasswordAndSecondFactorAsync(Guid userId, string password, string? code);
        Task SendSecondFactorCodeAsync(Guid userId);
        Task<bool> CheckPasswordAsync(AppUser user, string password);
    }
}
