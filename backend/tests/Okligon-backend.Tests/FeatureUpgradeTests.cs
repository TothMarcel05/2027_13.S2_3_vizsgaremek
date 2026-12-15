using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Okligon_backend.Data;
using Okligon_backend.Services.Notification;
using Okligon_backend.Tests.Infrastructure;
using Xunit;

namespace Okligon_backend.Tests;

/// <summary>Közös segédek: tag felvétele, feltöltés, értesítések lekérése.</summary>
public abstract class FeatureTestBase : ApiTestBase
{
    protected FeatureTestBase(ApiFactory factory) : base(factory) { }

    protected async Task<(TestUser User, string Token)> JoinAsync(OwnedWorkspace ws, Guid roleId)
    {
        var user = await RegisterUserAsync();
        return (user, await AddMemberAsync(ws, user, roleId));
    }

    protected async Task<Guid> UploadAsync(string token, Guid workspaceId, string name = "irat.txt", Guid? parentId = null)
    {
        var form = new MultipartFormDataContent
        {
            { new StringContent(workspaceId.ToString()), "WorkspaceId" },
            { new StringContent(Guid.Empty.ToString()), "UserId" },
            { new ByteArrayContent(Encoding.UTF8.GetBytes("tartalom")), "File", name },
        };
        if (parentId.HasValue) form.Add(new StringContent(parentId.Value.ToString()), "ParentId");
        var res = await WithToken(token).PostAsync("/api/storage/upload", form);
        Assert.Equal(HttpStatusCode.Created, res.StatusCode);
        return (await ReadJson(res)).GetProperty("id").GetGuid();
    }

    protected async Task<List<JsonElement>> NotificationsAsync(TestUser user, string type)
    {
        var res = await WithToken(user.Token).GetAsync("/api/notifications?page=1&limit=100");
        return (await ReadJson(res)).GetProperty("items").EnumerateArray()
            .Where(n => n.GetProperty("type").GetString() == type)
            .ToList();
    }

    protected async Task AddToProjectAsync(OwnedWorkspace ws, Guid projectId, Guid userId, params Guid[] roleIds)
    {
        var res = await WithToken(ws.Token).PutAsJsonAsync($"/api/projects/{projectId}/members/{userId}", new { roleIds });
        Assert.True(res.IsSuccessStatusCode, await res.Content.ReadAsStringAsync());
    }
}

public class OwnerPermissionTests : FeatureTestBase
{
    public OwnerPermissionTests(ApiFactory factory) : base(factory) { }

    /// <summary>Tag feltölt, majd Viewerré fokozzák le: a szerepköre már csak olvasást ad.</summary>
    private async Task<(OwnedWorkspace Ws, TestUser User, string Token, Guid Folder, Guid File)> DemotedOwnerAsync()
    {
        var ws = await CreateOwnerWithWorkspaceAsync();
        var (user, token) = await JoinAsync(ws, TestData.RoleMember);
        var folderRes = await WithToken(token).PostAsJsonAsync("/api/storage/folders", new { workspaceId = ws.WorkspaceId, folderName = "Saját mappa" });
        var folder = (await ReadJson(folderRes)).GetProperty("id").GetGuid();
        var file = await UploadAsync(token, ws.WorkspaceId);

        var demote = await WithToken(ws.Token).PutAsJsonAsync($"/api/workspaces/{ws.WorkspaceId}/members/{user.Id}", new { roleId = TestData.RoleViewer });
        Assert.Equal(HttpStatusCode.OK, demote.StatusCode);
        return (ws, user, await WorkspaceTokenAsync(user.Email, user.Password, ws.WorkspaceId, cache: false), folder, file);
    }

    [Fact]
    public async Task Owner_KeepsFullControl_AfterLosingRolePermissions()
    {
        var (ws, _, token, folder, file) = await DemotedOwnerAsync();
        var client = WithToken(token);

        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync($"/api/storage/nodes/{file}/download")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await client.PutAsJsonAsync("/api/storage/nodes/change-data",
            new { workspaceId = ws.WorkspaceId, nodeId = file, name = "uj-nev.txt" })).StatusCode);
        Assert.True((await client.PutAsJsonAsync($"/api/storage/nodes/{file}/move", new { parentId = folder })).IsSuccessStatusCode);
        Assert.True((await client.PutAsJsonAsync($"/api/storage/nodes/{file}/roles", new { roleIds = new[] { TestData.RoleViewer } })).IsSuccessStatusCode);
        // Saját mappába a tulajdonos továbbra is tölthet fel.
        await UploadAsync(token, ws.WorkspaceId, "masik.txt", folder);

        Assert.True((await client.DeleteAsync($"/api/storage/nodes/{file}")).IsSuccessStatusCode);
        var trash = await ReadJson(await client.GetAsync("/api/storage/trash"));
        Assert.Contains(trash.EnumerateArray(), i => i.GetProperty("entityId").GetString() == file.ToString());
        var restore = await client.PostAsJsonAsync("/api/storage/restore", new { entityName = "StorageNode", entityId = file.ToString() });
        Assert.True(restore.IsSuccessStatusCode, await restore.Content.ReadAsStringAsync());
    }

    [Fact]
    public async Task Ownership_DoesNotExtend_ToOtherPeoplesItems()
    {
        var (ws, _, token, _, _) = await DemotedOwnerAsync();
        var foreign = await UploadAsync(ws.Token, ws.WorkspaceId, "gazdae.txt");
        var client = WithToken(token);

        await AssertError(await client.DeleteAsync($"/api/storage/nodes/{foreign}"), HttpStatusCode.Forbidden, "NINCS_JOGOSULTSAG");
        await AssertError(await client.PutAsJsonAsync($"/api/storage/nodes/{foreign}/move", new { parentId = (Guid?)null }), HttpStatusCode.Forbidden, "NINCS_JOGOSULTSAG");
        await AssertError(await client.PutAsJsonAsync($"/api/storage/nodes/{foreign}/roles", new { roleIds = Array.Empty<Guid>() }), HttpStatusCode.Forbidden, "NINCS_JOGOSULTSAG");
    }

    [Fact]
    public async Task Ownership_Ends_WhenTheUserLeavesTheWorkspace()
    {
        var (ws, user, token, _, file) = await DemotedOwnerAsync();
        Assert.True((await WithToken(ws.Token).DeleteAsync($"/api/workspaces/{ws.WorkspaceId}/members/{user.Id}")).IsSuccessStatusCode);

        // A törlés joga csak a tulajdonjogból jöhetett, ezért a régi tokennel sem jár tovább.
        await AssertError(await WithToken(token).DeleteAsync($"/api/storage/nodes/{file}"), HttpStatusCode.Forbidden, "NINCS_JOGOSULTSAG");
        // Munkaterület-token nélkül (újat már nem kaphat) a letöltés sem megy.
        await AssertError(await WithToken(user.Token).GetAsync($"/api/storage/nodes/{file}/download"), HttpStatusCode.Forbidden, "NINCS_JOGOSULTSAG");
    }
}

public class TermsAcceptanceTests : ApiTestBase
{
    public TermsAcceptanceTests(ApiFactory factory) : base(factory) { }

    private Task<HttpResponseMessage> RegisterAsync(string name, bool acceptTerms, string? termsVersion) =>
        Anonymous().PostAsJsonAsync("/api/auth/register",
            new { username = name, password = "Jelszo1234!", email = $"{name}@test.example.com", acceptTerms, termsVersion });

    private static string NewName() => $"tos{Guid.NewGuid():N}"[..13];

    [Theory]
    [InlineData(false, "1.0")]
    [InlineData(true, "0.9")]
    public async Task Register_WithoutValidAcceptance_IsRejected_AndCreatesNoAccount(bool accept, string version)
    {
        var name = NewName();

        await AssertError(await RegisterAsync(name, accept, version), HttpStatusCode.BadRequest, "ERVENYTELEN_KERES");

        using var scope = Factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        Assert.False(await db.AppUsers.AnyAsync(u => u.Name == name));
    }

    [Fact]
    public async Task Register_WithAcceptance_StoresTimestampAndVersion()
    {
        var name = NewName();

        Assert.Equal(HttpStatusCode.Created, (await RegisterAsync(name, true, "1.0")).StatusCode);

        using var scope = Factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var user = await db.AppUsers.SingleAsync(u => u.Name == name);
        Assert.NotNull(user.TermsAcceptedAt);
        Assert.Equal("1.0", user.TermsVersion);
    }

    [Fact]
    public async Task Terms_ArePublic()
    {
        var json = await ReadJson(await Anonymous().GetAsync("/api/terms"));

        Assert.Equal("1.0", json.GetProperty("version").GetString());
    }
}

public class BroadcastNotificationTests : FeatureTestBase
{
    public BroadcastNotificationTests(ApiFactory factory) : base(factory) { }

    private async Task<(OwnedWorkspace Ws, Guid Project, TestUser Member, string MemberToken, TestUser Viewer)> ProjectAsync()
    {
        var ws = await CreateOwnerWithWorkspaceAsync();
        var project = await CreateProjectAsync(ws);
        var (member, memberToken) = await JoinAsync(ws, TestData.RoleMember);
        var (viewer, _) = await JoinAsync(ws, TestData.RoleViewer);
        await AddToProjectAsync(ws, project, member.Id, TestData.RoleMember);
        await AddToProjectAsync(ws, project, viewer.Id, TestData.RoleViewer);
        return (ws, project, member, memberToken, viewer);
    }

    private Task<HttpResponseMessage> SendAsync(string token, Guid project, object body) =>
        WithToken(token).PostAsJsonAsync($"/api/projects/{project}/notifications", body);

    private async Task<int> RecipientsAsync(HttpResponseMessage res)
    {
        Assert.Equal(HttpStatusCode.Created, res.StatusCode);
        return (await ReadJson(res)).GetProperty("recipientCount").GetInt32();
    }

    [Fact]
    public async Task Broadcast_ToEveryone_ReachesAllParticipantsButNotTheSender()
    {
        var (ws, project, member, _, viewer) = await ProjectAsync();

        Assert.Equal(2, await RecipientsAsync(await SendAsync(ws.Token, project, new { target = "all", message = "Holnap demó" })));

        foreach (var user in new[] { member, viewer })
        {
            var note = Assert.Single(await NotificationsAsync(user, "broadcast"));
            Assert.Contains("Holnap demó", note.GetProperty("content").GetString());
            Assert.Equal(project.ToString(), note.GetProperty("referenceId").GetString());
        }
        Assert.Empty(await NotificationsAsync(ws.Owner, "broadcast"));
    }

    [Fact]
    public async Task Broadcast_ToRoles_AndToUsers_ReachesOnlyTheTargets()
    {
        var (ws, project, member, _, viewer) = await ProjectAsync();

        Assert.Equal(1, await RecipientsAsync(await SendAsync(ws.Token, project, new { target = "roles", message = "szerepkörnek", roleIds = new[] { TestData.RoleViewer } })));
        Assert.Equal(1, await RecipientsAsync(await SendAsync(ws.Token, project, new { target = "users", message = "személynek", userIds = new[] { member.Id } })));

        Assert.Contains("szerepkörnek", Assert.Single(await NotificationsAsync(viewer, "broadcast")).GetProperty("content").GetString());
        Assert.Contains("személynek", Assert.Single(await NotificationsAsync(member, "broadcast")).GetProperty("content").GetString());
    }

    [Fact]
    public async Task Broadcast_WithoutPermission_Returns403()
    {
        var (_, project, _, memberToken, _) = await ProjectAsync();

        await AssertError(await SendAsync(memberToken, project, new { target = "all", message = "tilos" }), HttpStatusCode.Forbidden, "NINCS_JOGOSULTSAG");
        var targets = await ReadJson(await WithToken(memberToken).GetAsync($"/api/projects/{project}/notifications/targets"));
        Assert.False(targets.GetProperty("canSend").GetBoolean());
    }

    [Theory]
    [InlineData("all", "")]
    [InlineData("roles", "nincs szerepkör megadva")]
    [InlineData("senki", "rossz cél")]
    public async Task Broadcast_InvalidRequest_Returns400(string target, string message)
    {
        var (ws, project, _, _, _) = await ProjectAsync();

        var res = await SendAsync(ws.Token, project, new { target, message });

        Assert.Equal(HttpStatusCode.BadRequest, res.StatusCode);
    }

    [Fact]
    public async Task Broadcast_ToSomeoneOutsideTheProject_Returns400()
    {
        var (ws, project, _, _, _) = await ProjectAsync();

        await AssertError(await SendAsync(ws.Token, project, new { target = "users", message = "x", userIds = new[] { TestData.OutsiderId } }),
            HttpStatusCode.BadRequest, "ERVENYTELEN_KERES");
    }
}

public class DeadlineReminderTests : FeatureTestBase
{
    public DeadlineReminderTests(ApiFactory factory) : base(factory) { }

    private async Task<int> RunAsync()
    {
        using var scope = Factory.Services.CreateScope();
        return await scope.ServiceProvider.GetRequiredService<IDeadlineReminderService>()
            .SendDueRemindersAsync(DateTime.UtcNow, TimeSpan.FromHours(24));
    }

    [Fact]
    public async Task TaskAndEventDeadlines_AreRemindedExactlyOnce()
    {
        var ws = await CreateOwnerWithWorkspaceAsync();
        var project = await CreateProjectAsync(ws);
        var soon = await WithToken(ws.Token).PostAsJsonAsync($"/api/projects/{project}/task",
            new { title = "Ma esedékes", priority = 2, dueDate = DateTime.UtcNow.Date });
        Assert.Equal(HttpStatusCode.Created, soon.StatusCode);
        var later = await WithToken(ws.Token).PostAsJsonAsync($"/api/projects/{project}/task",
            new { title = "Jövő havi", priority = 2, dueDate = DateTime.UtcNow.Date.AddDays(30) });
        Assert.Equal(HttpStatusCode.Created, later.StatusCode);
        var meeting = await WithToken(ws.Token).PostAsJsonAsync("/api/calendar",
            new { title = "Egyeztetés", startTime = DateTime.UtcNow.AddHours(2), endTime = DateTime.UtcNow.AddHours(3) });
        Assert.True(meeting.IsSuccessStatusCode, await meeting.Content.ReadAsStringAsync());

        await RunAsync();
        await RunAsync();

        var notes = (await NotificationsAsync(ws.Owner, "deadline")).Select(n => n.GetProperty("content").GetString()!).ToList();
        Assert.Equal(2, notes.Count);
        Assert.Contains(notes, c => c.Contains("Ma esedékes"));
        Assert.Contains(notes, c => c.Contains("Egyeztetés"));
    }
}

public class ChatNotificationTests : FeatureTestBase
{
    public ChatNotificationTests(ApiFactory factory) : base(factory) { }

    private async Task<(OwnedWorkspace Ws, TestUser Member, Guid Room)> RoomAsync()
    {
        var ws = await CreateOwnerWithWorkspaceAsync();
        var (member, _) = await JoinAsync(ws, TestData.RoleMember);
        var room = await WithToken(ws.Token).PostAsJsonAsync("/api/chat/rooms",
            new { workspaceId = ws.WorkspaceId, name = "Csapat", type = 2, memberUserIds = new[] { member.Id } });
        Assert.Equal(HttpStatusCode.Created, room.StatusCode);
        return (ws, member, (await ReadJson(room)).GetProperty("id").GetGuid());
    }

    private async Task PostAsync(OwnedWorkspace ws, Guid room, string text)
    {
        var res = await WithToken(ws.Token).PostAsJsonAsync($"/api/chat/rooms/{room}/messages", new { roomId = room, messageText = text });
        Assert.True(res.IsSuccessStatusCode, await res.Content.ReadAsStringAsync());
    }

    [Fact]
    public async Task NewMessages_GiveOneUnreadNotificationPerRoom_AndReadingClearsIt()
    {
        var (ws, member, room) = await RoomAsync();

        await PostAsync(ws, room, "első");
        await PostAsync(ws, room, "második");

        var note = Assert.Single(await NotificationsAsync(member, "chat_message"));
        Assert.Contains("második", note.GetProperty("content").GetString());
        Assert.False(note.GetProperty("isRead").GetBoolean());
        Assert.Empty(await NotificationsAsync(ws.Owner, "chat_message"));

        Assert.True((await WithToken(member.Token).PostAsync($"/api/chat/rooms/{room}/read", null)).IsSuccessStatusCode);
        Assert.True(Assert.Single(await NotificationsAsync(member, "chat_message")).GetProperty("isRead").GetBoolean());
    }

    [Fact]
    public async Task MutedRoom_CreatesNoNotification()
    {
        var (ws, member, room) = await RoomAsync();
        var mute = await WithToken(member.Token).PutAsJsonAsync($"/api/chat/rooms/{room}/mute", new { muted = true });
        Assert.Equal(HttpStatusCode.NoContent, mute.StatusCode);

        await PostAsync(ws, room, "csendben");

        Assert.Empty(await NotificationsAsync(member, "chat_message"));
    }
}

public class InteractionNotificationTests : FeatureTestBase
{
    public InteractionNotificationTests(ApiFactory factory) : base(factory) { }

    [Fact]
    public async Task SharingAFileWithARole_NotifiesItsHolders()
    {
        var ws = await CreateOwnerWithWorkspaceAsync();
        var (viewer, _) = await JoinAsync(ws, TestData.RoleViewer);
        var (member, _) = await JoinAsync(ws, TestData.RoleMember);
        var file = await UploadAsync(ws.Token, ws.WorkspaceId, "terv.txt");

        var res = await WithToken(ws.Token).PutAsJsonAsync($"/api/storage/nodes/{file}/roles", new { roleIds = new[] { TestData.RoleViewer } });
        Assert.True(res.IsSuccessStatusCode);

        var note = Assert.Single(await NotificationsAsync(viewer, "file_shared"));
        Assert.Contains("terv.txt", note.GetProperty("content").GetString());
        Assert.Empty(await NotificationsAsync(member, "file_shared"));
    }

    [Fact]
    public async Task RoleChanges_InWorkspaceAndProject_AndRemoval_AreNotified()
    {
        var ws = await CreateOwnerWithWorkspaceAsync();
        var project = await CreateProjectAsync(ws);
        var (member, _) = await JoinAsync(ws, TestData.RoleMember);

        Assert.True((await WithToken(ws.Token).PutAsJsonAsync($"/api/workspaces/{ws.WorkspaceId}/members/{member.Id}",
            new { roleId = TestData.RoleViewer })).IsSuccessStatusCode);
        Assert.Single(await NotificationsAsync(member, "role_assigned"));

        await AddToProjectAsync(ws, project, member.Id, TestData.RoleViewer);
        Assert.Equal(2, (await NotificationsAsync(member, "role_assigned")).Count);

        Assert.True((await WithToken(ws.Token).DeleteAsync($"/api/workspaces/{ws.WorkspaceId}/members/{member.Id}")).IsSuccessStatusCode);
        Assert.NotEmpty(await NotificationsAsync(member, "access_removed"));
    }
}
