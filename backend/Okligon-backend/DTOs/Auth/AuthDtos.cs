using Microsoft.AspNetCore.Components.Web;
using System.ComponentModel.DataAnnotations;

namespace Okligon_backend.DTOs.Auth
{
    public record AuthResponseDto(
        string AccessToken,
        string RefreshToken,
        UserDto User
        );

    public record LoginDto
    (
        [Required]
        [EmailAddress(ErrorMessage = "Az email cím formátuma nem megfelelő!")]
        string Email,
        [Required(ErrorMessage ="A jelszó megadása kötelező!")]
        string Password,
        // A kliens által generált, böngészőnként állandó eszközazonosító (opcionális).
        [StringLength(255)]
        string? DeviceId = null
    );

    public record LoginResultDto
    (
        bool RequiresTwoFactor,
        int? TwoFactorType,
        string? TwoFactorToken,
        AuthResponseDto? Auth
    );

    public record PermissionResultDtos
    (
        Dictionary<sbyte, List<string>> Permissions
    );

    // A refresh token elsődlegesen az HttpOnly sütiből érkezik; a törzs mező csak visszamenőleges kompatibilitás.
    public record RefreshTokenRequestDto
        (
        string? RefreshToken = null
    );

    public static class UsernameRules
    {
        // 5–30 karakter; betű/szám az elején és a végén, közte betű, szám, '.', '_' vagy '-'.
        public const string Pattern = @"^[\p{L}0-9](?:[\p{L}0-9._-]{3,28}[\p{L}0-9])\z";
    }

    public record RegisterDto
    (
        [Required]
        [StringLength(30, MinimumLength =5, ErrorMessage = "A felhasználónév 5–30 karakter hosszú lehet.")]
        [RegularExpression(UsernameRules.Pattern, ErrorMessage = "A felhasználónév csak betűket, számokat, pontot, kötőjelet vagy aláhúzást tartalmazhat, és betűvel vagy számmal kell kezdődnie és végződnie.")]
        string Username,
        [Required]
        [StringLength (30, MinimumLength = 5)]
        string Password,
        [Required]
        [StringLength(100,  MinimumLength = 5)]
        [EmailAddress(ErrorMessage = "Az email cím formátum nem megfelelő!")]
        string Email,
        // Az ÁSZF elfogadása kötelező; a verzió elhagyható (ekkor az aktuális számít elfogadottnak).
        bool AcceptTerms = false,
        [StringLength(20)]
        string? TermsVersion = null
    );

    public record TwoFactorLoginDto(string TwoFactorToken, string Code, [StringLength(255)] string? DeviceId = null);
    public record TwoFactorSetupDto(string Secret, string OtpAuthUri);
    public record TwoFactorCodeDto(string Code);
    public record BeginTwoFactorSetupDto(string Password);

    public record UserDto
    (
        Guid Id,
        string Username,
        string Email,
        DateTime CreatedAt
    );

    public record WorkspaceTokenDto(string WorkspaceToken);

    public record RolesResultDto(List<string> Roles);

    public record SpecificRoleResultDto
        (
            Guid Id,
            string Name,
            string Description,
            bool isSystem,
            DateTime? CreatedAt
        );

    public record CreateRoleDto
        (
            Guid Id,
            string Name,
            string Description,
            bool isSystem
        );

    public record CreateRoleResultDto
        (
            Guid Id,
            DateTime? CreatedAt
        );

    public record ModifyRoleDto
        (
            string Name,
            string Description
        );

    public record ModifyRoleResultDto
        (
            Guid Id,
            string Name,
            string Description
        );

    public record AddPermToRoletDto
        (
            List<string> codes
        );

    public record AddPermToRoleResultDto
        (
            List<string> codes
        );

    public record ResetPwdDto
        (
            [Required]
            string newPwd
        );

    public record DisabledTwoFactorResultDto
        (
            DateTime At,
            bool active
               
        );

    public record UserSessionsResponseDto
        (
            Guid sessionId,
            Guid userId,
            string? deviceId,
            string? deviceInfo,
            string? ipAddress,
            bool isRevoked,
            DateTime expiresAt,
            DateTime? updatedAt,
            DateTime? createdAt
        );

    public record EnableEmailTwoFactorDto(string Password);

    public record RegenerateRecoveryCodesDto(string Password);

    public record ResendTwoFactorDto(string TwoFactorToken);
}
