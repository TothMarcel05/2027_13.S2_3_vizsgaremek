using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Okligon_backend.Tests.Infrastructure;
using Xunit;

namespace Okligon_backend.Tests;

/// <summary>A feladat verziószáma: elavult nézetből érkező módosítás nem írhatja felül a közben történteket.</summary>
public class TaskConcurrencyTests : ApiTestBase
{
    public TaskConcurrencyTests(ApiFactory factory) : base(factory) { }

    private async Task<(OwnedWorkspace Ws, Guid ProjectId, Guid TaskId)> SetupAsync()
    {
        var ws = await CreateOwnerWithWorkspaceAsync();
        var projectId = await CreateProjectAsync(ws);
        var res = await WithToken(ws.Token).PostAsJsonAsync($"/api/projects/{projectId}/task", new { title = "Verziós", priority = 2 });
        return (ws, projectId, (await ReadJson(res)).GetProperty("id").GetGuid());
    }

    /// <summary>Foglalni csak projekttag tud: a munkaterület tagja tesztelő projektszerepkörrel.</summary>
    private async Task<string> JoinProjectAsync(OwnedWorkspace ws, Guid projectId)
    {
        var user = await RegisterUserAsync("ver");
        await AddMemberAsync(ws, user, TestData.RoleMember);
        var invitation = await WithToken(ws.Token).PostAsJsonAsync("/api/invitations", new
        {
            type = 2, targetId = projectId, invitedEmail = user.Email,
            roleId = Guid.Parse("04000000-0000-4000-8000-000000000003")
        });
        var invitationToken = (await ReadJson(invitation)).GetProperty("token").GetString();
        await ReadJson(await WithToken(user.Token).PostAsync($"/api/invitations/accept/{invitationToken}", null));
        return await WorkspaceTokenAsync(user.Email, user.Password, ws.WorkspaceId, cache: false);
    }

    private async Task<JsonElement> GetAsync(string token, Guid taskId) =>
        await ReadJson(await WithToken(token).GetAsync($"/api/projects/tasks/{taskId}"));

    private Task<HttpResponseMessage> UpdateAsync(string token, Guid taskId, string title, int? expectedVersion, Guid? assigneeUserId = null) =>
        WithToken(token).PutAsJsonAsync($"/api/projects/tasks/{taskId}",
            new { title, priority = 2, status = 1, assigneeUserId, expectedVersion });

    private Task<HttpResponseMessage> ReservationAsync(string token, string action, Guid projectId, Guid taskId) =>
        WithToken(token).PostAsJsonAsync($"/api/workspaces/tasks/{action}", new { id = taskId, projectId, assigneeId = Guid.Empty });

    private static int Version(JsonElement task) => task.GetProperty("version").GetInt32();

    [Fact]
    public async Task Update_WithStaleVersion_IsRejected_AndTheReservationStays()
    {
        var (ws, projectId, taskId) = await SetupAsync();
        var member = await JoinProjectAsync(ws, projectId);
        var seen = Version(await GetAsync(ws.Token, taskId));
        Assert.Equal(HttpStatusCode.OK, (await ReservationAsync(member, "reserve", projectId, taskId)).StatusCode);

        await AssertError(await UpdateAsync(ws.Token, taskId, "Elavult", seen), HttpStatusCode.Conflict, "UTKOZES");

        var task = await GetAsync(ws.Token, taskId);
        Assert.Equal("Verziós", task.GetProperty("title").GetString());
        Assert.NotEqual(JsonValueKind.Null, task.GetProperty("assigneeUserId").ValueKind);
    }

    [Fact]
    public async Task EveryWrite_IncreasesTheVersion_AndTheFreshVersionIsAccepted()
    {
        var (ws, projectId, taskId) = await SetupAsync();
        var member = await JoinProjectAsync(ws, projectId);
        var versions = new List<int> { Version(await GetAsync(ws.Token, taskId)) };
        async Task Step(Task<HttpResponseMessage> write)
        {
            Assert.Equal(HttpStatusCode.OK, (await write).StatusCode);
            versions.Add(Version(await GetAsync(ws.Token, taskId)));
        }

        await Step(ReservationAsync(member, "reserve", projectId, taskId));
        await Step(ReservationAsync(member, "unreserve", projectId, taskId));
        await Step(WithToken(ws.Token).PutAsJsonAsync($"/api/projects/task/{taskId}/status", new { newStatus = 2 }));
        await Step(UpdateAsync(ws.Token, taskId, "Friss", versions[^1]));

        Assert.Equal(versions.Distinct().OrderBy(v => v), versions);
        var list = await ReadJson(await WithToken(ws.Token).GetAsync($"/api/projects/{projectId}/tasks"));
        Assert.Equal(versions[^1], Version(list.EnumerateArray().Single()));
    }

    [Fact]
    public async Task Update_WithoutExpectedVersion_StillWorks()
    {
        var (ws, _, taskId) = await SetupAsync();

        Assert.Equal(HttpStatusCode.OK, (await UpdateAsync(ws.Token, taskId, "Régi kliens", null)).StatusCode);
    }

    [Fact]
    public async Task SimultaneousUpdates_FromTheSameVersion_OnlyOneSucceeds()
    {
        var (ws, _, taskId) = await SetupAsync();

        for (var round = 0; round < 10; round++)
        {
            var version = Version(await GetAsync(ws.Token, taskId));
            var results = await Task.WhenAll(
                UpdateAsync(ws.Token, taskId, $"A{round}", version),
                UpdateAsync(ws.Token, taskId, $"B{round}", version));

            var winner = Assert.Single(results, r => r.StatusCode == HttpStatusCode.OK);
            await AssertError(Assert.Single(results, r => r != winner), HttpStatusCode.Conflict, "UTKOZES");
        }
    }
}
