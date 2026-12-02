using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using PROTOTYPE_backend.Tests.Infrastructure;
using Xunit;

namespace PROTOTYPE_backend.Tests;

public class ChatUnreadTests : ApiTestBase
{
    public ChatUnreadTests(ApiFactory factory) : base(factory) { }

    private async Task<(OwnedWorkspace ws, string memberToken, Guid roomId)> RoomWithMemberAsync()
    {
        var ws = await CreateOwnerWithWorkspaceAsync();
        var member = await RegisterUserAsync("rd");
        var memberToken = await AddMemberAsync(ws, member, TestData.RoleMember);
        var res = await WithToken(ws.Owner.Token).PostAsync(
            $"/api/chat/rooms/direct?workspaceId={ws.WorkspaceId}&targetUserId={member.Id}", null);
        return (ws, memberToken, (await ReadJson(res)).GetProperty("id").GetGuid());
    }

    private async Task<Guid> SendAsync(string token, Guid roomId, string text)
    {
        var res = await WithToken(token).PostAsJsonAsync($"/api/chat/rooms/{roomId}/messages", new { roomId, messageText = text });
        return (await ReadJson(res)).GetProperty("id").GetGuid();
    }

    private async Task<JsonElement> UnreadAsync(string token) =>
        await ReadJson(await WithToken(token).GetAsync("/api/chat/unread"));

    private async Task<int> UnreadCountAsync(string token) =>
        (await UnreadAsync(token)).GetProperty("totalCount").GetInt32();

    [Fact]
    public async Task Unread_CountsOthersMessages_NotOwn_AndMarkReadClears()
    {
        var (ws, memberToken, roomId) = await RoomWithMemberAsync();
        await SendAsync(ws.Owner.Token, roomId, "Első");
        await SendAsync(ws.Owner.Token, roomId, new string('a', 300));

        var summary = await UnreadAsync(memberToken);
        Assert.Equal(2, summary.GetProperty("totalCount").GetInt32());
        var room = Assert.Single(summary.GetProperty("rooms").EnumerateArray());
        Assert.Equal(roomId, room.GetProperty("roomId").GetGuid());
        Assert.Equal(2, room.GetProperty("unreadCount").GetInt32());
        var messages = summary.GetProperty("messages").EnumerateArray().ToList();
        Assert.Equal(2, messages.Count);
        Assert.All(messages, m => Assert.Equal(ws.Owner.Name, m.GetProperty("senderName").GetString()));
        Assert.Contains(messages, m => m.GetProperty("preview").GetString()!.Length == 141);
        Assert.Equal(0, await UnreadCountAsync(ws.Owner.Token));

        var read = await WithToken(memberToken).PostAsync($"/api/chat/rooms/{roomId}/read", null);
        Assert.Equal(HttpStatusCode.NoContent, read.StatusCode);
        Assert.Equal(0, await UnreadCountAsync(memberToken));

        // A következő másodpercben érkező üzenet ismét olvasatlan (a timestamp másodperc pontosságú).
        await Task.Delay(1100);
        await SendAsync(ws.Owner.Token, roomId, "Új");
        Assert.Equal(1, await UnreadCountAsync(memberToken));
    }

    [Fact]
    public async Task Unread_IgnoresDeletedMessages()
    {
        var (ws, memberToken, roomId) = await RoomWithMemberAsync();
        var id = await SendAsync(ws.Owner.Token, roomId, "Törlendő");
        Assert.Equal(1, await UnreadCountAsync(memberToken));

        await WithToken(ws.Owner.Token).DeleteAsync($"/api/chat/messages/{id}");

        Assert.Equal(0, await UnreadCountAsync(memberToken));
    }

    [Fact]
    public async Task MarkRead_AsNonMember_Returns403()
    {
        var (_, _, roomId) = await RoomWithMemberAsync();
        var outsider = await RegisterUserAsync("out");

        var res = await WithToken(outsider.Token).PostAsync($"/api/chat/rooms/{roomId}/read", null);

        await AssertError(res, HttpStatusCode.Forbidden, "NINCS_JOGOSULTSAG");
        Assert.Equal(0, await UnreadCountAsync(outsider.Token));
    }

    [Fact]
    public async Task Unread_Anonymous_Returns401()
    {
        await AssertError(await Anonymous().GetAsync("/api/chat/unread"), HttpStatusCode.Unauthorized, "NINCS_HITELESITVE");
    }
}
