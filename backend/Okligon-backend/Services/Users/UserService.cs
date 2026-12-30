using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using Okligon_backend.Data;
using Okligon_backend.DTOs.Users;
using Okligon_backend.Services.Auth;

namespace Okligon_backend.Services.Users
{
    public class UserService : IUserService
    {
        private readonly AppDbContext _context;
        private readonly ILogger<UserService> _logger;
        private readonly ISessionValidator _sessionValidator;
        private readonly IAuthService _authService;

        public UserService(AppDbContext context, ILogger<UserService> logger, ISessionValidator sessionValidator,
            IAuthService authService)
        {
            _authService = authService;
            _context = context;
            _logger = logger;
            _sessionValidator = sessionValidator;
        }

        // 1. SAJÁT PROFIL LEKÉRDEZÉSE
        public async Task<UserResponseDto?> GetUserProfileAsync(Guid userId)
        {
            var user = await _context.AppUsers
                .FirstOrDefaultAsync(u => u.Id == userId && u.DeletedAt == null && u.IsActive == true);

            if (user == null)
            {
                _logger.LogWarning("Saját profil lekérdezése sikertelen: a felhasználó nem található vagy törölt. UserId: {UserId}", userId);
                return null;
            }

            return new UserResponseDto(
                user.Id,
                user.Name,
                user.Email,
                user.AvatarUrl,
                user.CreatedAt,
                user.UpdatedAt,
                user.GlobalRole,
                user.Is2faEnabled,
                user.TwoFactorType,
                user.Bio
            );
        }

        // 2. PROFIL MÓDOSÍTÁSA
        public async Task<UserModfiyResponseDto?> UpdateUserProfileAsync(Guid userId, UserModifyRequestDto dto)
        {
            var user = await _context.AppUsers
                .FirstOrDefaultAsync(u => u.Id == userId && u.DeletedAt == null && u.IsActive == true);

            if (user == null)
            {
                _logger.LogWarning("Profil módosítása sikertelen: a felhasználó nem található vagy törölt. UserId: {UserId}", userId);
                return null;
            }

            user.Name = dto.Name;
            user.AvatarUrl = NormalizeAvatarUrl(userId, dto.AvatarURL);
            if (dto.Bio != null)
                user.Bio = string.IsNullOrWhiteSpace(dto.Bio) ? null : dto.Bio.Trim();
            user.UpdatedAt = DateTime.UtcNow;

            await _context.SaveChangesAsync();

            _logger.LogInformation("Felhasználói profil módosítva. UserId: {UserId}", user.Id);

            return new UserModfiyResponseDto(
                user.Id,
                user.Name,
                user.Email,
                user.AvatarUrl,
                user.UpdatedAt.Value,
                user.Bio
            );
        }

        // 3. JELSZÓ VÁLTOZTATÁS
        /// <summary>
        /// Profilkép cím: üres -> nincs kép; csak https:// abszolút cím, vagy a felhasználó saját
        /// feltöltött képének útvonala fogadható el (javascript:, data:, http: stb. nem).
        /// </summary>
        internal static string? NormalizeAvatarUrl(Guid userId, string? raw)
        {
            if (string.IsNullOrWhiteSpace(raw)) return null;
            var value = raw.Trim();

            // Saját feltöltött kép: pontosan a saját cím, legfeljebb egy ?v=<szám> verzióval.
            var own = OwnAvatarPath(userId);
            if (value.StartsWith(own, StringComparison.OrdinalIgnoreCase))
            {
                var rest = value[own.Length..];
                if (rest.Length == 0 || System.Text.RegularExpressions.Regex.IsMatch(rest, @"^\?v=\d{1,20}$")) return value;
                throw new ArgumentException("Érvénytelen profilkép-cím.");
            }

            if (Uri.TryCreate(value, UriKind.Absolute, out var uri) && uri.Scheme == Uri.UriSchemeHttps && !string.IsNullOrEmpty(uri.Host))
                return uri.ToString();

            throw new ArgumentException("A profilkép címe csak https:// kezdetű lehet.");
        }

        internal static string OwnAvatarPath(Guid userId) => $"/api/users/{userId}/avatar";

        public async Task<bool> ChangePasswordAsync(Guid userId, ChangePasswordRequestDto dto, Guid? currentSessionId = null)
        {
            var user = await _context.AppUsers
                .FirstOrDefaultAsync(u => u.Id == userId && u.DeletedAt == null && u.IsActive == true);

            if (user == null)
            {
                _logger.LogWarning("Jelszóváltoztatás sikertelen: a felhasználó nem található, törölt vagy felfüggesztett. UserId: {UserId}", userId);
                return false;
            }

            bool isCurrentPasswordValid = await _authService.CheckPasswordAsync(user, dto.CurrentPassword);
            if (!isCurrentPasswordValid)
            {
                _logger.LogWarning("Jelszóváltoztatás elutasítva: hibás jelenlegi jelszó. UserId: {UserId}", userId);
                return false;
            }

            var now = DateTime.UtcNow;
            user.PasswordHash = BCrypt.Net.BCrypt.EnhancedHashPassword(dto.NewPassword, 13);
            user.UpdatedAt = now;

            // A többi eszközön nyitott munkamenet lezárul; a hívó saját munkamenete megmarad.
            var others = await _context.UserSessions
                .Where(s => s.UserId == userId && !s.IsRevoked && s.Id != currentSessionId)
                .ToListAsync();
            foreach (var s in others)
            {
                s.IsRevoked = true;
                s.UpdatedAt = now;
            }

            await _context.SaveChangesAsync();
            _sessionValidator.InvalidateUser(userId);

            _logger.LogInformation("Felhasználó jelszava sikeresen módosítva, {Count} másik munkamenet lezárva. UserId: {UserId}", others.Count, userId);

            return true;
        }

        // 4. SOFT-DELETE (FIÓK TÖRLÉSE)
        public async Task<UserDeleteResponseDto?> DeleteUserAccountAsync(Guid userId)
        {
            var user = await _context.AppUsers
                .FirstOrDefaultAsync(u => u.Id == userId && u.DeletedAt == null && u.IsActive == true);

            if (user == null)
            {
                _logger.LogWarning("Fióktörlés sikertelen: a felhasználó nem található vagy már törölve van. UserId: {UserId}", userId);
                return null;
            }

            // Saját (nem törölt) munkaterület tulajdonosa nem törölheti a fiókját: előbb át kell adnia vagy törölnie kell.
            var ownedWorkspaces = await _context.Workspaces
                .Where(w => w.OwnerId == userId && w.DeletedAt == null)
                .Select(w => w.Name)
                .ToListAsync();
            if (ownedWorkspaces.Count > 0)
            {
                _logger.LogWarning("Fióktörlés elutasítva: a felhasználó {Count} munkaterület tulajdonosa. UserId: {UserId}", ownedWorkspaces.Count, userId);
                throw new InvalidOperationException(
                    $"A fiók nem törölhető, amíg munkaterület tulajdonosa vagy ({string.Join(", ", ownedWorkspaces)}). Add át a tulajdonjogot vagy töröld a munkaterületet!");
            }

            var deletedTime = DateTime.UtcNow;
            user.DeletedAt = deletedTime;

            foreach (var s in await _context.UserSessions.Where(s => s.UserId == userId && !s.IsRevoked).ToListAsync())
            {
                s.IsRevoked = true;
                s.UpdatedAt = deletedTime;
            }

            await _context.SaveChangesAsync();
            _sessionValidator.InvalidateUser(userId);

            _logger.LogWarning("Felhasználói fiók törölve (soft delete). UserId: {UserId}, DeletedAt: {DeletedAt}", user.Id, deletedTime);

            return new UserDeleteResponseDto(
                user.Id,
                deletedTime
            );
        }

        // SAJÁT MUNKAMENETEK ("Aktív eszközök")
        public async Task<List<MySessionDto>> GetMySessionsAsync(Guid userId, Guid? currentSessionId)
        {
            var now = DateTime.UtcNow;
            return await _context.UserSessions
                .AsNoTracking()
                .Where(s => s.UserId == userId && !s.IsRevoked && s.ExpiresAt > now)
                .OrderByDescending(s => s.UpdatedAt ?? s.CreatedAt)
                .ThenBy(s => s.Id)
                .Select(s => new MySessionDto(s.Id, s.DeviceInfo, s.IpAddress, s.CreatedAt, s.UpdatedAt ?? s.CreatedAt, s.ExpiresAt, s.Id == currentSessionId))
                .ToListAsync();
        }

        /// <summary>Egy saját munkamenet lezárása. Más felhasználó munkamenetére 404 (nem áruljuk el, hogy létezik).</summary>
        public async Task RevokeMySessionAsync(Guid userId, Guid sessionId)
        {
            var session = await _context.UserSessions.FirstOrDefaultAsync(s => s.Id == sessionId && s.UserId == userId)
                ?? throw new KeyNotFoundException("A munkamenet nem található.");
            if (session.IsRevoked) return;

            session.IsRevoked = true;
            session.UpdatedAt = DateTime.UtcNow;
            await _context.SaveChangesAsync();
            _sessionValidator.InvalidateUser(userId);
            _logger.LogInformation("Saját munkamenet lezárva. UserId: {UserId}, SessionId: {SessionId}", userId, sessionId);
        }

        /// <summary>Minden más eszköz kijelentkeztetése; a hívó munkamenete megmarad.</summary>
        public async Task<int> RevokeOtherSessionsAsync(Guid userId, Guid? currentSessionId)
        {
            var affected = await _context.UserSessions
                .Where(s => s.UserId == userId && !s.IsRevoked && s.Id != currentSessionId)
                .ExecuteUpdateAsync(s => s
                    .SetProperty(x => x.IsRevoked, true)
                    .SetProperty(x => x.UpdatedAt, DateTime.UtcNow));
            _sessionValidator.InvalidateUser(userId);
            _logger.LogInformation("Többi saját munkamenet lezárva. UserId: {UserId}, Lezárt: {Count}", userId, affected);
            return affected;
        }

        // 5. CSAPATTAG EGYEDI NYILVÁNOS PROFILJA
        /// <summary>A két felhasználó tagja-e legalább egy közös, nem törölt munkaterületnek.</summary>
        private IQueryable<Guid> SharedWorkspaceUserIds(Guid callerId) =>
            _context.WorkspaceMembers
                .Where(m => m.Workspace.DeletedAt == null
                    && _context.WorkspaceMembers.Any(me => me.UserId == callerId && me.WorkspaceId == m.WorkspaceId))
                .Select(m => m.UserId);

        public async Task<UserPublicDto?> GetPublicProfileByIdAsync(Guid targetUserId, Guid callerId, bool isSystemAdmin)
        {
            var showEmail = isSystemAdmin || targetUserId == callerId
                || await SharedWorkspaceUserIds(callerId).AnyAsync(id => id == targetUserId);

            var profile = await _context.AppUsers
                .AsNoTracking()
                .Where(u => u.Id == targetUserId && u.DeletedAt == null && u.IsActive == true)
                .Select(u => new UserPublicDto(
                    u.Id,
                    u.Name,
                    showEmail ? u.Email : null,
                    u.AvatarUrl,
                    u.Bio
                ))
                .FirstOrDefaultAsync();

            if (profile == null)
            {
                _logger.LogDebug("Nyilvános profil lekérdezése: nem található felhasználó. TargetUserId: {TargetUserId}", targetUserId);
            }

            return profile;
        }

        // 6. CSAPATTAGOK KERESÉSE (PROJEKT Hozzárendeléshez / Név vagy Email alapján)
        // A keresés csak a hívóval közös munkaterület tagjai között fut (rendszeradmin mindenkit lát),
        // így a rendszer felhasználói és e-mail címei nem listázhatók ki.
        public async Task<IEnumerable<UserPublicDto>> SearchUsersAsync(string searchTerm, Guid callerId, bool isSystemAdmin)
        {
            var query = searchTerm.ToLower().Trim();

            var users = _context.AppUsers
                .AsNoTracking()
                .Where(u => u.DeletedAt == null
                    && u.IsActive == true
                    && (u.Name.ToLower().Contains(query) || u.Email.ToLower().Contains(query)));

            if (!isSystemAdmin)
            {
                var shared = SharedWorkspaceUserIds(callerId);
                users = users.Where(u => shared.Contains(u.Id));
            }

            return await users
                .OrderBy(u => u.Name)
                .ThenBy(u => u.Id)
                .Take(20) // Teljesítmény védelmében maximum 20 találat
                .Select(u => new UserPublicDto(
                    u.Id,
                    u.Name,
                    u.Email,
                    u.AvatarUrl,
                    u.Bio
                ))
                .ToListAsync();
        }
    }
}