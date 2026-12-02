using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using MySqlConnector;
using PROTOTYPE_backend.Data;
using PROTOTYPE_backend.Tests.Infrastructure;
using Xunit;

namespace PROTOTYPE_backend.Tests;

/// <summary>
/// A project.code / project.color előtti sémájú, adatokkal teli adatbázist az induláskori
/// inicializálónak adatvesztés nélkül kell frissítenie, különben a projekt- és chatvégpontok 500-at adnak.
/// </summary>
[Collection(ApiCollection.Name)]
public class DatabaseUpgradeTests : IAsyncLifetime
{
    private const string Database = "tmd_upgrade_test";
    private const string OwnProject = "aaaaaaaa-0000-4000-8000-000000000001";
    private const string SeedProject = "05000000-0000-4000-8000-000000000002";

    private const string DropVisual =
        "ALTER TABLE project DROP CHECK chk_project_code, DROP CHECK chk_project_color, DROP COLUMN code, DROP COLUMN color;";

    private readonly ApiFactory _factory;
    private readonly string _connectionString;
    private ServiceProvider _services = null!;

    public DatabaseUpgradeTests(ApiFactory factory)
    {
        _factory = factory;
        var main = factory.Services.GetRequiredService<Microsoft.Extensions.Configuration.IConfiguration>()
            .GetSection("ConnectionStrings")["DefaultConnection"]!;
        _connectionString = new MySqlConnectionStringBuilder(main) { Database = Database }.ConnectionString;
    }

    public async Task InitializeAsync()
    {
        await ExecuteOnServerAsync($"DROP DATABASE IF EXISTS `{Database}`;");
        _services = new ServiceCollection()
            .AddLogging()
            .AddDbContext<AppDbContext>(o => o.UseMySql(_connectionString, new MySqlServerVersion(new Version(8, 0, 36))))
            .BuildServiceProvider();

        // Teljes, aktuális adatbázis seeddel; a tesztek ebből állítják elő a régi állapotot
        await RunInitializerAsync();
        await ExecuteAsync($@"INSERT INTO project (id, workspace_id, name, code, updated_at)
            VALUES ('{OwnProject}', '02000000-0000-4000-8000-000000000001', 'Saját projekt', 'OWN01', '2026-01-01 10:00:00');");
    }

    public async Task DisposeAsync()
    {
        await _services.DisposeAsync();
        await ExecuteOnServerAsync($"DROP DATABASE IF EXISTS `{Database}`;");
    }

    private async Task RunInitializerAsync()
    {
        using var scope = _services.CreateScope();
        await DatabaseInitializer.InitializeAsync(scope.ServiceProvider, _factory.Services.GetRequiredService<IHostEnvironment>());
    }

    private async Task ExecuteOnServerAsync(string sql)
    {
        var server = new MySqlConnectionStringBuilder(_connectionString) { Database = string.Empty };
        await using var conn = new MySqlConnection(server.ConnectionString);
        await conn.OpenAsync();
        await using var cmd = new MySqlCommand(sql, conn);
        await cmd.ExecuteNonQueryAsync();
    }

    private async Task ExecuteAsync(string sql)
    {
        await using var conn = new MySqlConnection(_connectionString);
        await conn.OpenAsync();
        await using var cmd = new MySqlCommand(sql, conn);
        await cmd.ExecuteNonQueryAsync();
    }

    private async Task<Dictionary<string, (string Code, string Color, DateTime? UpdatedAt)>> ReadProjectsAsync()
    {
        using var scope = _services.CreateScope();
        // Az EF-en keresztül olvasunk: pontosan ez a lekérdezés bukott el a régi sémán
        return await scope.ServiceProvider.GetRequiredService<AppDbContext>().Projects.AsNoTracking()
            .ToDictionaryAsync(p => p.Id.ToString(), p => (p.Code, p.Color, p.UpdatedAt));
    }

    [Fact]
    public async Task OldSchema_IsUpgraded_KeepingTheData_AndTheNextStartChangesNothing()
    {
        await ExecuteAsync(DropVisual);
        await Assert.ThrowsAsync<MySqlException>(ReadProjectsAsync);

        await RunInitializerAsync();

        var upgraded = await ReadProjectsAsync();
        Assert.Equal(10, upgraded.Count);
        Assert.Equal(("MOBV2", "#5C8A72"), (upgraded[SeedProject].Code, upgraded[SeedProject].Color));
        Assert.Matches("^[A-Z0-9]{5}$", upgraded[OwnProject].Code);
        Assert.Equal("#C87D55", upgraded[OwnProject].Color);
        Assert.Equal(new DateTime(2026, 1, 1, 10, 0, 0), upgraded[OwnProject].UpdatedAt);
        await Assert.ThrowsAsync<MySqlException>(() => ExecuteAsync($"UPDATE project SET code = 'AB' WHERE id = '{OwnProject}';"));

        await RunInitializerAsync();
        Assert.Equal(upgraded, await ReadProjectsAsync());
    }

    [Fact]
    public async Task MissingChatReadColumn_IsAdded_AndExistingHistoryCountsAsRead()
    {
        await ExecuteAsync("ALTER TABLE chat_room_member DROP COLUMN last_read_at;");

        await RunInitializerAsync();

        using var scope = _services.CreateScope();
        var members = await scope.ServiceProvider.GetRequiredService<AppDbContext>().ChatRoomMembers.AsNoTracking().ToListAsync();
        Assert.NotEmpty(members);
        Assert.All(members, m => Assert.NotNull(m.LastReadAt));
    }

    [Fact]
    public async Task HalfFinishedUpgrade_IsCompleted_WithoutOverwritingValidValues()
    {
        await ExecuteAsync(DropVisual);
        await ExecuteAsync($@"ALTER TABLE project ADD COLUMN code CHAR(5) NULL AFTER name;
            UPDATE project SET code = 'KEEP1' WHERE id = '{OwnProject}';");

        await RunInitializerAsync();

        var upgraded = await ReadProjectsAsync();
        Assert.Equal("KEEP1", upgraded[OwnProject].Code);
        Assert.Equal("MOBV2", upgraded[SeedProject].Code);
        Assert.Equal("#5C8A72", upgraded[SeedProject].Color);
    }
}
