using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using PROTOTYPE_backend.Tests.Infrastructure;
using Xunit;

namespace PROTOTYPE_backend.Tests;

/// <summary>
/// 2. fázis munkafolyamatai: projekttagok, feladatkommentek, tevékenységnapló, kilépés a munkaterületből,
/// profilkép-feltöltés és a meghívók kézbesítése (e-mail link, értesítés, részletek a /invitations/my listában).
/// </summary>
public class CollaborationTests : ApiTestBase
{
    public CollaborationTests(ApiFactory factory) : base(factory) { }

    private static readonly byte[] TinyPng = Convert.FromBase64String(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==");

    private static bool HasMember(JsonElement members, Guid userId) =>
        members.EnumerateArray().Any(m => m.GetProperty("userId").GetGuid() == userId);

    // ---------- Projekttagok ----------

    [Fact]
    public async Task ProjectMembers_AddChangeRemove_ByOwner()
    {
        var ws = await CreateOwnerWithWorkspaceAsync();
        var member = await RegisterUserAsync("pm");
        await AddMemberAsync(ws, member, TestData.RoleMember);
        var projectId = await CreateProjectAsync(ws);
        var owner = WithToken(ws.Token);

        var added = await ReadJson(await owner.PutAsJsonAsync($"/api/projects/{projectId}/members/{member.Id}",
            new { roleIds = new[] { TestData.RoleViewer } }));
        Assert.Equal(member.Id, added.GetProperty("userId").GetGuid());
        Assert.Single(added.GetProperty("roles").EnumerateArray());

        var changed = await ReadJson(await owner.PutAsJsonAsync($"/api/projects/{projectId}/members/{member.Id}",
            new { roleIds = new[] { TestData.RoleMember } }));
        Assert.Equal(TestData.RoleMember, changed.GetProperty("roles")[0].GetProperty("roleId").GetGuid());

        Assert.True(HasMember(await ReadJson(await owner.GetAsync($"/api/projects/{projectId}/members")), member.Id));

        Assert.Equal(HttpStatusCode.NoContent, (await owner.DeleteAsync($"/api/projects/{projectId}/members/{member.Id}")).StatusCode);
        Assert.False(HasMember(await ReadJson(await owner.GetAsync($"/api/projects/{projectId}/members")), member.Id));

        var activity = await ReadJson(await owner.GetAsync($"/api/projects/{projectId}/activity"));
        var actions = activity.GetProperty("items").EnumerateArray().Select(a => a.GetProperty("action").GetString()).ToList();
        Assert.Contains("member_added", actions);
        Assert.Contains("member_roles_changed", actions);
        Assert.Contains("member_removed", actions);
    }

    [Fact]
    public async Task ProjectMembers_NonWorkspaceMember_Rejected()
    {
        var ws = await CreateOwnerWithWorkspaceAsync();
        var stranger = await RegisterUserAsync("pmx");
        var projectId = await CreateProjectAsync(ws);

        var res = await WithToken(ws.Token).PutAsJsonAsync($"/api/projects/{projectId}/members/{stranger.Id}",
            new { roleIds = new[] { TestData.RoleViewer } });
        await AssertError(res, HttpStatusCode.BadRequest);
    }

    [Fact]
    public async Task ProjectMembers_EmptyRoleList_Rejected()
    {
        var ws = await CreateOwnerWithWorkspaceAsync();
        var member = await RegisterUserAsync("pme");
        await AddMemberAsync(ws, member, TestData.RoleMember);
        var projectId = await CreateProjectAsync(ws);

        var res = await WithToken(ws.Token).PutAsJsonAsync($"/api/projects/{projectId}/members/{member.Id}",
            new { roleIds = Array.Empty<Guid>() });
        await AssertError(res, HttpStatusCode.BadRequest);
    }

    [Fact]
    public async Task ProjectMembers_ViewerCannotManage_ButCanLeave()
    {
        var ws = await CreateOwnerWithWorkspaceAsync();
        var viewer = await RegisterUserAsync("pmv");
        var other = await RegisterUserAsync("pmo");
        var viewerToken = await AddMemberAsync(ws, viewer, TestData.RoleViewer);
        await AddMemberAsync(ws, other, TestData.RoleMember);
        var projectId = await CreateProjectAsync(ws);
        var owner = WithToken(ws.Token);

        await ReadJson(await owner.PutAsJsonAsync($"/api/projects/{projectId}/members/{viewer.Id}", new { roleIds = new[] { TestData.RoleViewer } }));
        await ReadJson(await owner.PutAsJsonAsync($"/api/projects/{projectId}/members/{other.Id}", new { roleIds = new[] { TestData.RoleViewer } }));

        var asViewer = WithToken(viewerToken);
        await AssertError(await asViewer.PutAsJsonAsync($"/api/projects/{projectId}/members/{other.Id}",
            new { roleIds = new[] { TestData.RoleMember } }), HttpStatusCode.Forbidden);
        await AssertError(await asViewer.DeleteAsync($"/api/projects/{projectId}/members/{other.Id}"), HttpStatusCode.Forbidden);

        Assert.Equal(HttpStatusCode.NoContent, (await asViewer.DeleteAsync($"/api/projects/{projectId}/members/{viewer.Id}")).StatusCode);
        Assert.False(HasMember(await ReadJson(await owner.GetAsync($"/api/projects/{projectId}/members")), viewer.Id));
    }

    [Fact]
    public async Task ProjectMembers_OutsiderCannotRead()
    {
        var ws = await CreateOwnerWithWorkspaceAsync();
        var projectId = await CreateProjectAsync(ws);
        var outsider = await RegisterUserAsync("pmz");

        var res = await WithToken(outsider.Token).GetAsync($"/api/projects/{projectId}/members");
        Assert.True(res.StatusCode is HttpStatusCode.Forbidden or HttpStatusCode.NotFound, $"Kapott: {(int)res.StatusCode}");
    }

    // ---------- Feladatkommentek ----------

    [Fact]
    public async Task Comments_AddListDelete_AndNotifyAssignee()
    {
        var ws = await CreateOwnerWithWorkspaceAsync();
        var member = await RegisterUserAsync("cm");
        var memberToken = await AddMemberAsync(ws, member, TestData.RoleMember);
        var projectId = await CreateProjectAsync(ws);
        var taskId = await CreateTaskAsync(ws, projectId);
        var owner = WithToken(ws.Token);

        var created = await owner.PostAsJsonAsync($"/api/projects/tasks/{taskId}/comments", new { content = "  Első komment  " });
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        var comment = await ReadJson(created);
        Assert.Equal("Első komment", comment.GetProperty("content").GetString());
        Assert.Equal(ws.Owner.Id, comment.GetProperty("userId").GetGuid());

        var list = await ReadJson(await WithToken(memberToken).GetAsync($"/api/projects/tasks/{taskId}/comments"));
        Assert.Single(list.EnumerateArray());

        var commentId = comment.GetProperty("id").GetGuid();
        Assert.Equal(HttpStatusCode.NoContent, (await owner.DeleteAsync($"/api/projects/tasks/comments/{commentId}")).StatusCode);
        Assert.Empty((await ReadJson(await owner.GetAsync($"/api/projects/tasks/{taskId}/comments"))).EnumerateArray());
        await AssertError(await owner.DeleteAsync($"/api/projects/tasks/comments/{commentId}"), HttpStatusCode.NotFound);
    }

    [Fact]
    public async Task Comments_EmptyOrTooLong_Rejected()
    {
        var ws = await CreateOwnerWithWorkspaceAsync();
        var projectId = await CreateProjectAsync(ws);
        var taskId = await CreateTaskAsync(ws, projectId);
        var owner = WithToken(ws.Token);

        await AssertError(await owner.PostAsJsonAsync($"/api/projects/tasks/{taskId}/comments", new { content = "   " }), HttpStatusCode.BadRequest);
        await AssertError(await owner.PostAsJsonAsync($"/api/projects/tasks/{taskId}/comments", new { content = new string('x', 4001) }), HttpStatusCode.BadRequest);
    }

    [Fact]
    public async Task Comments_OthersCommentNeedsTaskEdit()
    {
        var ws = await CreateOwnerWithWorkspaceAsync();
        var viewer = await RegisterUserAsync("cv");
        var viewerToken = await AddMemberAsync(ws, viewer, TestData.RoleViewer);
        var projectId = await CreateProjectAsync(ws);
        var taskId = await CreateTaskAsync(ws, projectId);

        var ownerComment = await ReadJson(await WithToken(ws.Token).PostAsJsonAsync($"/api/projects/tasks/{taskId}/comments", new { content = "Tulaj" }));
        var asViewer = WithToken(viewerToken);

        await AssertError(await asViewer.DeleteAsync($"/api/projects/tasks/comments/{ownerComment.GetProperty("id").GetGuid()}"), HttpStatusCode.Forbidden);
    }

    [Fact]
    public async Task Comments_OutsiderCannotReadOrWrite()
    {
        var ws = await CreateOwnerWithWorkspaceAsync();
        var projectId = await CreateProjectAsync(ws);
        var taskId = await CreateTaskAsync(ws, projectId);
        var outsider = WithToken((await RegisterUserAsync("cz")).Token);

        var read = await outsider.GetAsync($"/api/projects/tasks/{taskId}/comments");
        Assert.True(read.StatusCode is HttpStatusCode.Forbidden or HttpStatusCode.NotFound, $"Kapott: {(int)read.StatusCode}");
        var write = await outsider.PostAsJsonAsync($"/api/projects/tasks/{taskId}/comments", new { content = "Hé" });
        Assert.True(write.StatusCode is HttpStatusCode.Forbidden or HttpStatusCode.NotFound, $"Kapott: {(int)write.StatusCode}");
    }

    // ---------- Tevékenységnapló ----------

    [Fact]
    public async Task Activity_RecordsTaskLifecycle_NewestFirst()
    {
        var ws = await CreateOwnerWithWorkspaceAsync();
        var projectId = await CreateProjectAsync(ws);
        var taskId = await CreateTaskAsync(ws, projectId, "Napló");
        var owner = WithToken(ws.Token);

        await ReadJson(await owner.PostAsJsonAsync($"/api/projects/tasks/{taskId}/comments", new { content = "Megjegyzés" }));
        Assert.Equal(HttpStatusCode.NoContent, (await owner.DeleteAsync($"/api/projects/tasks/{taskId}")).StatusCode);

        var page = await ReadJson(await owner.GetAsync($"/api/projects/{projectId}/activity?page=1&limit=50"));
        var items = page.GetProperty("items").EnumerateArray().ToList();
        var actions = items.Select(a => a.GetProperty("action").GetString()).ToList();
        Assert.Contains("task_created", actions);
        Assert.Contains("comment_added", actions);
        Assert.Contains("task_deleted", actions);
        // Legújabb elöl (a created_at másodperc pontosságú, így az egy másodpercen belüli sorrend nem kötött).
        var times = items.Select(a => a.GetProperty("createdAt").GetDateTime()).ToList();
        Assert.True(times.Zip(times.Skip(1)).All(p => p.First >= p.Second), "A napló nem a legújabb bejegyzéssel kezdődik.");
        var deleted = items.Single(a => a.GetProperty("action").GetString() == "task_deleted");
        Assert.Contains("Napló", deleted.GetProperty("details").GetString());
        Assert.All(items, a => Assert.Equal(projectId, a.GetProperty("projectId").GetGuid()));

        await AssertError(await owner.GetAsync($"/api/projects/{projectId}/activity?limit=0"), HttpStatusCode.BadRequest);
    }

    [Fact]
    public async Task Activity_OutsiderCannotRead()
    {
        var ws = await CreateOwnerWithWorkspaceAsync();
        var projectId = await CreateProjectAsync(ws);
        var res = await WithToken((await RegisterUserAsync("az")).Token).GetAsync($"/api/projects/{projectId}/activity");
        Assert.True(res.StatusCode is HttpStatusCode.Forbidden or HttpStatusCode.NotFound, $"Kapott: {(int)res.StatusCode}");
    }

    // ---------- Kilépés a munkaterületből ----------

    [Fact]
    public async Task LeaveWorkspace_MemberLeaves_OwnerCannot()
    {
        var ws = await CreateOwnerWithWorkspaceAsync();
        var member = await RegisterUserAsync("lv");
        await AddMemberAsync(ws, member, TestData.RoleMember);

        Assert.Equal(HttpStatusCode.NoContent, (await WithToken(member.Token).PostAsync($"/api/workspaces/{ws.WorkspaceId}/leave", null)).StatusCode);

        var members = await (await WithToken(ws.Token).GetAsync($"/api/workspaces/{ws.WorkspaceId}/members")).Content.ReadAsStringAsync();
        Assert.DoesNotContain(member.Id.ToString(), members, StringComparison.OrdinalIgnoreCase);

        var switchBack = await WithToken(member.Token).PostAsync($"/api/workspaces/{ws.WorkspaceId}/switch", null);
        Assert.True(switchBack.StatusCode is HttpStatusCode.Forbidden or HttpStatusCode.NotFound, $"Kapott: {(int)switchBack.StatusCode}");

        await AssertError(await WithToken(member.Token).PostAsync($"/api/workspaces/{ws.WorkspaceId}/leave", null), HttpStatusCode.NotFound);
        await AssertError(await WithToken(ws.Owner.Token).PostAsync($"/api/workspaces/{ws.WorkspaceId}/leave", null), HttpStatusCode.Conflict);
    }

    // ---------- Profilkép ----------

    private static MultipartFormDataContent ImageForm(byte[] bytes, string fileName = "avatar.png", string contentType = "image/png")
    {
        var file = new ByteArrayContent(bytes);
        file.Headers.ContentType = new MediaTypeHeaderValue(contentType);
        return new MultipartFormDataContent { { file, "file", fileName } };
    }

    [Fact]
    public async Task Avatar_UploadServeAndDelete()
    {
        var user = await RegisterUserAsync("av");
        var client = WithToken(user.Token);

        var uploaded = await ReadJson(await client.PostAsync("/api/users/me/avatar", ImageForm(TinyPng)));
        var url = uploaded.GetProperty("avatarUrl").GetString()!;
        Assert.StartsWith($"/api/users/{user.Id}/avatar", url);

        var me = await ReadJson(await client.GetAsync("/api/users/me"));
        Assert.Contains(me.EnumerateObject(), p => p.Value.ValueKind == JsonValueKind.String && p.Value.GetString() == url);

        var served = await Anonymous().GetAsync(url);
        Assert.Equal(HttpStatusCode.OK, served.StatusCode);
        Assert.Equal("image/png", served.Content.Headers.ContentType?.MediaType);
        Assert.Equal(TinyPng, await served.Content.ReadAsByteArrayAsync());

        // A saját, verzióval ellátott cím a profil mentésekor is elfogadott.
        var name = me.GetProperty("name").GetString();
        Assert.True((await client.PutAsJsonAsync("/api/users/me", new { name, avatarURL = url })).IsSuccessStatusCode);

        Assert.Equal(HttpStatusCode.NoContent, (await client.DeleteAsync("/api/users/me/avatar")).StatusCode);
        await AssertError(await Anonymous().GetAsync($"/api/users/{user.Id}/avatar"), HttpStatusCode.NotFound);
    }

    [Fact]
    public async Task Avatar_RejectsNonImageAndOversize()
    {
        var client = WithToken((await RegisterUserAsync("avx")).Token);

        await AssertError(await client.PostAsync("/api/users/me/avatar",
            ImageForm("<svg onload=alert(1)>"u8.ToArray(), "evil.png")), HttpStatusCode.BadRequest);

        var big = new byte[2 * 1024 * 1024 + 10];
        TinyPng.CopyTo(big, 0);
        var res = await client.PostAsync("/api/users/me/avatar", ImageForm(big));
        Assert.True(res.StatusCode is HttpStatusCode.BadRequest or HttpStatusCode.RequestEntityTooLarge, $"Kapott: {(int)res.StatusCode}");
    }

    [Fact]
    public async Task Avatar_ForeignVersionedPathRejected()
    {
        var user = await RegisterUserAsync("avf");
        var other = await RegisterUserAsync("avg");
        var client = WithToken(user.Token);
        var name = (await ReadJson(await client.GetAsync("/api/users/me"))).GetProperty("name").GetString();

        await AssertError(await client.PutAsJsonAsync("/api/users/me", new { name, avatarURL = $"/api/users/{other.Id}/avatar?v=1" }), HttpStatusCode.BadRequest);
        await AssertError(await client.PutAsJsonAsync("/api/users/me", new { name, avatarURL = $"/api/users/{user.Id}/avatar/../../x" }), HttpStatusCode.BadRequest);
    }

    [Fact]
    public async Task Avatar_RequiresLogin()
    {
        var res = await Anonymous().PostAsync("/api/users/me/avatar", ImageForm(TinyPng));
        Assert.Equal(HttpStatusCode.Unauthorized, res.StatusCode);
    }

    // ---------- Meghívók kézbesítése ----------

    [Fact]
    public async Task Invitation_SendsLinkNotifiesAndListsDetails()
    {
        var ws = await CreateOwnerWithWorkspaceAsync();
        var invitee = await RegisterUserAsync("inv");

        var inv = await ReadJson(await WithToken(ws.Token).PostAsJsonAsync("/api/invitations",
            new { type = 1, targetId = ws.WorkspaceId, invitedEmail = invitee.Email, roleId = TestData.RoleMember }));
        var token = inv.GetProperty("token").GetString()!;

        Assert.Contains(ApiFactory.SentInvitationLinks, l => l.EndsWith($"/invite/{token}"));

        var notifications = await ReadJson(await WithToken(invitee.Token).GetAsync("/api/notifications"));
        Assert.Contains(notifications.GetProperty("items").EnumerateArray(),
            n => n.GetProperty("content").GetString()!.Contains(ws.Owner.Name));

        var mine = await ReadJson(await WithToken(invitee.Token).GetAsync("/api/invitations/my"));
        var row = mine.EnumerateArray().Single(i => i.GetProperty("token").GetString() == token);
        Assert.StartsWith("WS ", row.GetProperty("targetName").GetString());
        Assert.Equal(ws.Owner.Name, row.GetProperty("invitedByName").GetString());
        Assert.Equal("Member", row.GetProperty("roleName").GetString(), ignoreCase: true);
    }

    [Fact]
    public async Task Invitation_UnregisteredEmail_StillCreatedAndMailed()
    {
        var ws = await CreateOwnerWithWorkspaceAsync();
        var email = $"new{Guid.NewGuid():N}"[..16] + "@test.example.com";

        var inv = await ReadJson(await WithToken(ws.Token).PostAsJsonAsync("/api/invitations",
            new { type = 1, targetId = ws.WorkspaceId, invitedEmail = email, roleId = TestData.RoleViewer }));
        var token = inv.GetProperty("token").GetString()!;
        Assert.Contains(ApiFactory.SentInvitationLinks, l => l.EndsWith($"/invite/{token}"));

        var preview = await ReadJson(await Anonymous().GetAsync($"/api/invitations/token/{token}"));
        Assert.Equal(email, preview.GetProperty("invitedEmail").GetString());
    }
}
