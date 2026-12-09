using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using MySqlConnector;
using PROTOTYPE_backend.Tests.Infrastructure;
using Xunit;

namespace PROTOTYPE_backend.Tests;

/// <summary>Szerepkörre meghirdetett feladatok: láthatóság, hozzárendelés, foglalás és szerepkörlista.</summary>
public class TaskRoleTests : ApiTestBase
{
    public TaskRoleTests(ApiFactory factory) : base(factory) { }

    private static readonly Guid ProjectManager = Guid.Parse("04000000-0000-4000-8000-000000000005");
    private static readonly Guid Developer = Guid.Parse("04000000-0000-4000-8000-000000000006");
    private static readonly Guid Tester = Guid.Parse("04000000-0000-4000-8000-000000000003");

    private sealed record Member(TestUser User, string Token);

    private async Task<(OwnedWorkspace Ws, Guid ProjectId)> SetupAsync()
    {
        var ws = await CreateOwnerWithWorkspaceAsync();
        return (ws, await CreateProjectAsync(ws));
    }

    /// <summary>Munkaterület-tag, opcionálisan projektszerepkörrel (friss tokennel).</summary>
    private async Task<Member> JoinAsync(OwnedWorkspace ws, Guid projectId, Guid? projectRole = null, Guid? workspaceRole = null)
    {
        var user = await RegisterUserAsync("role");
        var token = await AddMemberAsync(ws, user, workspaceRole ?? TestData.RoleMember);
        if (projectRole.HasValue)
            token = await AddProjectRoleAsync(ws, user, projectId, projectRole.Value);
        return new Member(user, token);
    }

    private async Task<string> AddProjectRoleAsync(OwnedWorkspace ws, TestUser user, Guid projectId, Guid roleId)
    {
        var invitation = await WithToken(ws.Token).PostAsJsonAsync("/api/invitations",
            new { type = 2, targetId = projectId, invitedEmail = user.Email, roleId });
        Assert.Equal(HttpStatusCode.Created, invitation.StatusCode);
        var invitationToken = (await ReadJson(invitation)).GetProperty("token").GetString();
        await ReadJson(await WithToken(user.Token).PostAsync($"/api/invitations/accept/{invitationToken}", null));
        return await WorkspaceTokenAsync(user.Email, user.Password, ws.WorkspaceId, cache: false);
    }

    // Projektszerepkör elvételére nincs végpont, ezért a teszt közvetlenül az adatbázisban törli
    private static async Task RemoveProjectRolesAsync(Guid projectId, Guid userId)
    {
        await using var conn = new MySqlConnection(Environment.GetEnvironmentVariable("ConnectionStrings__DefaultConnection"));
        await conn.OpenAsync();
        await using var cmd = conn.CreateCommand();
        cmd.CommandText = "DELETE FROM project_member WHERE project_id = @project AND user_id = @user;";
        cmd.Parameters.AddWithValue("@project", projectId.ToString());
        cmd.Parameters.AddWithValue("@user", userId.ToString());
        Assert.True(await cmd.ExecuteNonQueryAsync() > 0);
    }

    private async Task<Guid> CreateRoleTaskAsync(string token, Guid projectId, Guid? assigneeRoleId, Guid? assigneeId = null)
    {
        var res = await WithToken(token).PostAsJsonAsync($"/api/projects/{projectId}/task",
            new { title = "Szerepkörös feladat", priority = 2, assigneeRoleId, assigneeId });
        Assert.Equal(HttpStatusCode.Created, res.StatusCode);
        return (await ReadJson(res)).GetProperty("id").GetGuid();
    }

    private async Task<List<Guid>> ListIdsAsync(HttpClient client, Guid projectId) =>
        (await ReadJson(await client.GetAsync($"/api/projects/{projectId}/tasks")))
            .EnumerateArray().Select(t => t.GetProperty("id").GetGuid()).ToList();

    private async Task AssertVisibleAsync(HttpClient client, Guid projectId, Guid taskId)
    {
        Assert.Contains(taskId, await ListIdsAsync(client, projectId));
        var task = await ReadJson(await client.GetAsync($"/api/projects/tasks/{taskId}"));
        Assert.Equal(Tester, task.GetProperty("assigneeRoleId").GetGuid());
    }

    private async Task AssertHiddenAsync(HttpClient client, Guid projectId, Guid taskId)
    {
        Assert.DoesNotContain(taskId, await ListIdsAsync(client, projectId));
        await AssertError(await client.GetAsync($"/api/projects/tasks/{taskId}"), HttpStatusCode.NotFound, "NEM_TALALHATO");
    }

    private Task<HttpResponseMessage> ReserveAsync(string token, Guid projectId, Guid taskId, string action = "reserve") =>
        WithToken(token).PostAsJsonAsync($"/api/workspaces/tasks/{action}",
            new { id = taskId, projectId, assigneeId = Guid.Empty });

    private Task<HttpResponseMessage> UpdateAsync(string token, Guid taskId, Guid? assigneeRoleId, Guid? assigneeUserId, string title = "Módosított") =>
        WithToken(token).PutAsJsonAsync($"/api/projects/tasks/{taskId}",
            new { title, priority = 2, status = 1, assigneeUserId, assigneeRoleId });

    private async Task<JsonElement> GetTaskAsync(string token, Guid taskId) =>
        await ReadJson(await WithToken(token).GetAsync($"/api/projects/tasks/{taskId}"));

    // ---------- Láthatóság ----------

    [Fact]
    public async Task RestrictedTask_IsVisibleOnlyToMatchingRoleAndExceptions()
    {
        var (ws, projectId) = await SetupAsync();
        var tester = await JoinAsync(ws, projectId, Tester);
        var developer = await JoinAsync(ws, projectId, Developer);
        var manager = await JoinAsync(ws, projectId, ProjectManager);
        var workspaceAdmin = await JoinAsync(ws, projectId, workspaceRole: TestData.RoleAdmin);
        // A munkaterületi szerepkör egyezése nem elég, a projektszerepkör számít
        var workspaceTester = await JoinAsync(ws, projectId, workspaceRole: Tester);
        var taskId = await CreateRoleTaskAsync(ws.Token, projectId, Tester);
        var openTaskId = await CreateRoleTaskAsync(ws.Token, projectId, null);

        foreach (var token in new[] { ws.Token, tester.Token, manager.Token, workspaceAdmin.Token })
            await AssertVisibleAsync(WithToken(token), projectId, taskId);
        await AssertVisibleAsync(await AdminAsync(), projectId, taskId);

        foreach (var token in new[] { developer.Token, workspaceTester.Token })
        {
            await AssertHiddenAsync(WithToken(token), projectId, taskId);
            Assert.Contains(openTaskId, await ListIdsAsync(WithToken(token), projectId));
        }

        // A szűrés a bejelentkezési (globális) tokennel is ugyanaz
        await AssertVisibleAsync(WithToken(tester.User.Token), projectId, taskId);
        await AssertHiddenAsync(WithToken(developer.User.Token), projectId, taskId);
    }

    [Fact]
    public async Task RestrictedTask_Outsider_Still403()
    {
        var (ws, projectId) = await SetupAsync();
        var taskId = await CreateRoleTaskAsync(ws.Token, projectId, Tester);
        var outsider = WithToken((await RegisterUserAsync("out")).Token);

        await AssertError(await outsider.GetAsync($"/api/projects/{projectId}/tasks"), HttpStatusCode.Forbidden, "NINCS_JOGOSULTSAG");
        await AssertError(await outsider.GetAsync($"/api/projects/tasks/{taskId}"), HttpStatusCode.Forbidden, "NINCS_JOGOSULTSAG");
        await AssertError(await outsider.DeleteAsync($"/api/projects/tasks/{taskId}"), HttpStatusCode.Forbidden, "NINCS_JOGOSULTSAG");
    }

    [Fact]
    public async Task RestrictedTask_IsVisibleToCreatorAndAssignee()
    {
        var (ws, projectId) = await SetupAsync();
        var developer = await JoinAsync(ws, projectId, Developer);
        var tester = await JoinAsync(ws, projectId, Tester);

        var created = await CreateRoleTaskAsync(developer.Token, projectId, Tester);
        await AssertVisibleAsync(WithToken(developer.Token), projectId, created);

        var assigned = await CreateRoleTaskAsync(ws.Token, projectId, Tester, tester.User.Id);
        await RemoveProjectRolesAsync(projectId, tester.User.Id);
        await AssertVisibleAsync(WithToken(tester.Token), projectId, assigned);

        // A változatlan felelős nem akadályozza a feladat többi módosítását
        Assert.Equal(HttpStatusCode.OK, (await UpdateAsync(ws.Token, assigned, Tester, tester.User.Id)).StatusCode);
    }

    [Fact]
    public async Task HiddenTask_CannotBeChangedOrDeleted()
    {
        var admin = await AdminAsync();
        var created = await admin.PostAsJsonAsync("/api/auth/roles",
            new { id = Guid.NewGuid(), name = $"Csak törlő {Guid.NewGuid():N}", description = "teszt", isSystem = false });
        var deleterRole = (await ReadJson(created)).GetProperty("id").GetGuid();
        await ReadJson(await admin.PostAsJsonAsync($"/api/auth/roles/{deleterRole}/permission", new { codes = new[] { "task.delete" } }));

        var (ws, projectId) = await SetupAsync();
        var developer = await JoinAsync(ws, projectId, deleterRole);
        var taskId = await CreateRoleTaskAsync(ws.Token, projectId, Tester);
        var client = WithToken(developer.Token);

        await AssertError(await client.PutAsJsonAsync($"/api/projects/task/{taskId}/status", new { newStatus = 2 }),
            HttpStatusCode.NotFound, "NEM_TALALHATO");
        await AssertError(await UpdateAsync(developer.Token, taskId, null, null), HttpStatusCode.NotFound, "NEM_TALALHATO");
        await AssertError(await client.DeleteAsync($"/api/projects/tasks/{taskId}"), HttpStatusCode.NotFound, "NEM_TALALHATO");

        var task = await GetTaskAsync(ws.Token, taskId);
        Assert.Equal(1, task.GetProperty("status").GetInt32());
        Assert.Equal(Tester, task.GetProperty("assigneeRoleId").GetGuid());
    }

    // ---------- Létrehozás és módosítás ----------

    [Fact]
    public async Task CreateTask_ValidatesRoleAndAssignee()
    {
        var (ws, projectId) = await SetupAsync();
        var developer = await JoinAsync(ws, projectId, Developer);
        var owner = WithToken(ws.Token);

        await AssertError(await owner.PostAsJsonAsync($"/api/projects/{projectId}/task",
            new { title = "x", priority = 1, assigneeRoleId = TestData.Missing }), HttpStatusCode.BadRequest, "ERVENYTELEN_KERES");
        await AssertError(await owner.PostAsJsonAsync($"/api/projects/{projectId}/task",
            new { title = "x", priority = 1, assigneeRoleId = Tester, assigneeId = developer.User.Id }), HttpStatusCode.BadRequest, "ERVENYTELEN_KERES");

        var taskId = await CreateRoleTaskAsync(ws.Token, projectId, Developer, developer.User.Id);
        Assert.Equal(Developer, (await GetTaskAsync(ws.Token, taskId)).GetProperty("assigneeRoleId").GetGuid());
    }

    [Fact]
    public async Task UpdateTask_ValidatesRoleAndCanClearIt()
    {
        var (ws, projectId) = await SetupAsync();
        var developer = await JoinAsync(ws, projectId, Developer);
        var tester = await JoinAsync(ws, projectId, Tester);
        var taskId = await CreateRoleTaskAsync(ws.Token, projectId, Developer, developer.User.Id);

        await AssertError(await UpdateAsync(ws.Token, taskId, TestData.Missing, null), HttpStatusCode.BadRequest, "ERVENYTELEN_KERES");
        // Szerepkörváltáskor a jelenlegi felelős is ellenőrzött
        await AssertError(await UpdateAsync(ws.Token, taskId, Tester, developer.User.Id), HttpStatusCode.BadRequest, "ERVENYTELEN_KERES");
        // Új felelős csak a szerepkört viselő tag lehet
        await AssertError(await UpdateAsync(ws.Token, taskId, Developer, tester.User.Id), HttpStatusCode.BadRequest, "ERVENYTELEN_KERES");

        var changed = await ReadJson(await UpdateAsync(ws.Token, taskId, Tester, tester.User.Id));
        Assert.Equal(Tester, changed.GetProperty("assigneeRoleId").GetGuid());

        // A hiányzó assigneeRoleId törli a korlátozást, mint a többi mezőnél
        var cleared = await ReadJson(await WithToken(ws.Token).PutAsJsonAsync($"/api/projects/tasks/{taskId}",
            new { title = "Nyitott", priority = 2, status = 1 }));
        Assert.Equal(JsonValueKind.Null, cleared.GetProperty("assigneeRoleId").ValueKind);
    }

    // ---------- Foglalás ----------

    [Fact]
    public async Task Reserve_RequiresMatchingProjectRole()
    {
        var (ws, projectId) = await SetupAsync();
        var tester = await JoinAsync(ws, projectId, Tester);
        var developer = await JoinAsync(ws, projectId, Developer);
        var taskId = await CreateRoleTaskAsync(ws.Token, projectId, Tester);

        await AssertError(await ReserveAsync(developer.Token, projectId, taskId), HttpStatusCode.Forbidden, "NINCS_JOGOSULTSAG");

        var result = await ReadJson(await ReserveAsync(tester.Token, projectId, taskId));
        Assert.Equal(tester.User.Id, result.GetProperty("assigneeId").GetGuid());
        Assert.Equal(JsonValueKind.String, result.GetProperty("updatedAt").ValueKind);
        Assert.Equal(tester.User.Id, (await GetTaskAsync(ws.Token, taskId)).GetProperty("assigneeUserId").GetGuid());
    }

    [Fact]
    public async Task Reserve_FinishedTask_Returns409()
    {
        var (ws, projectId) = await SetupAsync();
        var tester = await JoinAsync(ws, projectId, Tester);
        var taskId = await CreateRoleTaskAsync(ws.Token, projectId, Tester);
        await ReadJson(await WithToken(ws.Token).PutAsJsonAsync($"/api/projects/task/{taskId}/status", new { newStatus = 3 }));

        await AssertError(await ReserveAsync(tester.Token, projectId, taskId), HttpStatusCode.Conflict, "UTKOZES");
    }

    [Fact]
    public async Task Unreserve_AfterLosingProjectRole_Succeeds()
    {
        var (ws, projectId) = await SetupAsync();
        var tester = await JoinAsync(ws, projectId, Tester);
        var taskId = await CreateRoleTaskAsync(ws.Token, projectId, Tester);
        await ReadJson(await ReserveAsync(tester.Token, projectId, taskId));
        await RemoveProjectRolesAsync(projectId, tester.User.Id);

        await ReadJson(await ReserveAsync(tester.Token, projectId, taskId, "unreserve"));

        var task = await GetTaskAsync(ws.Token, taskId);
        Assert.Equal(JsonValueKind.Null, task.GetProperty("assigneeUserId").ValueKind);
    }

    [Fact]
    public async Task Reserve_Simultaneously_OnlyOneSucceeds()
    {
        var (ws, projectId) = await SetupAsync();
        var first = await JoinAsync(ws, projectId, Tester);
        var second = await JoinAsync(ws, projectId, Tester);

        for (var round = 0; round < 10; round++)
        {
            var taskId = await CreateRoleTaskAsync(ws.Token, projectId, Tester);

            var results = await Task.WhenAll(
                ReserveAsync(first.Token, projectId, taskId),
                ReserveAsync(second.Token, projectId, taskId));

            var winner = Assert.Single(results, r => r.StatusCode == HttpStatusCode.OK);
            await AssertError(Assert.Single(results, r => r != winner), HttpStatusCode.Conflict, "UTKOZES");
        }
    }

    // ---------- Szerepkörlista ----------

    [Fact]
    public async Task ProjectRoles_ReturnsMemberCounts()
    {
        var (ws, projectId) = await SetupAsync();
        var member = await JoinAsync(ws, projectId, Tester);

        var roles = (await ReadJson(await WithToken(member.Token).GetAsync($"/api/projects/{projectId}/roles")))
            .EnumerateArray().ToDictionary(r => r.GetProperty("id").GetGuid(), r => r.GetProperty("memberCount").GetInt32());

        Assert.Equal(1, roles[Tester]);
        Assert.Equal(0, roles[Developer]);
    }

    [Fact]
    public async Task ProjectRoles_SeededProject_HasHoldersForRestrictedTasks()
    {
        var roles = (await ReadJson(await (await AdminAsync()).GetAsync($"/api/projects/{TestData.Project1}/roles")))
            .EnumerateArray().ToDictionary(r => r.GetProperty("id").GetGuid(), r => r.GetProperty("memberCount").GetInt32());

        Assert.Equal(4, roles[Developer]);
        Assert.Equal(2, roles[Tester]);
    }

    [Fact]
    public async Task ProjectRoles_Authorization()
    {
        var (ws, projectId) = await SetupAsync();
        var viewer = await JoinAsync(ws, projectId, workspaceRole: TestData.RoleViewer);
        var outsider = await CreateOwnerWithWorkspaceAsync();
        var url = $"/api/projects/{projectId}/roles";

        await AssertError(await WithToken(viewer.Token).GetAsync(url), HttpStatusCode.Forbidden, "NINCS_JOGOSULTSAG");
        await AssertError(await WithToken(outsider.Token).GetAsync(url), HttpStatusCode.Forbidden, "NINCS_JOGOSULTSAG");
        await AssertError(await Anonymous().GetAsync(url), HttpStatusCode.Unauthorized, "NINCS_HITELESITVE");
        await AssertError(await WithToken(ws.Token).GetAsync($"/api/projects/{TestData.Missing}/roles"),
            HttpStatusCode.NotFound, "NEM_TALALHATO");

        // A task.edit önmagában is elég (a Tesztelőnek nincs task.create jogosultsága)
        var editor = await JoinAsync(ws, projectId, workspaceRole: Tester);
        Assert.Equal(HttpStatusCode.OK, (await WithToken(editor.Token).GetAsync(url)).StatusCode);
    }
}
