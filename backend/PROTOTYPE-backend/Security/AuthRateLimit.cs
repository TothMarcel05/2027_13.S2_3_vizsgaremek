using System.Threading.RateLimiting;
using Microsoft.AspNetCore.RateLimiting;

namespace PROTOTYPE_backend.Security;

/// <summary>
/// IP-alapú korlát az érzékeny hitelesítési végpontokra (bejelentkezés, regisztráció, 2FA, jelszó-visszaállítás).
/// A fiókszintű zárolást (10 sikertelen próbálkozás -> 15 perc) az AuthService végzi.
/// A korlát a "RateLimiting:AuthPermitLimit" / "RateLimiting:AuthWindowSeconds" beállításokkal hangolható.
/// </summary>
public static class AuthRateLimit
{
    public const string Policy = "auth-sensitive";

    public static void AddAuthRateLimit(this RateLimiterOptions options, IConfiguration config)
    {
        var permitLimit = config.GetValue("RateLimiting:AuthPermitLimit", 5);
        var window = TimeSpan.FromSeconds(config.GetValue("RateLimiting:AuthWindowSeconds", 60));

        options.AddPolicy(Policy, httpContext =>
            RateLimitPartition.GetFixedWindowLimiter(
                partitionKey: httpContext.Connection.RemoteIpAddress?.ToString() ?? "unknown",
                factory: _ => new FixedWindowRateLimiterOptions
                {
                    PermitLimit = permitLimit,
                    Window = window,
                    QueueLimit = 0
                }));
    }
}
