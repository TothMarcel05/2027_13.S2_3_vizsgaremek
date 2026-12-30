using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using MySqlConnector;
using Okligon_backend.Data;
using Okligon_backend.Tests.Infrastructure;
using Xunit;

namespace Okligon_backend.Tests;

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
        Assert.Equal(16, upgraded.Count); // 15 seedelt projekt + a teszt saját projektje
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
    private async Task<object?> ScalarAsync(string sql)
    {
        await using var conn = new MySqlConnection(_connectionString);
        await conn.OpenAsync();
        await using var cmd = new MySqlCommand(sql, conn);
        return await cmd.ExecuteScalarAsync();
    }

    [Fact]
    public async Task MissingAuthHardeningColumns_AreAdded_AndLoginStateReadsAgain()
    {
        await ExecuteAsync(@"DROP INDEX idx_session_prev_hash ON user_session;
            ALTER TABLE user_session DROP COLUMN previous_token_hash;
            ALTER TABLE app_user DROP COLUMN failed_login_count, DROP COLUMN lockout_until;");

        await RunInitializerAsync();

        using var scope = _services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var users = await db.AppUsers.AsNoTracking().ToListAsync();
        Assert.NotEmpty(users);
        Assert.All(users, u => { Assert.Equal(0, u.FailedLoginCount); Assert.Null(u.LockoutUntil); });
        _ = await db.UserSessions.AsNoTracking().Select(s => s.PreviousTokenHash).ToListAsync();

        // A következő indulás már nem módosít semmit.
        await RunInitializerAsync();
    }

    [Fact]
    public async Task OldActivityLogAndLabelTables_AreUpgraded_KeepingTheHistory()
    {
        // A címketáblák és a project_id előtti napló, ahol a feladat törlése a naplót is törölte.
        await ExecuteAsync(@"CREATE TABLE project_label (id CHAR(36) PRIMARY KEY, name VARCHAR(50) NOT NULL);
            CREATE TABLE storage_node_label (node_id CHAR(36) NOT NULL, label VARCHAR(50) NOT NULL);
            CREATE INDEX fk_comment_task ON project_comment(task_id);
            DROP INDEX idx_comment_task_time ON project_comment;
            ALTER TABLE project_activity_log DROP FOREIGN KEY fk_act_project;
            DROP INDEX idx_activity_project_time ON project_activity_log;
            ALTER TABLE project_activity_log DROP COLUMN project_id;
            ALTER TABLE project_activity_log DROP FOREIGN KEY fk_act_task;
            ALTER TABLE project_activity_log ADD CONSTRAINT fk_act_task FOREIGN KEY (task_id) REFERENCES project_task(id) ON DELETE CASCADE;");
        var taskBound = Convert.ToInt64(await ScalarAsync("SELECT COUNT(*) FROM project_activity_log WHERE task_id IS NOT NULL;"));
        Assert.True(taskBound > 0, "A seedben nincs feladathoz kötött naplóbejegyzés.");

        await RunInitializerAsync();

        Assert.Equal(0L, Convert.ToInt64(await ScalarAsync(
            "SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN ('project_label', 'project_task_label', 'storage_node_label');")));
        Assert.Equal(0L, Convert.ToInt64(await ScalarAsync(
            "SELECT COUNT(*) FROM project_activity_log WHERE task_id IS NOT NULL AND project_id IS NULL;")));
        Assert.Equal("SET NULL", await ScalarAsync(
            "SELECT DELETE_RULE FROM information_schema.REFERENTIAL_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND CONSTRAINT_NAME = 'fk_act_task';"));

        using (var scope = _services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            Assert.Equal(taskBound, await db.ProjectActivityLogs.LongCountAsync(a => a.ProjectId != null));
        }

        await RunInitializerAsync();
    }

    [Fact]
    public async Task MissingTaskVersionColumn_IsAdded_AndExistingTasksStartAtOne()
    {
        await ExecuteAsync("ALTER TABLE project_task DROP COLUMN version;");

        await RunInitializerAsync();

        using var scope = _services.CreateScope();
        var tasks = await scope.ServiceProvider.GetRequiredService<AppDbContext>().ProjectTasks.AsNoTracking().ToListAsync();
        Assert.NotEmpty(tasks);
        Assert.All(tasks, t => Assert.Equal(1, t.Version));

        await RunInitializerAsync();
    }
}
