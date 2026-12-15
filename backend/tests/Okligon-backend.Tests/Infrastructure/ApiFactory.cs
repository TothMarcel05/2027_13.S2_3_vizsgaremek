using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using MySqlConnector;
using Okligon_backend.Services.Email;

namespace Okligon_backend.Tests.Infrastructure;

/// <summary>
/// Teljes alkalmazást indít egy eldobható MySQL adatbázison (tmd_integration_test).
/// Az adatbázist induláskor eldobja, a sémát (adatbázis.sql) és a tesztadatokat (seed.sql)
/// a DatabaseInitializer tölti be (Development környezetben).
/// A MySQL szerver elérhetősége felülírható a TMD_TEST_MYSQL környezeti változóval
/// (pl. "Server=127.0.0.1;user=root;password=mysql;").
/// </summary>
public sealed class ApiFactory : WebApplicationFactory<Program>
{
    public const string TestDatabase = "tmd_integration_test";

    /// <summary>Gyakorlatilag korlátlan, hogy a sok bejelentkezés ne ütközzön a 429-be.</summary>
    public static int AuthPermitLimit { get; set; } = 1_000_000;

    /// <summary>A tesztek során "elküldött" meghívó e-mailek linkjei.</summary>
    public static System.Collections.Concurrent.ConcurrentBag<string> SentInvitationLinks { get; } = new();
    private const string DefaultServer = "Server=127.0.0.1;user=root;password=mysql;";

    private static MySqlConnectionStringBuilder ServerConnection()
    {
        var b = new MySqlConnectionStringBuilder(
            Environment.GetEnvironmentVariable("TMD_TEST_MYSQL") ?? DefaultServer);
        b.Database = string.Empty;
        return b;
    }

    private static void DropDatabase()
    {
        using var conn = new MySqlConnection(ServerConnection().ConnectionString);
        conn.Open();
        using var cmd = conn.CreateCommand();
        cmd.CommandText = $"DROP DATABASE IF EXISTS `{TestDatabase}`;";
        cmd.ExecuteNonQuery();
    }

    public ApiFactory()
    {
        DropDatabase();

        var cs = ServerConnection();
        cs.Database = TestDatabase;
        // A Program.cs a builder létrehozásakor olvassa a connection stringet -> környezeti változóval írjuk felül.
        Environment.SetEnvironmentVariable("ConnectionStrings__DefaultConnection", cs.ConnectionString);

        // A tesztek egy "IP"-ről nagyon sokszor jelentkeznek be: az IP-alapú korlátot gyakorlatilag kikapcsoljuk.
        // (A Program.cs a builder létrehozásakor olvassa a beállítást, ezért itt is környezeti változó kell.)
        Environment.SetEnvironmentVariable("RateLimiting__AuthPermitLimit", AuthPermitLimit.ToString());
        // A tesztek maguk hívják a végleges törlést; az ütemezett futás ne zavarjon bele.
        Environment.SetEnvironmentVariable("Retention__PurgeEnabled", "false");
        // A határidő-emlékeztetőket is a tesztek hívják.
        Environment.SetEnvironmentVariable("Reminders__Enabled", "false");
        // Rövid türelmi idő a refresh token újrahasználat-észlelésnél (a teszt megvárhatja a lejáratát).
        Environment.SetEnvironmentVariable("Security__RefreshReuseGraceSeconds", "2");
    }

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        // Development: ekkor fut le a DatabaseInitializer (séma + seed betöltése).
        builder.UseEnvironment("Development");


        builder.ConfigureTestServices(services =>
        {
            // Nincs valódi SMTP a tesztekben.
            services.RemoveAll<IEmailService>();
            services.AddScoped<IEmailService, NoopEmailService>();
        });
    }

    protected override void Dispose(bool disposing)
    {
        base.Dispose(disposing);
        if (!disposing) return;

        try { DropDatabase(); }
        catch { /* takarítás best-effort */ }
    }

    private sealed class NoopEmailService : IEmailService
    {
        public Task SendPasswordResetEmailAsync(string toEmail, string resetToken) => Task.CompletedTask;
        public Task SendTwoFactorCodeEmailAsync(string email, string code) => Task.CompletedTask;
        public Task SendInvitationEmailAsync(string toEmail, string inviterName, string targetName, string inviteLink)
        {
            SentInvitationLinks.Add(inviteLink);
            return Task.CompletedTask;
        }
    }
}
