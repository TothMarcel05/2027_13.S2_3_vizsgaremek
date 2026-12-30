// KM

using BCrypt.Net;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using OtpNet;
using Okligon_backend.Data;
using Okligon_backend.DTOs.Auth;
using Okligon_backend.DTOs.Workspace;
using Okligon_backend.Exceptions;
using Okligon_backend.Models;
using Okligon_backend.Services.Email;
using Okligon_backend.Services.Token;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace Okligon_backend.Services.Auth
{
    public class AuthService : IAuthService
    {
        private readonly ITokenService _tokenService;
        private readonly IHttpContextAccessor _httpContextAccessor;
        private readonly AppDbContext _context;
        private readonly IDataProtector _protector;
        private readonly IConfiguration _config;
        private readonly IEmailService _emailService;
        private readonly ILogger<AuthService> _logger;
        private readonly ISessionValidator _sessionValidator;

        public AuthService(
            ITokenService tokenService,
            IHttpContextAccessor httpContextAccessor,
            AppDbContext context,
            IDataProtectionProvider protector,
            IConfiguration config,
            IEmailService emailService,
            ILogger<AuthService> logger,
            ISessionValidator sessionValidator
            )
        {
            _sessionValidator = sessionValidator;
            _tokenService = tokenService;
            _httpContextAccessor = httpContextAccessor;
            _context = context;
            _protector = protector.CreateProtector("TwoFactorAuth");
            _config = config;
            _emailService = emailService;
            _logger = logger;
        }

        private string GetClientIpAddress()
        {
            var httpContext = _httpContextAccessor.HttpContext;

            if (httpContext == null) return String.Empty;

            var forwardedHeader = httpContext.Request.Headers["X-Forwarded-for"].FirstOrDefault();
            if (!String.IsNullOrEmpty(forwardedHeader))
                return forwardedHeader.Split(',')[0].Trim();

            return httpContext.Connection.RemoteIpAddress?.ToString() ?? String.Empty;
        }

        private string GetClientDeviceInfo()
        {
            var httpContext = _httpContextAccessor.HttpContext;
            if (httpContext == null) return "Unknown";

            var userAgent = httpContext.Request.Headers["User-Agent"].ToString();
            return string.IsNullOrEmpty(userAgent) ? "Unknown Device" : userAgent;
        }

        public async Task<UserDto> CreateUserAsync(RegisterDto dto)
        {
            if (!dto.AcceptTerms)
                throw new ArgumentException("A regisztrációhoz el kell fogadni az Általános Szerződési Feltételeket.");
            if (dto.TermsVersion != null && dto.TermsVersion != TermsOfService.CurrentVersion)
                throw new ArgumentException("Az Általános Szerződési Feltételek időközben megváltoztak. Olvasd el az aktuális változatot.");

            var userExistsByEmail = await _context.AppUsers
                .FirstOrDefaultAsync(u => u.Email == dto.Email);

            var userExistsByName = await _context.AppUsers
                .FirstOrDefaultAsync(u => u.Name == dto.Username);

            if (userExistsByEmail != null)
            {
                _logger.LogWarning("Sikertelen regisztráció: az e-mail cím már foglalt. IP: {IpAddress}", GetClientIpAddress());
                throw new InvalidOperationException("Az email cím már foglalt!");
            }

            if (userExistsByName != null)
            {
                _logger.LogWarning("Sikertelen regisztráció: a felhasználónév már foglalt. Username: {Username}, IP: {IpAddress}", dto.Username, GetClientIpAddress());
                throw new InvalidOperationException("A felhasználó név már foglalt!");
            }

            var newUser = new AppUser()
            {
                Name = dto.Username,
                Email = dto.Email,
                PasswordHash = BCrypt.Net.BCrypt.EnhancedHashPassword(dto.Password, 13),
                CreatedAt = DateTime.UtcNow,
                TermsAcceptedAt = DateTime.UtcNow,
                TermsVersion = TermsOfService.CurrentVersion,
            };

            await _context.AppUsers.AddAsync(newUser);
            await _context.SaveChangesAsync();

            _logger.LogInformation("Új felhasználó regisztrált. UserId: {UserId}, IP: {IpAddress}", newUser.Id, GetClientIpAddress());

            return new UserDto(newUser.Id, newUser.Name, newUser.Email, newUser.CreatedAt);
        }

        private int LockoutThreshold => _config.GetValue("Security:LockoutThreshold", 10);
        private int LockoutMinutes => _config.GetValue("Security:LockoutMinutes", 15);

        /// <summary>Ennyi másodpercig fogadjuk el még a legutóbb lecserélt refresh tokent (elveszett válasz esetére).</summary>
        private int RefreshReuseGraceSeconds => Math.Max(0, _config.GetValue("Security:RefreshReuseGraceSeconds", 30));

        /// <summary>
        /// Jelszó- vagy 2FA-ellenőrzés próbálkozás-korláttal. A próbálkozást még az ellenőrzés ELŐTT, atomi
        /// növeléssel foglaljuk le, így párhuzamos kérésekkel sem ellenőrizhető a küszöbnél több titok.
        /// Siker esetén a foglalás visszajár, a küszöböt elérő hibás próbálkozás zárolja a fiókot.
        /// </summary>
        private async Task<bool> VerifyWithAttemptLimitAsync(AppUser user, Func<Task<bool>> verify)
        {
            var now = DateTime.UtcNow;
            var reserved = await _context.AppUsers
                .Where(u => u.Id == user.Id && (u.LockoutUntil == null || u.LockoutUntil <= now)
                            && u.FailedLoginCount < LockoutThreshold)
                .ExecuteUpdateAsync(s => s
                    .SetProperty(u => u.FailedLoginCount, u => u.FailedLoginCount + 1)
                    .SetProperty(u => u.UpdatedAt, u => u.UpdatedAt));

            if (reserved == 0)
            {
                // Zárolt fiók, vagy a keretet a még folyamatban lévő próbálkozások elhasználták.
                await LockIfExhaustedAsync(user);
                var until = await _context.AppUsers.AsNoTracking()
                    .Where(u => u.Id == user.Id).Select(u => u.LockoutUntil).FirstOrDefaultAsync();
                var minutes = until is { } end ? Math.Max(1, (int)Math.Ceiling((end - DateTime.UtcNow).TotalMinutes)) : LockoutMinutes;
                _logger.LogWarning("Zárolt fiók bejelentkezési kísérlete. UserId: {UserId}, IP: {IpAddress}", user.Id, GetClientIpAddress());
                throw new AccountLockedException($"Túl sok sikertelen próbálkozás miatt a fiók zárolva van. Próbáld újra {minutes} perc múlva!");
            }

            if (await verify())
            {
                await _context.AppUsers
                    .Where(u => u.Id == user.Id && u.FailedLoginCount > 0)
                    .ExecuteUpdateAsync(s => s
                        .SetProperty(u => u.FailedLoginCount, u => u.FailedLoginCount - 1)
                        .SetProperty(u => u.UpdatedAt, u => u.UpdatedAt));
                return true;
            }

            await LockIfExhaustedAsync(user);
            return false;
        }

        private async Task LockIfExhaustedAsync(AppUser user)
        {
            var until = DateTime.UtcNow.AddMinutes(LockoutMinutes);
            var locked = await _context.AppUsers
                .Where(u => u.Id == user.Id && u.FailedLoginCount >= LockoutThreshold)
                .ExecuteUpdateAsync(s => s
                    .SetProperty(u => u.LockoutUntil, until)
                    .SetProperty(u => u.FailedLoginCount, 0)
                    .SetProperty(u => u.UpdatedAt, u => u.UpdatedAt));

            if (locked > 0)
                _logger.LogWarning("Fiók ideiglenesen zárolva {Minutes} percre sikertelen próbálkozások miatt. UserId: {UserId}, IP: {IpAddress}",
                    LockoutMinutes, user.Id, GetClientIpAddress());
        }

        /// <summary>
        /// Jelszó-ellenőrzés bejelentkezett műveletekhez: zárolt fióknál 429, hibás jelszó beleszámít a zárolásba.
        /// A sikeres ellenőrzés nem nullázza a számlálót, azt csak a sikeres bejelentkezés teszi.
        /// </summary>
        public async Task<bool> CheckPasswordAsync(AppUser user, string password)
        {
            return await VerifyWithAttemptLimitAsync(user, () => Task.FromResult(
                !string.IsNullOrEmpty(password) && BCrypt.Net.BCrypt.EnhancedVerify(password, user.PasswordHash)));
        }

        private static void ClearFailedAttempts(AppUser user)
        {
            user.FailedLoginCount = 0;
            user.LockoutUntil = null;
        }

        public async Task<LoginResultDto> LoginAsync(LoginDto loginDto)
        {
            var ip = GetClientIpAddress();
            var user = await _context.AppUsers
                .FirstOrDefaultAsync(u => u.Email == loginDto.Email && u.DeletedAt == null);

            if (user == null || !await CheckPasswordAsync(user, loginDto.Password))
            {
                _logger.LogWarning("Sikertelen bejelentkezési kísérlet. UserId: {UserId}, IP: {IpAddress}", user?.Id, ip);
                throw new UnauthorizedAccessException("Érvénytelen e-mail cím vagy jelszó!");
            }

            if (user.IsActive == false)
            {
                _logger.LogWarning("Felfüggesztett fiók bejelentkezési kísérlete. UserId: {UserId}, IP: {IpAddress}", user.Id, ip);
                throw new UnauthorizedAccessException("A felhasználói fiók fel van függesztve!");
            }

            if (user.Is2faEnabled)
            {
                // A számláló csak a sikeres 2FA után nullázódik, így a 2FA-kódok sem próbálgathatók korlátlanul.
                if (user.TwoFactorType == 2) await SendEmailCodeAsync(user);
                _logger.LogInformation("Sikeres jelszó-ellenőrzés, 2FA lépés szükséges. UserId: {UserId}, TwoFactorType: {TwoFactorType}, IP: {IpAddress}",
                    user.Id, user.TwoFactorType, ip);
                return new LoginResultDto(true, user.TwoFactorType, _tokenService.GenerateTwoFactorToken(user), null);
            }

            _logger.LogInformation("Sikeres bejelentkezés (2FA nélkül). UserId: {UserId}, IP: {IpAddress}", user.Id, ip);
            ClearFailedAttempts(user);
            return new LoginResultDto(false, null, null, await IssueTokensAsync(user, loginDto.DeviceId));
        }

        public async Task<AuthResponseDto> VerifyTwoFactorAsync(TwoFactorLoginDto dto)
        {
            var ip = GetClientIpAddress();
            var userId = _tokenService.ValidateTwoFactorToken(dto.TwoFactorToken);
            if (userId == null)
            {
                _logger.LogWarning("Sikertelen 2FA ellenőrzés: érvénytelen vagy lejárt 2FA token. IP: {IpAddress}", ip);
                throw new UnauthorizedAccessException("Lejárt vagy érvénytelen 2FA munkamenet!");
            }

            var user = await _context.AppUsers
                .FirstOrDefaultAsync(u => u.Id == userId && u.DeletedAt == null && u.IsActive == true && u.Is2faEnabled);
            if (user == null)
            {
                _logger.LogWarning("Sikertelen 2FA ellenőrzés: nem létező vagy inaktív felhasználó. UserId: {UserId}, IP: {IpAddress}", userId, ip);
                throw new UnauthorizedAccessException("Érvénytelen felhasználó!");
            }

            if (!await VerifyWithAttemptLimitAsync(user, () => VerifySecondFactorAsync(user, dto.Code)))
            {
                _logger.LogWarning("Sikertelen 2FA kód ellenőrzés! UserId: {UserId}, TwoFactorType: {TwoFactorType}, IP: {IpAddress}",
                    user.Id, user.TwoFactorType, ip);
                throw new UnauthorizedAccessException("Érvénytelen kód!");
            }

            _logger.LogInformation("Sikeres 2FA hitelesítés. UserId: {UserId}, IP: {IpAddress}", user.Id, ip);
            ClearFailedAttempts(user);
            return await IssueTokensAsync(user, dto.DeviceId);
        }

        private bool VerifyTotp(AppUser user, string code)
        {
            if (string.IsNullOrEmpty(user.TwoFactorSecret)) return false;

            var secret = _protector.Unprotect(user.TwoFactorSecret);
            var totp = new Totp(Base32Encoding.ToBytes(secret));

            // ±1 időlépés (30 mp) tűrés az óraeltérés miatt
            return totp.VerifyTotp(code.Trim(), out _, new VerificationWindow(previous: 1, future: 1));
        }

        /// <summary>
        /// Minden bejelentkezés új munkamenetet nyit. Ha a kliens eszközazonosítót (DeviceId) küld,
        /// az ugyanarról az eszközről nyitott korábbi aktív munkamenet lezárul (újra-bejelentkezés),
        /// más eszközök (akár azonos böngészőtípussal) nem érintettek.
        /// </summary>
        public async Task<AuthResponseDto> IssueTokensAsync(AppUser user, string? deviceId = null)
        {
            string refreshToken = _tokenService.GenerateRefreshToken();
            string clientIpAddress = GetClientIpAddress();
            string clientDeviceInfo = Truncate(GetClientDeviceInfo(), 255)!;
            deviceId = Truncate(string.IsNullOrWhiteSpace(deviceId) ? null : deviceId.Trim(), 255);
            var now = DateTime.UtcNow;

            if (deviceId != null)
            {
                var previous = await _context.UserSessions
                    .Where(s => s.UserId == user.Id && s.DeviceId == deviceId && !s.IsRevoked)
                    .ToListAsync();
                foreach (var old in previous)
                {
                    old.IsRevoked = true;
                    old.UpdatedAt = now;
                }
            }

            var userSession = new UserSession
            {
                Id = Guid.NewGuid(),
                UserId = user.Id,
                RefreshTokenHash = HashToken(refreshToken),
                ExpiresAt = now.AddDays(7),
                IsRevoked = false,
                CreatedAt = now,
                UpdatedAt = now,
                IpAddress = clientIpAddress,
                DeviceId = deviceId,
                DeviceInfo = clientDeviceInfo,
            };
            await _context.UserSessions.AddAsync(userSession);
            await _context.SaveChangesAsync();
            _sessionValidator.InvalidateUser(user.Id);   // az azonos eszközön lezárt korábbi munkamenet(ek) miatt
            _logger.LogInformation("Új munkamenet létrehozva. UserId: {UserId}, SessionId: {SessionId}, IP: {IpAddress}", user.Id, userSession.Id, clientIpAddress);

            return new AuthResponseDto(
                _tokenService.GenerateGlobalToken(user, userSession.Id),
                refreshToken,
                new UserDto(user.Id, user.Name, user.Email, user.CreatedAt)
            );
        }

        private static string? Truncate(string? value, int max) =>
            value == null || value.Length <= max ? value : value[..max];

        /// <summary>
        /// Érzékeny saját-fiók műveletek (pl. fióktörlés) megerősítése: jelszó, és bekapcsolt 2FA esetén
        /// a második faktor (TOTP / e-mailes kód / helyreállító kód) ellenőrzése.
        /// </summary>
        public async Task<bool> VerifyPasswordAndSecondFactorAsync(Guid userId, string password, string? code)
        {
            var user = await _context.AppUsers
                .FirstOrDefaultAsync(u => u.Id == userId && u.DeletedAt == null && u.IsActive == true);
            if (user == null || !await CheckPasswordAsync(user, password))
                return false;

            if (!user.Is2faEnabled) return true;
            if (string.IsNullOrWhiteSpace(code)) return false;

            return await VerifyWithAttemptLimitAsync(user, () => VerifySecondFactorAsync(user, code));
        }

        private async Task<bool> VerifySecondFactorAsync(AppUser user, string code)
        {
            bool ok = user.TwoFactorType switch
            {
                1 => VerifyTotp(user, code),
                2 => await VerifyEmailCodeAsync(user, code),
                _ => false
            };
            return ok || await TryUseRecoveryCodeAsync(user, code);
        }

        /// <summary>E-mailes 2FA esetén megerősítő kód küldése a bejelentkezett felhasználónak (pl. fióktörléshez).</summary>
        public async Task SendSecondFactorCodeAsync(Guid userId)
        {
            var user = await _context.AppUsers
                .FirstOrDefaultAsync(u => u.Id == userId && u.DeletedAt == null && u.IsActive == true)
                ?? throw new KeyNotFoundException("A felhasználó nem található.");
            if (!user.Is2faEnabled || user.TwoFactorType != 2)
                throw new ArgumentException("Megerősítő kód csak e-mailes kétfaktoros hitelesítésnél küldhető.");
            await EnsureEmailCodeCooldownAsync(user);
            await SendEmailCodeAsync(user);
        }

        private static string HashToken(string token)
        {
            var bytes = SHA256.HashData(Encoding.UTF8.GetBytes(token));
            return Convert.ToHexString(bytes);
        }

        public async Task LogoutAsync(Guid userId, string refreshToken)
        {
            var hash = HashToken(refreshToken);

            var userSession = await _context.UserSessions
                .FirstOrDefaultAsync(us => us.UserId == userId
                                        && us.RefreshTokenHash == hash
                                        && !us.IsRevoked);

            if (userSession != null)
            {
                userSession.IsRevoked = true;
                userSession.UpdatedAt = DateTime.UtcNow;
                await _context.SaveChangesAsync();
                _sessionValidator.InvalidateUser(userId);
                _logger.LogInformation("Felhasználó kijelentkezett, munkamenet visszavonva. UserId: {UserId}, SessionId: {SessionId}", userId, userSession.Id);
            }
            else
            {
                _logger.LogDebug("Kijelentkezés: nem található aktív munkamenet a megadott tokenhez. UserId: {UserId}", userId);
            }
        }

        private static (List<string> Plain, List<string> Hashes) GenerateRecoveryCodes(int count = 10)
        {
            const string alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";   // nincs 0/O, 1/I
            var plain = new List<string>();

            for (int i = 0; i < count; i++)
            {
                var chars = new char[8];
                for (int j = 0; j < 8; j++)
                    chars[j] = alphabet[RandomNumberGenerator.GetInt32(alphabet.Length)];
                plain.Add($"{new string(chars, 0, 4)}-{new string(chars, 4, 4)}");
            }

            return (plain, plain.Select(HashToken).ToList());
        }

        private async Task<bool> TryUseRecoveryCodeAsync(AppUser user, string code)
        {
            if (string.IsNullOrEmpty(user.TwoFactorRecoveryCodes)) return false;

            var hashes = JsonSerializer.Deserialize<List<string>>(user.TwoFactorRecoveryCodes) ?? new();
            if (!hashes.Remove(HashToken(code.Trim().ToUpperInvariant()))) return false;

            user.TwoFactorRecoveryCodes = JsonSerializer.Serialize(hashes);   // egyszer használható
            await _context.SaveChangesAsync();

            _logger.LogWarning("2FA helyreállító kód (recovery code) felhasználva! UserId: {UserId}, Maradék kódok száma: {RemainingCount}, IP: {IpAddress}",
                user.Id, hashes.Count, GetClientIpAddress());

            return true;
        }

        public async Task<TwoFactorSetupDto> BeginTwoFactorSetupAsync(Guid userId, string password)
        {
            var user = await _context.AppUsers
                .FirstOrDefaultAsync(u => u.Id == userId && u.DeletedAt == null && u.IsActive == true)
                    ?? throw new UnauthorizedAccessException("Érvénytelen vagy felfüggesztett felhasználó!");

            if (user.Is2faEnabled)
                throw new InvalidOperationException("A 2FA már be van kapcsolva!");

            if (!await CheckPasswordAsync(user, password))
            {
                _logger.LogWarning("TOTP 2FA beállítás elutasítva: hibás jelszó. UserId: {UserId}", userId);
                throw new ArgumentException("Hibás jelszó!");
            }

            string secret;

            // Ha még nincs aktiválva a 2FA, de már generáltunk secret-et, újrahasznosítjuk
            if (!string.IsNullOrEmpty(user.TwoFactorSecret))
            {
                secret = _protector.Unprotect(user.TwoFactorSecret);
            }
            else
            {
                secret = Base32Encoding.ToString(KeyGeneration.GenerateRandomKey(20));
                user.TwoFactorSecret = _protector.Protect(secret);
                await _context.SaveChangesAsync();
                _logger.LogInformation("Új TOTP 2FA titkos kulcs generálva a beállításhoz. UserId: {UserId}", userId);
            }

            const string issuer = "Okligon";
            var uri = $"otpauth://totp/{Uri.EscapeDataString(issuer)}:{Uri.EscapeDataString(user.Email)}" +
                      $"?secret={secret}&issuer={Uri.EscapeDataString(issuer)}";

            return new TwoFactorSetupDto(secret, uri);
        }

        public async Task<List<string>> EnableTwoFactorAsync(Guid userId, string code)
        {
            var user = await _context.AppUsers
                .FirstOrDefaultAsync(u => u.Id == userId && u.DeletedAt == null && u.IsActive == true)
                    ?? throw new UnauthorizedAccessException("Érvénytelen vagy felfüggesztett felhasználó!");

            if (user.Is2faEnabled)
                throw new InvalidOperationException("A 2FA már be van kapcsolva!");

            if (!VerifyTotp(user, code))
            {
                _logger.LogWarning("TOTP 2FA aktiválás sikertelen: érvénytelen visszaigazoló kód. UserId: {UserId}", userId);
                throw new ArgumentException("Érvénytelen kód!");
            }

            var (plain, hashes) = GenerateRecoveryCodes();

            user.Is2faEnabled = true;
            user.TwoFactorType = 1;
            user.TwoFactorRecoveryCodes = JsonSerializer.Serialize(hashes);
            await _context.SaveChangesAsync();

            _logger.LogInformation("TOTP 2FA sikeresen aktiválva. UserId: {UserId}", userId);

            return plain;
        }

        public async Task<DisabledTwoFactorResultDto> DisableTwoFactorAsync(Guid userId, string password)
        {
            var user = await _context.AppUsers
                .FirstOrDefaultAsync(u => u.Id == userId);

            if (user == null)
                throw new KeyNotFoundException("A felhasználó nem található!");

            if (!await CheckPasswordAsync(user, password))
            {
                _logger.LogWarning("2FA kikapcsolás elutasítva: hibás jelszó. UserId: {UserId}, IP: {IpAddress}", userId, GetClientIpAddress());
                throw new ArgumentException("Hibás jelszó!");
            }

            if (!user.Is2faEnabled)
                throw new InvalidOperationException("A 2FA nincs bekapcsolva ezen a fiókon!");

            user.Is2faEnabled = false;
            user.TwoFactorType = 0; // 0 = None (enum_lookup alapján)
            user.TwoFactorSecret = null;
            user.TwoFactorRecoveryCodes = null;

            await _context.User2faCodes
                .Where(c => c.UserId == userId)
                .ExecuteDeleteAsync();

            await _context.SaveChangesAsync();

            _logger.LogWarning("2FA kikapcsolva a fiókon! UserId: {UserId}, IP: {IpAddress}", userId, GetClientIpAddress());

            return new DisabledTwoFactorResultDto(DateTime.UtcNow, user.Is2faEnabled);
        }

        /// <summary>Felhasználónként 30 másodpercenként egy e-mailes kód kérhető.</summary>
        private async Task EnsureEmailCodeCooldownAsync(AppUser user)
        {
            var since = DateTime.UtcNow.AddSeconds(-30);
            if (await _context.User2faCodes.AnyAsync(c => c.UserId == user.Id && c.CreatedAt > since))
            {
                _logger.LogWarning("E-mailes 2FA kód kérése elutasítva (rate limit). UserId: {UserId}, IP: {IpAddress}", user.Id, GetClientIpAddress());
                throw new InvalidOperationException("Kérjük, várj 30 másodpercet az újraküldés előtt!");
            }
        }

        private async Task SendEmailCodeAsync(AppUser user)
        {
            await _context.User2faCodes
                .Where(c => c.UserId == user.Id && !c.IsUsed)
                .ExecuteUpdateAsync(s => s.SetProperty(x => x.IsUsed, true));

            var code = RandomNumberGenerator.GetInt32(100000, 1000000).ToString();
            var codeHash = HashToken(code);

            var entry = new User2faCode
            {
                Id = Guid.NewGuid(),
                UserId = user.Id,
                CodeHash = codeHash,
                FailedAttempts = 0,
                MaxAttempts = 5,
                ExpiresAt = DateTime.UtcNow.AddMinutes(5),
                IsUsed = false,
                CreatedAt = DateTime.UtcNow
            };

            _context.User2faCodes.Add(entry);
            await _context.SaveChangesAsync();

            await _emailService.SendTwoFactorCodeEmailAsync(user.Email, code);
            _logger.LogInformation("E-mailes 2FA kód generálva és kiküldve. UserId: {UserId}", user.Id);
        }

        private async Task<bool> VerifyEmailCodeAsync(AppUser user, string code)
        {
            var now = DateTime.UtcNow;
            var activeCode = await _context.User2faCodes
                .Where(c => c.UserId == user.Id && !c.IsUsed && c.ExpiresAt > now)
                .OrderByDescending(c => c.CreatedAt)
                .FirstOrDefaultAsync();

            if (activeCode == null)
            {
                _logger.LogWarning("E-mailes 2FA kód ellenőrzés sikertelen: nincs aktív vagy nem lejárt kód. UserId: {UserId}", user.Id);
                return false;
            }

            if (activeCode.CodeHash != HashToken(code.Trim()))
            {
                activeCode.FailedAttempts++;
                if (activeCode.FailedAttempts >= activeCode.MaxAttempts)
                {
                    activeCode.IsUsed = true;
                    _logger.LogWarning("E-mailes 2FA kód zárolva a maximális hibás próbálkozások ({MaxAttempts}) elérése miatt! UserId: {UserId}, IP: {IpAddress}",
                        activeCode.MaxAttempts, user.Id, GetClientIpAddress());
                }
                else
                {
                    _logger.LogWarning("Hibás e-mailes 2FA kód ({Attempts}/{MaxAttempts}). UserId: {UserId}, IP: {IpAddress}",
                        activeCode.FailedAttempts, activeCode.MaxAttempts, user.Id, GetClientIpAddress());
                }

                await _context.SaveChangesAsync();
                return false;
            }

            activeCode.IsUsed = true;
            await _context.SaveChangesAsync();
            return true;
        }

        public async Task<List<string>> EnableEmailTwoFactorAsync(Guid userId, string password)
        {
            var user = await _context.AppUsers
                .FirstOrDefaultAsync(u => u.Id == userId && u.DeletedAt == null && u.IsActive == true)
                    ?? throw new UnauthorizedAccessException("Érvénytelen vagy felfüggesztett felhasználó!");

            if (user.Is2faEnabled)
                throw new InvalidOperationException("A 2FA már be van kapcsolva!");

            if (!await CheckPasswordAsync(user, password))
            {
                _logger.LogWarning("E-mailes 2FA aktiválás elutasítva: hibás jelszó. UserId: {UserId}", userId);
                throw new ArgumentException("Hibás jelszó!");
            }

            var (plain, hashes) = GenerateRecoveryCodes();

            user.Is2faEnabled = true;
            user.TwoFactorType = 2; // 2 = Email (enum_lookup alapján)
            user.TwoFactorSecret = null;
            user.TwoFactorRecoveryCodes = JsonSerializer.Serialize(hashes);

            await _context.SaveChangesAsync();

            _logger.LogInformation("E-mailes 2FA sikeresen aktiválva. UserId: {UserId}", userId);

            return plain;
        }

        public async Task<List<string>> RegenerateRecoveryCodesAsync(Guid userId, string password)
        {
            var user = await _context.AppUsers
                .FirstOrDefaultAsync(u => u.Id == userId && u.DeletedAt == null && u.IsActive == true)
                    ?? throw new UnauthorizedAccessException("Érvénytelen vagy felfüggesztett felhasználó!");

            if (!user.Is2faEnabled)
                throw new InvalidOperationException("A 2FA nincs bekapcsolva!");

            if (!await CheckPasswordAsync(user, password))
            {
                _logger.LogWarning("Recovery kód újragenerálás elutasítva: hibás jelszó. UserId: {UserId}", userId);
                throw new ArgumentException("Hibás jelszó!");
            }

            var (plain, hashes) = GenerateRecoveryCodes();
            user.TwoFactorRecoveryCodes = JsonSerializer.Serialize(hashes);

            await _context.SaveChangesAsync();

            _logger.LogInformation("2FA helyreállító kódok újragenerálva. UserId: {UserId}", userId);

            return plain;
        }

        public async Task ResendTwoFactorEmailCodeAsync(string twoFactorToken)
        {
            var userId = _tokenService.ValidateTwoFactorToken(twoFactorToken)
                ?? throw new UnauthorizedAccessException("Lejárt vagy érvénytelen 2FA munkamenet!");

            var user = await _context.AppUsers
                .FirstOrDefaultAsync(u => u.Id == userId && u.DeletedAt == null && u.IsActive == true && u.Is2faEnabled && u.TwoFactorType == 2)
                    ?? throw new InvalidOperationException("Ehhez a fiókhoz nem kérhető e-mailes 2FA kód!");

            await EnsureEmailCodeCooldownAsync(user);
            await SendEmailCodeAsync(user);
        }

        public async Task<AuthResponseDto> RefreshAsync(string refreshToken)
        {
            var hash = HashToken(refreshToken);
            var now = DateTime.UtcNow;

            var session = await _context.UserSessions
                .Include(s => s.User)
                .FirstOrDefaultAsync(s => s.RefreshTokenHash == hash);

            if (session == null)
            {
                // Újrahasználat-észlelés: egy már lecserélt (rotált) refresh token újbóli bemutatása
                // arra utal, hogy a token kiszivárgott, ezért a munkamenetet lezárjuk.
                // Kivétel a rövid türelmi idő: ha a rotáció válasza elveszett (hálózati hiba), a kliens
                // jogosan próbálkozik újra a régi tokennel, ilyenkor új tokenpárt kap és a munkamenet él.
                var reused = await _context.UserSessions
                    .Include(s => s.User)
                    .FirstOrDefaultAsync(s => s.PreviousTokenHash == hash && !s.IsRevoked);
                if (reused != null)
                {
                    var rotatedAt = reused.UpdatedAt ?? reused.CreatedAt ?? DateTime.MinValue;
                    if (now - rotatedAt <= TimeSpan.FromSeconds(RefreshReuseGraceSeconds))
                    {
                        _logger.LogWarning("Refresh token újrahasználat a türelmi időn belül (elveszett válasz?), új tokenpár kiadva. UserId: {UserId}, SessionId: {SessionId}, IP: {IpAddress}",
                            reused.UserId, reused.Id, GetClientIpAddress());
                        session = reused;
                    }
                    else
                    {
                        reused.IsRevoked = true;
                        reused.UpdatedAt = now;
                        await _context.SaveChangesAsync();
                        _sessionValidator.InvalidateUser(reused.UserId);
                        _logger.LogWarning("Refresh token újrahasználat észlelve, a munkamenet visszavonva! UserId: {UserId}, SessionId: {SessionId}, IP: {IpAddress}",
                            reused.UserId, reused.Id, GetClientIpAddress());
                    }
                }
            }

            if (session == null || session.IsRevoked || session.ExpiresAt <= now
                || session.User.DeletedAt != null || session.User.IsActive == false)
            {
                _logger.LogWarning("Sikertelen token frissítés: érvénytelen, felfüggesztett vagy visszavont munkamenet. IP: {IpAddress}", GetClientIpAddress());
                throw new UnauthorizedAccessException("Érvénytelen munkamenet!");
            }

            var newRefresh = _tokenService.GenerateRefreshToken();
            var newHash = HashToken(newRefresh);
            var currentHash = session.RefreshTokenHash;
            var sessionId = session.Id;
            var newExpiry = now.AddDays(7);

            // Optimista rotáció: csak akkor írunk, ha közben senki más nem rotálta a tokent. Ha két kérés
            // ugyanazzal a tokennel érkezik egyszerre, csak az első nyer; a másik elutasítást kap (a munkamenet
            // marad érvényes), így nem keletkezik két párhuzamos, egymást érvénytelenítő tokenpár.
            var rotated = await _context.UserSessions
                .Where(s => s.Id == sessionId && s.RefreshTokenHash == currentHash && !s.IsRevoked)
                .ExecuteUpdateAsync(s => s
                    .SetProperty(x => x.PreviousTokenHash, hash)
                    .SetProperty(x => x.RefreshTokenHash, newHash)
                    .SetProperty(x => x.ExpiresAt, newExpiry)
                    .SetProperty(x => x.UpdatedAt, now));

            if (rotated == 0)
            {
                _logger.LogWarning("Párhuzamos refresh kérés elutasítva (a token közben rotálódott). SessionId: {SessionId}, IP: {IpAddress}",
                    sessionId, GetClientIpAddress());
                throw new UnauthorizedAccessException("Érvénytelen munkamenet!");
            }

            _logger.LogDebug("Refresh token rotálva. UserId: {UserId}, SessionId: {SessionId}", session.UserId, session.Id);

            var user = session.User;
            return new AuthResponseDto(
                _tokenService.GenerateGlobalToken(user, session.Id),
                newRefresh,
                new UserDto(user.Id, user.Name, user.Email, user.CreatedAt));
        }

        public async Task<PermissionResultDtos> GetPermissionsByCatAsync(string query)
        {
            if (!sbyte.TryParse(query, out sbyte scopeId)) throw new ArgumentException("Nem található a kategória!");

            var permissions = await _context.Permissions
                .AsNoTracking()
                .Where(p => p.Scope == scopeId)
                .ToListAsync();

            var result = new PermissionResultDtos
            (
                new Dictionary<sbyte, List<string>> { { scopeId, permissions.Select(p => p.Code).ToList() } }
            );

            return result;
        }

        public async Task<RolesResultDto> GetRolesAsync(string query)
        {
            if (query == null) throw new ArgumentException("URL tartalma nem megfelelő!");

            var roles = await _context.AppRoles
                .AsNoTracking()
                .Where(r => r.WorkspaceId == null)
                .ToListAsync();

            return new RolesResultDto(roles.Select(r => r.Name).ToList());
        }

        public async Task<SpecificRoleResultDto> GetSpecificRoleAsync(Guid roleId)
        {
            var role = await _context.AppRoles
                .AsNoTracking()
                .FirstOrDefaultAsync(r => r.Id == roleId);

            if (role == null) throw new KeyNotFoundException("A megadott role nem található!");

            return new SpecificRoleResultDto
                (
                    roleId,
                    role.Name,
                    role.Description ?? "",
                    role.IsSystem,
                    role?.CreatedAt
                );
        }

        public async Task<CreateRoleResultDto> CreateRoleAsync(CreateRoleDto dto)
        {
            var role = await _context.AppRoles
                .FirstOrDefaultAsync(r => r.Id == dto.Id);

            if (role != null) throw new InvalidOperationException("A megadott role már szerepel!");

            var nameTaken = await _context.AppRoles.AnyAsync(r => r.Name == dto.Name && r.WorkspaceId == null);
            if (nameTaken) throw new InvalidOperationException("A megadott nevű role már szerepel!");

            var newRole = new AppRole
            {
                Id = Guid.NewGuid(),
                Name = dto.Name,
                Description = dto.Description,
                IsSystem = false,
                CreatedAt = DateTime.UtcNow
            };

            _context.AppRoles.Add(newRole);
            await _context.SaveChangesAsync();

            _logger.LogInformation("Új szerepkör létrehozva az AuthService-ben. RoleId: {RoleId}, RoleName: {RoleName}", newRole.Id, newRole.Name);

            return new CreateRoleResultDto(newRole.Id, newRole.CreatedAt);
        }

        public async Task<ModifyRoleResultDto> ModifyRoleAsync(Guid Id, ModifyRoleDto dto)
        {
            var role = await _context.AppRoles
                .FirstOrDefaultAsync(r => r.Id == Id && r.WorkspaceId == null);

            if (role == null) throw new KeyNotFoundException("A megadott role nem található!");

            if (role.IsSystem == false)
            {
                role.Name = dto.Name;
                role.Description = dto.Description;
            }
            else
            {
                _logger.LogWarning("Beépített rendszerszerepkör módosítási kísérlet elutasítva. RoleId: {RoleId}", Id);
                throw new ArgumentException("Az adott role nem módosítható!");
            }

            await _context.SaveChangesAsync();
            _logger.LogInformation("Szerepkör módosítva. RoleId: {RoleId}, Új név: {RoleName}", role.Id, role.Name);

            return new ModifyRoleResultDto(role.Id, role.Name, role.Description);
        }

        public async Task<bool> RemoveRoleAsync(Guid roleId)
        {
            var role = await _context.AppRoles
                .FirstOrDefaultAsync(r => r.Id == roleId && r.WorkspaceId == null);

            if (role == null) throw new KeyNotFoundException("A megadott role nem található!");

            _context.AppRoles.Remove(role);
            await _context.SaveChangesAsync();

            _logger.LogWarning("Szerepkör törölve. RoleId: {RoleId}, RoleName: {RoleName}", roleId, role.Name);

            return true;
        }

        public async Task<AddPermToRoleResultDto> AddPermissionToRoleAsync(Guid roleId, AddPermToRoletDto dto)
        {
            var role = await _context.AppRoles
                .Include(p => p.Permissions)
                .FirstOrDefaultAsync(r => r.Id == roleId && r.WorkspaceId == null);

            if (role == null) throw new KeyNotFoundException("Az adott role nem található!");

            var permissions = await _context.Permissions
                .Where(p => dto.codes.Contains(p.Code))
                .ToListAsync();

            foreach (var permission in permissions)
            {
                if (role.Permissions.Any(rp => rp.Id == permission.Id)) continue;
                role.Permissions.Add(permission);
            }

            await _context.SaveChangesAsync();

            _logger.LogInformation("Jogosultságok hozzáadva szerepkörhöz. RoleId: {RoleId}, Hozzáadott kódok: {@Permissions}",
                roleId, permissions.Select(p => p.Code).ToList());

            return new AddPermToRoleResultDto(permissions.Select(p => p.Code.ToString()).ToList());
        }

        public async Task<bool> CloseSessionAsync(Guid id)
        {
            var session = await _context.UserSessions
                .FirstOrDefaultAsync(us => us.Id == id);

            if (session == null) throw new KeyNotFoundException("Nem található a munkamenet!");

            session.IsRevoked = true;
            session.UpdatedAt = DateTime.UtcNow;

            await _context.SaveChangesAsync();
            _sessionValidator.InvalidateUser(session.UserId);

            _logger.LogInformation("Munkamenet lezárva. SessionId: {SessionId}, UserId: {UserId}", id, session.UserId);

            return true;
        }

        /// <summary>
        /// Egy felhasználó összes aktív munkamenetének lezárása. A korábbi, az egész rendszerre
        /// kiterjedő "mindent lezár" viselkedés megszűnt: mindig meg kell adni a felhasználót.
        /// </summary>
        public async Task<bool> CloseSessionsAsync(Guid userId)
        {
            if (!await _context.AppUsers.AnyAsync(u => u.Id == userId))
                throw new KeyNotFoundException("A megadott felhasználó nem található.");

            var affected = await _context.UserSessions
                .Where(s => s.UserId == userId && !s.IsRevoked)
                .ExecuteUpdateAsync(s => s
                    .SetProperty(x => x.IsRevoked, true)
                    .SetProperty(x => x.UpdatedAt, DateTime.UtcNow));
            _sessionValidator.InvalidateUser(userId);

            _logger.LogWarning("Felhasználó összes munkamenete visszavonva. UserId: {UserId}, Lezárt munkamenetek száma: {Count}", userId, affected);

            return true;
        }

        public async Task<List<UserSessionsResponseDto>> GetSessionsAsync(int page, int limit)
        {
            return await _context.UserSessions
                .AsNoTracking()
                .OrderByDescending(us => us.UpdatedAt ?? us.CreatedAt)
                .ThenBy(us => us.Id)
                .Skip((page - 1) * limit)
                .Take(limit)
                .Select(us => new UserSessionsResponseDto(us.Id, us.UserId, us.DeviceId, us.DeviceInfo, us.IpAddress, us.IsRevoked, us.ExpiresAt, us.UpdatedAt, us.CreatedAt))
                .ToListAsync();
        }

        public async Task RequestPasswordResetAsync(string email)
        {
            var ip = GetClientIpAddress();
            var user = await _context.AppUsers
                .FirstOrDefaultAsync(u => u.Email == email && u.DeletedAt == null);

            if (user == null)
            {
                _logger.LogDebug("Jelszó-visszaállítási kérelem nem létező vagy törölt fiók e-mail címére. IP: {IpAddress}", ip);
                return;
            }

            string rawToken = Convert.ToBase64String(RandomNumberGenerator.GetBytes(32));

            string tokenHash;
            using (var sha256 = SHA256.Create())
            {
                byte[] inputBytes = Encoding.UTF8.GetBytes(rawToken);
                byte[] hashBytes = sha256.ComputeHash(inputBytes);
                tokenHash = Convert.ToBase64String(hashBytes);
            }

            var existingTokens = await _context.PasswordResetTokens
                .Where(prt => prt.UserId == user.Id && !prt.IsUsed)
                .ToListAsync();

            foreach (var token in existingTokens)
            {
                token.IsUsed = true;
            }

            var prt = new PasswordResetToken
            {
                Id = Guid.NewGuid(),
                UserId = user.Id,
                TokenHash = tokenHash,
                IsUsed = false,
                CreatedAt = DateTime.UtcNow,
                ExpiresAt = DateTime.UtcNow.AddMinutes(10)
            };

            _context.PasswordResetTokens.Add(prt);
            await _context.SaveChangesAsync();

            var baseUrl = _config["FrontendUrl"];
            var resetLink = $"{baseUrl}/reset-password?token={Uri.EscapeDataString(rawToken)}&email={Uri.EscapeDataString(email)}";

            await _emailService.SendPasswordResetEmailAsync(user.Email, resetLink);

            _logger.LogInformation("Jelszó-visszaállító e-mail kiküldve. UserId: {UserId}, IP: {IpAddress}", user.Id, ip);
        }

        public async Task<bool> ResetPasswordAsync(string email, string token, ResetPwdDto dto)
        {
            var ip = GetClientIpAddress();
            var user = await _context.AppUsers
                .FirstOrDefaultAsync(u => u.Email == email && u.DeletedAt == null);

            if (user == null)
            {
                _logger.LogWarning("Jelszó-visszaállítás sikertelen: nem létező vagy törölt felhasználó. IP: {IpAddress}", ip);
                return false;
            }

            string hashedToken;
            using (var sha256 = SHA256.Create())
            {
                byte[] inputBytes = Encoding.UTF8.GetBytes(token);
                byte[] hashBytes = sha256.ComputeHash(inputBytes);
                hashedToken = Convert.ToBase64String(hashBytes);
            }

            var validToken = await _context.PasswordResetTokens
                .FirstOrDefaultAsync(t => t.UserId == user.Id && t.TokenHash == hashedToken && !t.IsUsed && t.ExpiresAt > DateTime.UtcNow);

            if (validToken == null)
            {
                _logger.LogWarning("Jelszó-visszaállítás sikertelen: érvénytelen vagy lejárt reset token. UserId: {UserId}, IP: {IpAddress}", user.Id, ip);
                return false;
            }

            var now = DateTime.UtcNow;
            user.UpdatedAt = now;
            user.PasswordHash = BCrypt.Net.BCrypt.EnhancedHashPassword(dto.newPwd, 13);
            ClearFailedAttempts(user);
            validToken.IsUsed = true;

            // Jelszó-visszaállítás után minden korábbi munkamenet érvénytelen (a kérő nincs bejelentkezve).
            foreach (var s in await _context.UserSessions.Where(s => s.UserId == user.Id && !s.IsRevoked).ToListAsync())
            {
                s.IsRevoked = true;
                s.UpdatedAt = now;
            }

            await _context.SaveChangesAsync();
            _sessionValidator.InvalidateUser(user.Id);

            _logger.LogInformation("Felhasználó jelszava sikeresen megváltoztatva (reset). UserId: {UserId}, IP: {IpAddress}", user.Id, ip);

            return true;
        }
    }
}