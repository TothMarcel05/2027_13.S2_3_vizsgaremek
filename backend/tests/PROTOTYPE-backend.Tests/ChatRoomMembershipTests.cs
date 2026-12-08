using System.Net;
using System.Net.Http.Json;
using PROTOTYPE_backend.Tests.Infrastructure;
using Xunit;

namespace PROTOTYPE_backend.Tests;

/// <summary>
/// Csevegőszobák tagságának kezelése (B8): tagok felvétele / eltávolítása, kilépés.
/// Az eltávolított tag azonnal elveszíti a szoba üzeneteihez való hozzáférést.
/// </summary>
public class ChatRoomMembershipTests : ApiTestBase
{
    public ChatRoomMembershipTests(ApiFactory factory) : base(factory) { }

    private async Task<Guid> CreateRoomAsync(OwnedWorkspace ws, params Guid[] memberIds)
    {
        var res = await WithToken(ws.Token).PostAsJsonAsync("/api/chat/rooms",
            new { workspaceId = ws.WorkspaceId, name = "Csapat", type = 2, isPrivate = true, memberUserIds = memberIds });
        Assert.Equal(HttpStatusCode.Created, res.StatusCode);
        return (await ReadJson(res)).GetProperty("id").GetGuid();
    }

    private async Task<bool> SeesRoomAsync(string token, Guid workspaceId, Guid roomId)
    {
        var res = await WithToken(token).GetAsync($"/api/chat/rooms?workspaceId={workspaceId}");
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        return (await ReadJson(res)).EnumerateArray().Any(r => r.GetProperty("id").GetGuid() == roomId);
    }

    [Fact]
    public async Task AddMembers_AsOwner_MemberGetsAccess()
    {
        var ws = await CreateOwnerWithWorkspaceAsync();
        var user = await RegisterUserAsync("chatadd");
        var userToken = await AddMemberAsync(ws, user, TestData.RoleMember);
        var roomId = await CreateRoomAsync(ws);
        Assert.False(await SeesRoomAsync(userToken, ws.WorkspaceId, roomId));

        var res = await WithToken(ws.Token).PostAsJsonAsync($"/api/chat/rooms/{roomId}/members", new { userIds = new[] { user.Id } });

        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        Assert.True(await SeesRoomAsync(userToken, ws.WorkspaceId, roomId));
        Assert.Equal(HttpStatusCode.OK, (await WithToken(userToken).GetAsync($"/api/chat/rooms/{roomId}/messages")).StatusCode);
    }

    [Fact]
    public async Task AddMembers_UserOutsideWorkspace_Returns400()
    {
        var ws = await CreateOwnerWithWorkspaceAsync();
        var outsider = await RegisterUserAsync("chatout");
        var roomId = await CreateRoomAsync(ws);

        var res = await WithToken(ws.Token).PostAsJsonAsync($"/api/chat/rooms/{roomId}/members", new { userIds = new[] { outsider.Id } });

        await AssertError(res, HttpStatusCode.BadRequest);
    }

    [Fact]
    public async Task AddMembers_NothingNew_Returns400()
    {
        var ws = await CreateOwnerWithWorkspaceAsync();
        var roomId = await CreateRoomAsync(ws);

        var res = await WithToken(ws.Token).PostAsJsonAsync($"/api/chat/rooms/{roomId}/members", new { userIds = new[] { ws.Owner.Id } });

        await AssertError(res, HttpStatusCode.BadRequest);
    }

    [Fact]
    public async Task AddMembers_AsViewer_Returns403()
    {
        var ws = await CreateOwnerWithWorkspaceAsync();
        var viewer = await RegisterUserAsync("chatview");
        var viewerToken = await AddMemberAsync(ws, viewer, TestData.RoleViewer);
        var other = await RegisterUserAsync("chatoth");
        await AddMemberAsync(ws, other, TestData.RoleMember);
        var roomId = await CreateRoomAsync(ws, viewer.Id);

        var res = await WithToken(viewerToken).PostAsJsonAsync($"/api/chat/rooms/{roomId}/members", new { userIds = new[] { other.Id } });

        await AssertError(res, HttpStatusCode.Forbidden);
    }

    [Fact]
    public async Task AddMembers_FromOtherWorkspace_Returns403()
    {
        var ws = await CreateOwnerWithWorkspaceAsync();
        var roomId = await CreateRoomAsync(ws);
        var stranger = await CreateOwnerWithWorkspaceAsync();

        var res = await WithToken(stranger.Token).PostAsJsonAsync($"/api/chat/rooms/{roomId}/members", new { userIds = new[] { stranger.Owner.Id } });

        await AssertError(res, HttpStatusCode.Forbidden);
    }

    [Fact]
    public async Task RemoveMember_LosesAccessImmediately()
    {
        var ws = await CreateOwnerWithWorkspaceAsync();
        var user = await RegisterUserAsync("chatrem");
        var userToken = await AddMemberAsync(ws, user, TestData.RoleMember);
        var roomId = await CreateRoomAsync(ws, user.Id);
        Assert.True(await SeesRoomAsync(userToken, ws.WorkspaceId, roomId));

        var res = await WithToken(ws.Token).DeleteAsync($"/api/chat/rooms/{roomId}/members/{user.Id}");

        Assert.Equal(HttpStatusCode.NoContent, res.StatusCode);
        Assert.False(await SeesRoomAsync(userToken, ws.WorkspaceId, roomId));
        await AssertError(await WithToken(userToken).GetAsync($"/api/chat/rooms/{roomId}/messages"), HttpStatusCode.Forbidden);
        var send = await WithToken(userToken).PostAsJsonAsync($"/api/chat/rooms/{roomId}/messages", new { roomId, messageText = "hello" });
        Assert.Equal(HttpStatusCode.Forbidden, send.StatusCode);
    }

    [Fact]
    public async Task RemoveMember_NotInRoom_Returns404()
    {
        var ws = await CreateOwnerWithWorkspaceAsync();
        var user = await RegisterUserAsync("chatnot");
        await AddMemberAsync(ws, user, TestData.RoleMember);
        var roomId = await CreateRoomAsync(ws);

        await AssertError(await WithToken(ws.Token).DeleteAsync($"/api/chat/rooms/{roomId}/members/{user.Id}"), HttpStatusCode.NotFound);
    }

    [Fact]
    public async Task Leave_AsViewerMember_Returns204()
    {
        var ws = await CreateOwnerWithWorkspaceAsync();
        var viewer = await RegisterUserAsync("chatleave");
        var viewerToken = await AddMemberAsync(ws, viewer, TestData.RoleViewer);
        var roomId = await CreateRoomAsync(ws, viewer.Id);

        Assert.Equal(HttpStatusCode.NoContent, (await WithToken(viewerToken).PostAsync($"/api/chat/rooms/{roomId}/leave", null)).StatusCode);
        Assert.False(await SeesRoomAsync(viewerToken, ws.WorkspaceId, roomId));

        // Másodszor már nem tag.
        await AssertError(await WithToken(viewerToken).PostAsync($"/api/chat/rooms/{roomId}/leave", null), HttpStatusCode.NotFound);
    }

    [Fact]
    public async Task RemoveSelf_ViaMembersRoute_IsLeave()
    {
        var ws = await CreateOwnerWithWorkspaceAsync();
        var viewer = await RegisterUserAsync("chatself");
        var viewerToken = await AddMemberAsync(ws, viewer, TestData.RoleViewer);
        var roomId = await CreateRoomAsync(ws, viewer.Id);

        Assert.Equal(HttpStatusCode.NoContent, (await WithToken(viewerToken).DeleteAsync($"/api/chat/rooms/{roomId}/members/{viewer.Id}")).StatusCode);
        Assert.False(await SeesRoomAsync(viewerToken, ws.WorkspaceId, roomId));
    }

    [Fact]
    public async Task DirectRoom_MembershipCannotChange_Returns400()
    {
        var ws = await CreateOwnerWithWorkspaceAsync();
        var user = await RegisterUserAsync("chatdir");
        var userToken = await AddMemberAsync(ws, user, TestData.RoleMember);
        var other = await RegisterUserAsync("chatdir2");
        await AddMemberAsync(ws, other, TestData.RoleMember);
        var direct = await WithToken(ws.Token).PostAsync($"/api/chat/rooms/direct?workspaceId={ws.WorkspaceId}&targetUserId={user.Id}", null);
        Assert.Equal(HttpStatusCode.OK, direct.StatusCode);
        var roomId = (await ReadJson(direct)).GetProperty("id").GetGuid();

        await AssertError(await WithToken(ws.Token).PostAsJsonAsync($"/api/chat/rooms/{roomId}/members", new { userIds = new[] { other.Id } }), HttpStatusCode.BadRequest);
        await AssertError(await WithToken(userToken).PostAsync($"/api/chat/rooms/{roomId}/leave", null), HttpStatusCode.BadRequest);
    }

    [Fact]
    public async Task UnknownRoom_Returns404()
    {
        var ws = await CreateOwnerWithWorkspaceAsync();

        await AssertError(await WithToken(ws.Token).PostAsJsonAsync($"/api/chat/rooms/{Guid.NewGuid()}/members", new { userIds = new[] { ws.Owner.Id } }), HttpStatusCode.NotFound);
        await AssertError(await WithToken(ws.Token).PostAsync($"/api/chat/rooms/{Guid.NewGuid()}/leave", null), HttpStatusCode.NotFound);
    }

    [Fact]
    public async Task Anonymous_Returns401()
    {
        var roomId = Guid.NewGuid();
        Assert.Equal(HttpStatusCode.Unauthorized, (await Anonymous().PostAsync($"/api/chat/rooms/{roomId}/leave", null)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await Anonymous().DeleteAsync($"/api/chat/rooms/{roomId}/members/{Guid.NewGuid()}")).StatusCode);
    }
}
