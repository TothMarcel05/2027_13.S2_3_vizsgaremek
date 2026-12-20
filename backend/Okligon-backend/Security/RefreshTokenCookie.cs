namespace Okligon_backend.Security
{
    /// <summary>
    /// A refresh token HttpOnly sütiben utazik, így a böngészőben futó szkript nem tudja kiolvasni.
    /// A süti csak az /api/auth útvonalakra megy el (refresh, logout), SameSite=Lax mellett.
    /// </summary>
    public static class RefreshTokenCookie
    {
        public const string Name = "refresh_token";
        public const string Path = "/api/auth";
        public const int LifetimeDays = 7;   // egyezik a munkamenet lejáratával (AuthService)

        private static CookieOptions Options(HttpContext http, IHostEnvironment env, DateTimeOffset? expires) => new()
        {
            HttpOnly = true,
            // Productionben mindig Secure; fejlesztésben csak HTTPS kérésnél, hogy a helyi HTTP is működjön.
            Secure = !env.IsDevelopment() || http.Request.IsHttps,
            SameSite = SameSiteMode.Lax,
            Path = Path,
            IsEssential = true,
            Expires = expires,
        };

        public static void Set(HttpContext http, IHostEnvironment env, string refreshToken) =>
            http.Response.Cookies.Append(Name, refreshToken,
                Options(http, env, DateTimeOffset.UtcNow.AddDays(LifetimeDays)));

        public static void Clear(HttpContext http, IHostEnvironment env) =>
            http.Response.Cookies.Delete(Name, Options(http, env, null));

        /// <summary>Elsődlegesen a sütiből olvas; a kérés törzsében küldött érték csak visszamenőleges kompatibilitás (nem böngészős kliensek, tesztek).</summary>
        public static string? Read(HttpContext http, string? fromBody) =>
            http.Request.Cookies.TryGetValue(Name, out var cookie) && !string.IsNullOrWhiteSpace(cookie)
                ? cookie
                : fromBody;
    }
}
