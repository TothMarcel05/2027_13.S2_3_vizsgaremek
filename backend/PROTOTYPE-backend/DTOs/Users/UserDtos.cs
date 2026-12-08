using System.ComponentModel.DataAnnotations;

namespace PROTOTYPE_backend.DTOs.Users
{
    // 1. Saját profil részletes lekerdezese
    public record UserResponseDto(
        Guid UserId,
        string Name,
        string Email,
        string? AvatarUrl,
        DateTime CreatedAt,
        DateTime? UpdatedAt,
        sbyte GlobalRole,
        bool Is2faEnabled,
        sbyte TwoFactorType,
        string? Bio = null
    );

    // 2. Profil modositas kérelem
    public record UserModifyRequestDto(
        [Required]
        [StringLength(100, MinimumLength = 2)]
        string Name,

        // Csak https:// cím vagy a saját feltöltött kép útvonala (/api/users/{id}/avatar) fogadható el; a szerviz ellenőrzi.
        [StringLength(500)]
        string? AvatarURL,

        // null = változatlan, üres szöveg = törlés
        [StringLength(500, ErrorMessage = "A bemutatkozás legfeljebb 500 karakter lehet.")]
        string? Bio = null
    );

    // 3. Profil modositas valasz
    public record UserModfiyResponseDto(
        Guid UserId,
        string Name,
        string Email,
        string? AvatarUrl,
        DateTime UpdatedAt,
        string? Bio = null
    );

    // 4. Soft delete valasz
    public record UserDeleteResponseDto(
        Guid UserId,
        DateTime DeletedAt
    );

    // 5. Jelszováltoztatas
    public record ChangePasswordRequestDto(
        [Required]
        string CurrentPassword,

        [Required]
        [StringLength(100, MinimumLength = 8)]
        string NewPassword
    );

    // 6. Csapattagok altal lathato nyilvanos profil (pl. feladatokhoz, naptarhoz)
    // Az e-mail cím csak közös munkaterület esetén (vagy rendszeradminnak) látszik, egyébként null.
    public record UserPublicDto(
        Guid UserId,
        string Name,
        string? Email,
        string? AvatarUrl,
        string? Bio = null
    );

    // 7. Fióktörlés megerősítése: jelszó, és bekapcsolt 2FA esetén a második faktor kódja
    public record DeleteAccountRequestDto(
        [Required(ErrorMessage = "A jelszó megadása kötelező.")]
        string Password,
        string? Code = null
    );

    // 8. Saját aktív munkamenetek ("Aktív eszközök")
    public record MySessionDto(
        Guid SessionId,
        string? DeviceInfo,
        string? IpAddress,
        DateTime? CreatedAt,
        DateTime? LastActiveAt,
        DateTime ExpiresAt,
        bool IsCurrent
    );
}