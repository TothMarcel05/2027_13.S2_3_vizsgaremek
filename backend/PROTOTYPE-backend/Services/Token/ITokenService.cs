// KM

using PROTOTYPE_backend.Models;

namespace PROTOTYPE_backend.Services.Token
{
    public interface ITokenService
    {
        string GenerateGlobalToken(AppUser user, Guid? sessionId = null);
        string GenerateWorkspaceToken(
            AppUser user,
            Guid workspaceId,
            Dictionary<string, List<string>> AllRolesNPermissions,
            Guid? sessionId = null
        );
        string GenerateRefreshToken();
        string GenerateTwoFactorToken(AppUser user);
        Guid? ValidateTwoFactorToken(string token);
    }
}
