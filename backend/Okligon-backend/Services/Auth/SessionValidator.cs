// KM

using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;
using Okligon_backend.Data;
using System.Collections.Concurrent;

namespace Okligon_backend.Services.Auth
{
    /// <summary>
    /// Kérésenkénti munkamenet-ellenőrzés a hozzáférési tokenhez: a "sid" claim munkamenete nem lehet
    /// visszavont vagy lejárt, a felhasználó pedig nem lehet felfüggesztett vagy törölt.
    /// Az eredmény rövid ideig (alapból 15 mp) memóriában tárolódik, a visszavonást végző műveletek
    /// pedig azonnal érvénytelenítik a gyorsítótárat.
    /// </summary>
    public interface ISessionValidator
    {
        /// <param name="globalRole">Ha meg van adva (a token szerepkör-claimje), a felhasználó jelenlegi globális szerepkörének egyeznie kell vele.</param>
        Task<bool> IsActiveAsync(Guid userId, Guid sessionId, string? globalRole = null);

        /// <summary>A felhasználó összes gyorsítótárazott munkamenet-ellenőrzését eldobja (visszavonás után hívandó).</summary>
        void InvalidateUser(Guid userId);
    }

    public class SessionValidator : ISessionValidator
    {
        private readonly IServiceScopeFactory _scopeFactory;
        private readonly IMemoryCache _cache;
        private readonly TimeSpan _ttl;

        // Felhasználónként egy lemondási token: ennek megszakítása kiüríti a felhasználó összes bejegyzését.
        private readonly ConcurrentDictionary<Guid, CancellationTokenSource> _userTokens = new();

        public SessionValidator(IServiceScopeFactory scopeFactory, IMemoryCache cache, IConfiguration config)
        {
            _scopeFactory = scopeFactory;
            _cache = cache;
            _ttl = TimeSpan.FromSeconds(Math.Max(0, config.GetValue("Security:SessionCacheSeconds", 15)));
        }

        public async Task<bool> IsActiveAsync(Guid userId, Guid sessionId, string? globalRole = null)
        {
            var key = $"session:{userId}:{sessionId}:{globalRole}";
            if (_cache.TryGetValue(key, out bool cached)) return cached;

            // Az érvénytelenítési token a lekérdezés ELŐTT készül: egy közben érkező visszavonás így a most
            // eltárolt (esetleg már elavult) eredményt is kiüríti.
            var userToken = _userTokens.GetOrAdd(userId, _ => new CancellationTokenSource());

            using var scope = _scopeFactory.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var now = DateTime.UtcNow;

            var currentRole = await db.UserSessions
                .AsNoTracking()
                .Where(s => s.Id == sessionId
                            && s.UserId == userId
                            && !s.IsRevoked
                            && s.ExpiresAt > now
                            && s.User.IsActive != false
                            && s.User.DeletedAt == null)
                .Select(s => (sbyte?)s.User.GlobalRole)
                .FirstOrDefaultAsync();
            var active = currentRole != null && (globalRole == null || globalRole == currentRole.Value.ToString());

            if (_ttl > TimeSpan.Zero && !userToken.IsCancellationRequested)
            {
                _cache.Set(key, active, new MemoryCacheEntryOptions()
                    .SetAbsoluteExpiration(_ttl)
                    .AddExpirationToken(new Microsoft.Extensions.Primitives.CancellationChangeToken(userToken.Token)));
            }

            return active;
        }

        public void InvalidateUser(Guid userId)
        {
            if (_userTokens.TryRemove(userId, out var cts))
            {
                cts.Cancel();   // nem Dispose-oljuk: egy párhuzamos IsActiveAsync még hivatkozhat a tokenjére
            }
        }
    }
}
