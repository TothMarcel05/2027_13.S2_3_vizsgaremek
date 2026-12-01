using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using PROTOTYPE_backend.Tests.Infrastructure;
using Xunit;

namespace PROTOTYPE_backend.Tests;

/// <summary>A projekt 5 karakteres kódja és színe: ellenőrzés, normalizálás, visszaadás.</summary>
public class ProjectVisualTests : ApiTestBase
{
    public ProjectVisualTests(ApiFactory factory) : base(factory) { }

    private static void AssertVisual(JsonElement json, string code, string color, string codeKey = "code", string colorKey = "color")
    {
        Assert.Equal(code, json.GetProperty(codeKey).GetString());
        Assert.Equal(color, json.GetProperty(colorKey).GetString());
    }

    [Fact]
    public async Task Create_NormalizesAndEveryProjectReadReturnsIt()
    {
        var ws = await CreateOwnerWithWorkspaceAsync();
        var client = WithToken(ws.Token);

        var created = await ReadJson(await client.PostAsJsonAsync($"/api/workspaces/{ws.WorkspaceId}/project",
            new { name = "Portál", code = " web01 ", color = "#5c8a72" }));
        AssertVisual(created, "WEB01", "#5C8A72");
        var id = created.GetProperty("projectId").GetGuid();

        AssertVisual(await ReadJson(await client.GetAsync($"/api/projects/{id}")), "WEB01", "#5C8A72");

        foreach (var url in new[] { $"/api/workspaces/{ws.WorkspaceId}/projects", $"/api/projects/{ws.WorkspaceId}/projects" })
        {
            var list = await ReadJson(await client.GetAsync(url));
            AssertVisual(Assert.Single(list.EnumerateArray()), "WEB01", "#5C8A72");
        }
    }

    [Fact]
    public async Task Create_WithoutColor_UsesDefault()
    {
        var ws = await CreateOwnerWithWorkspaceAsync();
        var created = await ReadJson(await WithToken(ws.Token).PostAsJsonAsync($"/api/workspaces/{ws.WorkspaceId}/project",
            new { name = "Alap", code = "ABCDE" }));

        AssertVisual(created, "ABCDE", "#C87D55");
    }

    [Theory]
    [InlineData(null, "#C87D55")]
    [InlineData("", "#C87D55")]
    [InlineData("WEB1", "#C87D55")]
    [InlineData("WEB012", "#C87D55")]
    [InlineData("WEB-1", "#C87D55")]
    [InlineData("ÁBCDE", "#C87D55")]
    [InlineData("WEB01", "")]
    [InlineData("WEB01", "red")]
    [InlineData("WEB01", "#FFF")]
    [InlineData("WEB01", "C87D55")]
    [InlineData("WEB01", "#GGGGGG")]
    public async Task Create_InvalidCodeOrColor_Returns400(string? code, string color)
    {
        var ws = await CreateOwnerWithWorkspaceAsync();
        var res = await WithToken(ws.Token).PostAsJsonAsync($"/api/workspaces/{ws.WorkspaceId}/project",
            new { name = "Hibás", code, color });

        await AssertError(res, HttpStatusCode.BadRequest, "ERVENYTELEN_KERES");
    }

    [Fact]
    public async Task Update_ChangesOrKeepsTheValues_AndRejectsInvalidOnes()
    {
        var ws = await CreateOwnerWithWorkspaceAsync();
        var client = WithToken(ws.Token);
        var id = await CreateProjectAsync(ws);
        var url = $"/api/projects/{id}";

        var changed = await ReadJson(await client.PutAsJsonAsync(url,
            new { name = "Átnevezett", status = 2, code = "new22", color = "#a8503a" }));
        AssertVisual(changed, "NEW22", "#A8503A");

        var kept = await ReadJson(await client.PutAsJsonAsync(url, new { name = "Megint", status = 2 }));
        AssertVisual(kept, "NEW22", "#A8503A");

        await AssertError(await client.PutAsJsonAsync(url, new { name = "Nem menthető", status = 2, code = "NO" }),
            HttpStatusCode.BadRequest, "ERVENYTELEN_KERES");
        var after = await ReadJson(await client.GetAsync(url));
        Assert.Equal("Megint", after.GetProperty("projectName").GetString());
        AssertVisual(after, "NEW22", "#A8503A");
    }

    [Fact]
    public async Task ChatRooms_ReturnTheLinkedProjectsVisual()
    {
        var ws = await CreateOwnerWithWorkspaceAsync();
        var client = WithToken(ws.Token);
        var projectId = await CreateProjectAsync(ws);

        var linked = await ReadJson(await client.PostAsJsonAsync("/api/chat/rooms",
            new { workspaceId = ws.WorkspaceId, name = "Csatorna", type = 3, projectId }));
        AssertVisual(linked, "TEST1", "#C87D55", "projectCode", "projectColor");

        var general = await ReadJson(await client.PostAsJsonAsync("/api/chat/rooms",
            new { workspaceId = ws.WorkspaceId, name = "Általános", type = 3 }));
        Assert.Equal(JsonValueKind.Null, general.GetProperty("projectCode").ValueKind);
        Assert.Equal(JsonValueKind.Null, general.GetProperty("projectColor").ValueKind);

        var rooms = (await ReadJson(await client.GetAsync($"/api/chat/rooms?workspaceId={ws.WorkspaceId}")))
            .EnumerateArray().ToDictionary(r => r.GetProperty("id").GetGuid());
        AssertVisual(rooms[linked.GetProperty("id").GetGuid()], "TEST1", "#C87D55", "projectCode", "projectColor");
        Assert.Equal(JsonValueKind.Null, rooms[general.GetProperty("id").GetGuid()].GetProperty("projectCode").ValueKind);
    }
}
