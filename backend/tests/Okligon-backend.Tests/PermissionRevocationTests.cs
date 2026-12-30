using System.Net;
using System.Net.Http.Json;
using Okligon_backend.Tests.Infrastructure;
using Xunit;

namespace Okligon_backend.Tests;

/// <summary>
/// A jogosultság-visszavonás azonnal hat: a korábban kiállított munkaterület-tokennel sem lehet
/// a régi jogokkal dolgozni.
/// </summary>
public class PermissionRevocationTests : ApiTestBase
{
    public PermissionRevocationTests(ApiFactory factory) : base(factory) { }

    private record Member(OwnedWorkspace Ws, Guid ProjectId, TestUser User, HttpClient Client);

    /// <summary>Új munkaterület projekttel és egy taggal; a kliens a most kiállított tokent használja végig.</summary>
    private async Task<Member> MemberWithRoleAsync(Guid roleId)
    {
        var ws = await CreateOwnerWithWorkspaceAsync();
        var projectId = await CreateProjectAsync(ws);
        var user = await RegisterUserAsync("rev");
        var client = WithToken(await AddMemberAsync(ws, user, roleId));
        return new Member(ws, projectId, user, client);
    }

    private static Task<HttpResponseMessage> CreateTaskWithAsync(Member m) =>
        m.Client.PostAsJsonAsync($"/api/projects/{m.ProjectId}/task", new { title = "Feladat", priority = 1 });

    private async Task RemoveFromWorkspaceAsync(Member m) =>
        Assert.Equal(HttpStatusCode.NoContent,
            (await WithToken(m.Ws.Token).DeleteAsync($"/api/workspaces/{m.Ws.WorkspaceId}/members/{m.User.Id}")).StatusCode);

    private static Task AssertForbiddenAsync(HttpResponseMessage res) =>
        AssertError(res, HttpStatusCode.Forbidden, "NINCS_JOGOSULTSAG");

    [Fact]
    public async Task RemovedMember_CannotModifyTaskOrProject_WithOldToken()
    {
        var m = await MemberWithRoleAsync(TestData.RoleAdmin);
        var taskId = await CreateTaskAsync(m.Ws, m.ProjectId);
        var status = $"/api/projects/task/{taskId}/status";
        Assert.Equal(HttpStatusCode.OK, (await m.Client.PutAsJsonAsync(status, new { newStatus = 2 })).StatusCode);

        await RemoveFromWorkspaceAsync(m);

        await AssertForbiddenAsync(await m.Client.PutAsJsonAsync(status, new { newStatus = 3 }));
        await AssertForbiddenAsync(await m.Client.PutAsJsonAsync($"/api/projects/{m.ProjectId}", new { name = "Átírva", status = 1 }));
    }

    [Fact]
    public async Task DemotedMember_LosesWriteAccess_WithOldToken()
    {
        var m = await MemberWithRoleAsync(TestData.RoleMember);
        Assert.Equal(HttpStatusCode.Created, (await CreateTaskWithAsync(m)).StatusCode);

        var demote = await WithToken(m.Ws.Token).PutAsJsonAsync(
            $"/api/workspaces/{m.Ws.WorkspaceId}/members/{m.User.Id}", new { roleId = TestData.RoleViewer });
        Assert.Equal(HttpStatusCode.OK, demote.StatusCode);

        await AssertForbiddenAsync(await CreateTaskWithAsync(m));
    }

    [Fact]
    public async Task NarrowedRole_LosesPermission_WithOldToken()
    {
        var ws = await CreateOwnerWithWorkspaceAsync();
        var owner = WithToken(ws.Token);
        var projectId = await CreateProjectAsync(ws);
        var created = await owner.PostAsJsonAsync($"/api/workspaces/{ws.WorkspaceId}/roles",
            new { name = "Feladatfelvevő", permissions = new[] { "task.create" } });
        var roleId = (await ReadJson(created)).GetProperty("roleId").GetGuid();
        var user = await RegisterUserAsync("nar");
        var m = new Member(ws, projectId, user, WithToken(await AddMemberAsync(ws, user, roleId)));
        Assert.Equal(HttpStatusCode.Created, (await CreateTaskWithAsync(m)).StatusCode);

        var update = await owner.PutAsJsonAsync($"/api/workspaces/{ws.WorkspaceId}/roles/{roleId}/permissions",
            new { permissions = new[] { "storage.read" } });
        Assert.Equal(HttpStatusCode.OK, update.StatusCode);

        await AssertForbiddenAsync(await CreateTaskWithAsync(m));
    }

    [Fact]
    public async Task RemovedProjectMember_LosesProjectPermissions_WithOldToken()
    {
        var m = await MemberWithRoleAsync(TestData.RoleViewer);
        var invitation = await ReadJson(await WithToken(m.Ws.Token).PostAsJsonAsync("/api/invitations",
            new { type = 2, targetId = m.ProjectId, invitedEmail = m.User.Email, roleId = TestData.RoleMember }));
        Assert.Equal(HttpStatusCode.OK, (await WithToken(m.User.Token)
            .PostAsync($"/api/invitations/accept/{invitation.GetProperty("token").GetString()}", null)).StatusCode);
        m = m with { Client = WithToken(await WorkspaceTokenAsync(m.User.Email, m.User.Password, m.Ws.WorkspaceId, cache: false)) };
        Assert.Equal(HttpStatusCode.Created, (await CreateTaskWithAsync(m)).StatusCode);

        Assert.Equal(HttpStatusCode.NoContent,
            (await WithToken(m.Ws.Token).DeleteAsync($"/api/projects/{m.ProjectId}/members/{m.User.Id}")).StatusCode);

        await AssertForbiddenAsync(await CreateTaskWithAsync(m));
    }

    [Fact]
    public async Task RemovedMember_CannotCreateCalendarEvent_WithOldToken()
    {
        var m = await MemberWithRoleAsync(TestData.RoleAdmin);
        var body = new
        {
            projectId = m.ProjectId,
            title = "Egyeztetés",
            startTime = "2031-05-01T10:00:00Z",
            endTime = "2031-05-01T11:00:00Z",
        };
        Assert.Equal(HttpStatusCode.Created, (await m.Client.PostAsJsonAsync("/api/calendar", body)).StatusCode);

        await RemoveFromWorkspaceAsync(m);

        await AssertForbiddenAsync(await m.Client.PostAsJsonAsync("/api/calendar", body));
    }

    [Fact]
    public async Task DemotedSystemAdmin_OldTokenIsRejected()
    {
        var admin = await AdminAsync();
        var user = await RegisterUserAsync("sys");
        var roleUrl = $"/api/admin/users/{user.Id}/role";
        Assert.Equal(HttpStatusCode.OK, (await admin.PutAsJsonAsync(roleUrl, new { newGlobalRole = 2 })).StatusCode);
        var login = await ReadJson(await Anonymous().PostAsJsonAsync("/api/auth/login",
            new { email = user.Email, password = user.Password }));
        var client = WithToken(login.GetProperty("auth").GetProperty("accessToken").GetString()!);
        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/api/admin/stats")).StatusCode);

        Assert.Equal(HttpStatusCode.OK, (await admin.PutAsJsonAsync(roleUrl, new { newGlobalRole = 1 })).StatusCode);

        await AssertError(await client.GetAsync("/api/admin/stats"), HttpStatusCode.Unauthorized, "NINCS_HITELESITVE");
    }
}
