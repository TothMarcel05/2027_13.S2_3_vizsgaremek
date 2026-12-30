using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;
using MySqlConnector;

namespace Okligon_backend.Data;

/// <summary>
/// Fejlesztői környezetben létrehozza az adatbázist és betölti a sémát / tesztadatokat,
/// ha az adatbázis még nem létezik vagy üres. A meglévő, elavult sémát a frissítő szkripttel
/// kiegészíti (új oszlopok). Meglévő adatot soha nem töröl
/// (a DROP DATABASE / CREATE DATABASE / USE sorokat kihagyja a szkriptekből).
/// </summary>
public static class DatabaseInitializer
{
    private const string SchemaFile = "adatbázis.sql";
    private const string SeedFile = "seed.sql";
    private const string ProjectVisualMigrationFile = "migrations/migration_project_code_color.sql";
    private const string RoleWorkspaceMigrationFile = "migrations/migration_role_workspace.sql";
    private const string UserBioMigrationFile = "migrations/migration_user_bio.sql";
    private const string ChatReadMigrationFile = "migrations/migration_chat_last_read.sql";
    private const string AuthHardeningMigrationFile = "migrations/migration_auth_hardening.sql";
    private const string CollaborationMigrationFile = "migrations/migration_collaboration.sql";
    private const string TermsMigrationFile = "migrations/migration_terms.sql";
    private const string ChatMuteMigrationFile = "migrations/migration_chat_mute.sql";
    private const string NotificationMigrationFile = "migrations/migration_notifications.sql";
    private const string TaskFilesMigrationFile = "migrations/migration_task_files.sql";
    private const string TaskVersionMigrationFile = "migrations/migration_task_version.sql";

    public static async Task InitializeAsync(IServiceProvider services, IHostEnvironment env)
    {
        var logger = services.GetRequiredService<ILoggerFactory>().CreateLogger("DatabaseInitializer");
        var context = services.GetRequiredService<AppDbContext>();

        var connectionString = context.Database.GetConnectionString();
        if (string.IsNullOrWhiteSpace(connectionString))
        {
            logger.LogWarning("Adatbázis inicializálás kihagyva: nincs connection string.");
            return;
        }

        var builder = new MySqlConnectionStringBuilder(connectionString);
        var dbName = builder.Database;
        if (string.IsNullOrWhiteSpace(dbName))
        {
            logger.LogWarning("Adatbázis inicializálás kihagyva: a connection string nem tartalmaz adatbázisnevet.");
            return;
        }

        var databaseDir = FindDatabaseDirectory(env.ContentRootPath);

        // 1. Adatbázis létrehozása, ha nem létezik (IF NOT EXISTS: meglévőt nem érint)
        var serverBuilder = new MySqlConnectionStringBuilder(connectionString) { Database = string.Empty };
        await using (var serverConn = new MySqlConnection(serverBuilder.ConnectionString))
        {
            await serverConn.OpenAsync();
            await using var cmd = serverConn.CreateCommand();
            cmd.CommandText = $"CREATE DATABASE IF NOT EXISTS `{dbName.Replace("`", "``")}` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;";
            await cmd.ExecuteNonQueryAsync();
        }

        // AllowUserVariables: a szkriptekben szereplő @ jelek ne legyenek paraméterként értelmezve
        var dbBuilder = new MySqlConnectionStringBuilder(connectionString) { AllowUserVariables = true };
        await using var conn = new MySqlConnection(dbBuilder.ConnectionString);
        await conn.OpenAsync();

        // 2. Séma betöltése csak akkor, ha az adatbázisban még nincs egyetlen tábla sem
        if (await ScalarAsync(conn, "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE();") == 0)
        {
            if (databaseDir == null)
            {
                logger.LogWarning("Az adatbázis üres, de a 'database' mappa nem található – a séma nem töltődött be.");
                return;
            }

            logger.LogInformation("Üres adatbázis: séma létrehozása ({File}).", SchemaFile);
            await RunScriptAsync(conn, Path.Combine(databaseDir, SchemaFile));
        }

        // 3. Régebbi séma kiegészítése. A seed előtt fut, mert a seed.sql már az új oszlopokra épít.
        //    Hiányzó oszlopokkal minden projekt- és chatlekérdezés 500-as hibát adna.
        if (await ProjectVisualIsOutdatedAsync(conn))
        {
            if (databaseDir == null)
                throw new InvalidOperationException($"A project tábla elavult, és a '{ProjectVisualMigrationFile}' fájlt tartalmazó 'database' mappa nem található.");

            logger.LogWarning("Elavult project tábla (code / color): frissítés ({File}).", ProjectVisualMigrationFile);
            await RunScriptAsync(conn, Path.Combine(databaseDir, ProjectVisualMigrationFile));
            logger.LogInformation("A project tábla frissítése elkészült.");
        }

        // 3/b. Munkaterület-specifikus szerepkörök: app_role.workspace_id oszlop pótlása
        if (await RoleWorkspaceIsOutdatedAsync(conn))
        {
            if (databaseDir == null)
                throw new InvalidOperationException($"Az app_role tábla elavult, és a '{RoleWorkspaceMigrationFile}' fájlt tartalmazó 'database' mappa nem található.");

            logger.LogWarning("Elavult app_role tábla (workspace_id): frissítés ({File}).", RoleWorkspaceMigrationFile);
            await RunScriptAsync(conn, Path.Combine(databaseDir, RoleWorkspaceMigrationFile));
        }

        // 3/c. Felhasználói bemutatkozás: app_user.bio oszlop pótlása
        if (await UserBioIsOutdatedAsync(conn))
        {
            if (databaseDir == null)
                throw new InvalidOperationException($"Az app_user tábla elavult, és a '{UserBioMigrationFile}' fájlt tartalmazó 'database' mappa nem található.");

            logger.LogWarning("Elavult app_user tábla (bio): frissítés ({File}).", UserBioMigrationFile);
            await RunScriptAsync(conn, Path.Combine(databaseDir, UserBioMigrationFile));
        }

        // 3/d. Chat olvasottság: chat_room_member.last_read_at oszlop pótlása.
        //      A seed után nem futhatna: ott a NULL érték jelenti az olvasatlan állapotot.
        if (await ChatReadStateIsOutdatedAsync(conn))
        {
            if (databaseDir == null)
                throw new InvalidOperationException($"A chat_room_member tábla elavult, és a '{ChatReadMigrationFile}' fájlt tartalmazó 'database' mappa nem található.");

            logger.LogWarning("Elavult chat_room_member tábla (last_read_at): frissítés ({File}).", ChatReadMigrationFile);
            await RunScriptAsync(conn, Path.Combine(databaseDir, ChatReadMigrationFile));
        }

        // 3/e. Hitelesítés megerősítése: fiókzárolás és refresh token újrahasználat-észlelés oszlopai
        if (await ColumnMissingAsync(conn, "user_session", "previous_token_hash"))
        {
            if (databaseDir == null)
                throw new InvalidOperationException($"A user_session tábla elavult, és a '{AuthHardeningMigrationFile}' fájlt tartalmazó 'database' mappa nem található.");

            logger.LogWarning("Elavult app_user / user_session tábla (zárolás, token-újrahasználat): frissítés ({File}).", AuthHardeningMigrationFile);
            await RunScriptAsync(conn, Path.Combine(databaseDir, AuthHardeningMigrationFile));
        }

        // 3/f. Feladatkommentek és tevékenységnapló: project_activity_log.project_id, a címketáblák megszűnése
        if (await ColumnMissingAsync(conn, "project_activity_log", "project_id"))
        {
            if (databaseDir == null)
                throw new InvalidOperationException($"A project_activity_log tábla elavult, és a '{CollaborationMigrationFile}' fájlt tartalmazó 'database' mappa nem található.");

            logger.LogWarning("Elavult project_activity_log tábla (project_id) és címketáblák: frissítés ({File}).", CollaborationMigrationFile);
            await RunScriptAsync(conn, Path.Combine(databaseDir, CollaborationMigrationFile));
        }

        // 3/g. ÁSZF elfogadás oszlopai, szobanémítás, határidő-emlékeztetők és az értesítésküldési jogosultság
        if (await ColumnMissingAsync(conn, "app_user", "terms_accepted_at"))
            await RunMigrationAsync(conn, databaseDir, TermsMigrationFile, logger);
        if (await ColumnMissingAsync(conn, "chat_room_member", "is_muted"))
            await RunMigrationAsync(conn, databaseDir, ChatMuteMigrationFile, logger);
        if (await TableMissingAsync(conn, "notification_reminder"))
            await RunMigrationAsync(conn, databaseDir, NotificationMigrationFile, logger);
        if (await ColumnMissingAsync(conn, "storage_node", "task_id"))
            await RunMigrationAsync(conn, databaseDir, TaskFilesMigrationFile, logger);
        if (await ColumnMissingAsync(conn, "project_task", "version"))
            await RunMigrationAsync(conn, databaseDir, TaskVersionMigrationFile, logger);

        // 4. Tesztadatok csak akkor, ha az app_user tábla létezik és üres
        var hasUserTable = await ScalarAsync(conn,
            "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'app_user';") > 0;

        if (hasUserTable && await ScalarAsync(conn, "SELECT COUNT(*) FROM app_user;") == 0)
        {
            if (databaseDir == null)
            {
                logger.LogWarning("Az app_user tábla üres, de a 'database' mappa nem található – a seed nem futott le.");
                return;
            }

            logger.LogInformation("Üres app_user tábla: tesztadatok betöltése ({File}).", SeedFile);
            await RunScriptAsync(conn, Path.Combine(databaseDir, SeedFile));
        }

        // 5. A meglévő projektek hiányzó mappáinak pótlása a "Projektek" gyökérmappában
        if (hasUserTable && await ScalarAsync(conn,
                "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'storage_node';") > 0)
            await Okligon_backend.Services.Storage.ProjectFolders.EnsureAllAsync(context, logger);
    }

    private static async Task RunMigrationAsync(MySqlConnection conn, string? databaseDir, string file, ILogger logger)
    {
        if (databaseDir == null)
            throw new InvalidOperationException($"A séma elavult, és a '{file}' fájlt tartalmazó 'database' mappa nem található.");

        logger.LogWarning("Elavult séma: frissítés ({File}).", file);
        await RunScriptAsync(conn, Path.Combine(databaseDir, file));
    }

    /// <summary>Igaz, ha az adatbázisban már van séma, de a megadott tábla hiányzik.</summary>
    private static async Task<bool> TableMissingAsync(MySqlConnection conn, string table) =>
        await ScalarAsync(conn, "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'app_user';") > 0
        && await ScalarAsync(conn, $"SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = '{table}';") == 0;

    // Naprakész: mindkét oszlop létezik és NOT NULL, és mindkét CHECK megszorítás megvan.
    // Így a félbemaradt frissítést is észrevesszük.
    private static async Task<bool> ProjectVisualIsOutdatedAsync(MySqlConnection conn)
    {
        if (await ScalarAsync(conn,
                "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'project';") == 0)
            return false;

        return await ScalarAsync(conn, @"
            SELECT (SELECT COUNT(*) FROM information_schema.columns
                    WHERE table_schema = DATABASE() AND table_name = 'project'
                      AND column_name IN ('code', 'color') AND is_nullable = 'NO')
                 + (SELECT COUNT(*) FROM information_schema.table_constraints
                    WHERE table_schema = DATABASE() AND table_name = 'project'
                      AND constraint_name IN ('chk_project_code', 'chk_project_color'));") < 4;
    }

    private static async Task<bool> RoleWorkspaceIsOutdatedAsync(MySqlConnection conn)
    {
        if (await ScalarAsync(conn,
                "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'app_role';") == 0)
            return false;

        return await ScalarAsync(conn,
            "SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'app_role' AND column_name = 'workspace_id';") == 0;
    }

    private static async Task<bool> UserBioIsOutdatedAsync(MySqlConnection conn)
    {
        if (await ScalarAsync(conn,
                "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'app_user';") == 0)
            return false;

        return await ScalarAsync(conn,
            "SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'app_user' AND column_name = 'bio';") == 0;
    }

    private static async Task<bool> ChatReadStateIsOutdatedAsync(MySqlConnection conn)
    {
        if (await ScalarAsync(conn,
                "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'chat_room_member';") == 0)
            return false;

        return await ScalarAsync(conn,
            "SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'chat_room_member' AND column_name = 'last_read_at';") == 0;
    }

    /// <summary>Igaz, ha a tábla létezik, de a megadott oszlop hiányzik belőle.</summary>
    private static async Task<bool> ColumnMissingAsync(MySqlConnection conn, string table, string column)
    {
        if (await ScalarAsync(conn,
                $"SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = '{table}';") == 0)
            return false;

        return await ScalarAsync(conn,
            $"SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = '{table}' AND column_name = '{column}';") == 0;
    }

    private static async Task<long> ScalarAsync(MySqlConnection conn, string sql)
    {
        await using var cmd = conn.CreateCommand();
        cmd.CommandText = sql;
        return Convert.ToInt64(await cmd.ExecuteScalarAsync());
    }

    private static async Task RunScriptAsync(MySqlConnection conn, string path)
    {
        var sql = await File.ReadAllTextAsync(path);

        // Biztonsági szűrés: soha ne töröljön / hozzon létre / váltson adatbázist
        sql = Regex.Replace(sql, @"^\s*DROP\s+DATABASE[^;]*;", string.Empty, RegexOptions.IgnoreCase | RegexOptions.Multiline);
        sql = Regex.Replace(sql, @"^\s*CREATE\s+DATABASE[^;]*;", string.Empty, RegexOptions.IgnoreCase | RegexOptions.Multiline);
        sql = Regex.Replace(sql, @"^\s*USE\s+[^;]*;", string.Empty, RegexOptions.IgnoreCase | RegexOptions.Multiline);

        await using var cmd = conn.CreateCommand();
        cmd.CommandText = sql;
        cmd.CommandTimeout = 300;
        await cmd.ExecuteNonQueryAsync();
    }

    private static string? FindDatabaseDirectory(string startDir)
    {
        var dir = new DirectoryInfo(startDir);
        while (dir != null)
        {
            var candidate = Path.Combine(dir.FullName, "database");
            if (File.Exists(Path.Combine(candidate, SchemaFile)) && File.Exists(Path.Combine(candidate, SeedFile)))
                return candidate;
            dir = dir.Parent;
        }
        return null;
    }
}
