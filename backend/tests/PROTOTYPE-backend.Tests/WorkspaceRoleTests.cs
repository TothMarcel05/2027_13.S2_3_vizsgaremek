using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using PROTOTYPE_backend.Tests.Infrastructure;
using Xunit;

namespace PROTOTYPE_backend.Tests;

/// <summary>Munkaterület-specifikus (egyedi) szerepkörök: izoláció, létrehozás, szerkesztés, alapértelmezett szerepkörök védelme.</summary>
public class WorkspaceRoleTests : ApiTestBase
{
    public WorkspaceRoleTests(ApiFactory factory) : base(factory) { }

    private static string RolesUrl(Guid ws) => $"/api/workspaces/{ws}/roles";

    private async Task<Guid> CreateRoleAsync(OwnedWorkspace ws, string? name = null, params string[] permissions)
    {
        var res = await WithToken(ws.Token).PostAsJsonAsync(RolesUrl(ws.WorkspaceId),
            new { name = name ?? $"Egyedi {Guid.NewGuid():N}"[..20], permissions });
        Assert.Equal(HttpStatusCode.Created, res.StatusCode);
        return (await ReadJson(res)).GetProperty("roleId").GetGuid();
    }

    private async Task<JsonElement> ListRolesAsync(OwnedWorkspace ws) =>
        await ReadJson(await WithToken(ws.Token).GetAsync(RolesUrl(ws.WorkspaceId)));

    private static JsonElement? Find(JsonElement list, Guid roleId) =>
        list.EnumerateArray().Where(r => r.GetProperty("roleId").GetGuid() == roleId)
            .Select(r => (JsonElement?)r).FirstOrDefault();

    [Fact]
    public async Task List_ReturnsDefaultRoles_MarkedDefault_AndOwnCustomRoles()
    {
        var ws = await CreateOwnerWithWorkspaceAsync();
        var custom = await CreateRoleAsync(ws, null, "storage.read");

        var list = await ListRolesAsync(ws);

        var owner = Find(list, TestData.RoleOwner)!.Value;
        Assert.True(owner.GetProperty("isDefault").GetBoolean());
        Assert.True(owner.GetProperty("isReadOnly").GetBoolean());
        Assert.Equal(JsonValueKind.Null, owner.GetProperty("workspaceId").ValueKind);

        var created = Find(list, custom)!.Value;
        Assert.False(created.GetProperty("isDefault").GetBoolean());
        Assert.False(created.GetProperty("isReadOnly").GetBoolean());
        Assert.Equal(ws.WorkspaceId, created.GetProperty("workspaceId").GetGuid());
        Assert.Contains("storage.read", created.GetProperty("permissions").EnumerateArray().Select(p => p.GetString()));
    }

    [Fact]
    public async Task GlobalAdmin_SeesDefaultRolesAsEditable()
    {
        var ws = await CreateOwnerWithWorkspaceAsync();
        var list = await ReadJson(await (await AdminAsync()).GetAsync(RolesUrl(ws.WorkspaceId)));

        Assert.False(Find(list, TestData.RoleAdmin)!.Value.GetProperty("isReadOnly").GetBoolean());
    }

    [Fact]
    public async Task CustomRoles_AreIsolatedBetweenWorkspaces()
    {
        var wsA = await CreateOwnerWithWorkspaceAsync();
        var wsB = await CreateOwnerWithWorkspaceAsync();
        var roleA = await CreateRoleAsync(wsA, null, "storage.read");

        // B nem látja A egyedi szerepkörét
        Assert.Null(Find(await ListRolesAsync(wsB), roleA));

        // B nem szerkesztheti / nem törölheti A szerepkörét (a saját munkaterület útvonalán sem)
        var client = WithToken(wsB.Token);
        await AssertError(await client.PutAsJsonAsync($"{RolesUrl(wsB.WorkspaceId)}/{roleA}/permissions",
            new { permissions = new[] { "storage.read" } }), HttpStatusCode.NotFound);
        await AssertError(await client.DeleteAsync($"{RolesUrl(wsB.WorkspaceId)}/{roleA}"), HttpStatusCode.NotFound);

        // A munkaterület útvonalán B tokenje nem használható
        await AssertError(await client.PutAsJsonAsync($"{RolesUrl(wsA.WorkspaceId)}/{roleA}/permissions",
            new { permissions = new[] { "storage.read" } }), HttpStatusCode.Forbidden, "NINCS_JOGOSULTSAG");
        await AssertError(await client.PostAsJsonAsync(RolesUrl(wsA.WorkspaceId),
            new { name = "Kamu", permissions = Array.Empty<string>() }), HttpStatusCode.Forbidden, "NINCS_JOGOSULTSAG");

        // B tagjának nem adható A egyedi szerepköre
        var member = await RegisterUserAsync("mem");
        await AddMemberAsync(wsB, member, TestData.RoleViewer);
        await AssertError(await client.PutAsJsonAsync($"/api/workspaces/{wsB.WorkspaceId}/members/{member.Id}",
            new { roleId = roleA }), HttpStatusCode.BadRequest, "ERVENYTELEN_KERES");

        // A szerepkör sértetlen maradt
        Assert.NotNull(Find(await ListRolesAsync(wsA), roleA));
    }

    [Fact]
    public async Task CustomRole_CanBeEditedAssignedAndDeleted()
    {
        var ws = await CreateOwnerWithWorkspaceAsync();
        var roleId = await CreateRoleAsync(ws, null, "storage.read");
        var client = WithToken(ws.Token);

        Assert.Equal(HttpStatusCode.OK, (await client.PutAsJsonAsync($"{RolesUrl(ws.WorkspaceId)}/{roleId}/permissions",
            new { permissions = new[] { "storage.read", "storage.share" } })).StatusCode);
        var perms = Find(await ListRolesAsync(ws), roleId)!.Value.GetProperty("permissions").EnumerateArray().Select(p => p.GetString()).ToList();
        Assert.Equal(new[] { "storage.read", "storage.share" }, perms.OrderBy(p => p));

        // Kiosztható tagnak; használat közben nem törölhető (409)
        var member = await RegisterUserAsync("mem");
        await AddMemberAsync(ws, member, TestData.RoleViewer);
        Assert.Equal(HttpStatusCode.OK, (await client.PutAsJsonAsync(
            $"/api/workspaces/{ws.WorkspaceId}/members/{member.Id}", new { roleId })).StatusCode);
        await AssertError(await client.DeleteAsync($"{RolesUrl(ws.WorkspaceId)}/{roleId}"), HttpStatusCode.Conflict);

        Assert.Equal(HttpStatusCode.OK, (await client.PutAsJsonAsync(
            $"/api/workspaces/{ws.WorkspaceId}/members/{member.Id}", new { roleId = TestData.RoleViewer })).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await client.DeleteAsync($"{RolesUrl(ws.WorkspaceId)}/{roleId}")).StatusCode);
        Assert.Null(Find(await ListRolesAsync(ws), roleId));
    }

    [Fact]
    public async Task DefaultRoles_CannotBeModifiedOrDeleted_FromWorkspaceEndpoints()
    {
        var ws = await CreateOwnerWithWorkspaceAsync();
        var client = WithToken(ws.Token);

        await AssertError(await client.PutAsJsonAsync($"{RolesUrl(ws.WorkspaceId)}/{TestData.RoleViewer}/permissions",
            new { permissions = new[] { "storage.read" } }), HttpStatusCode.Forbidden, "NINCS_JOGOSULTSAG");
        await AssertError(await client.DeleteAsync($"{RolesUrl(ws.WorkspaceId)}/{TestData.RoleViewer}"),
            HttpStatusCode.Forbidden, "NINCS_JOGOSULTSAG");

        // Még a globális admin sem módosíthatja a munkaterületi végponton
        var admin = await AdminAsync();
        await AssertError(await admin.DeleteAsync($"{RolesUrl(ws.WorkspaceId)}/{TestData.RoleViewer}"),
            HttpStatusCode.Forbidden, "NINCS_JOGOSULTSAG");
    }

    [Fact]
    public async Task Creation_RejectsDuplicateAndGlobalNames_AndMembersCannotManage()
    {
        var ws = await CreateOwnerWithWorkspaceAsync();
        var client = WithToken(ws.Token);
        await CreateRoleAsync(ws, "Auditor", "storage.read");

        await AssertError(await client.PostAsJsonAsync(RolesUrl(ws.WorkspaceId),
            new { name = "Auditor", permissions = Array.Empty<string>() }), HttpStatusCode.Conflict);
        await AssertError(await client.PostAsJsonAsync(RolesUrl(ws.WorkspaceId),
            new { name = "Owner", permissions = Array.Empty<string>() }), HttpStatusCode.Conflict);
        await AssertError(await client.PostAsJsonAsync(RolesUrl(ws.WorkspaceId),
            new { name = "Rossz", permissions = new[] { "nincs.ilyen" } }), HttpStatusCode.BadRequest, "ERVENYTELEN_KERES");
        await AssertError(await client.PostAsJsonAsync(RolesUrl(ws.WorkspaceId),
            new { name = "Sys", permissions = new[] { "system.roles.manage" } }), HttpStatusCode.BadRequest, "ERVENYTELEN_KERES");

        // Más munkaterületen ugyanaz a név megengedett
        var other = await CreateOwnerWithWorkspaceAsync();
        await CreateRoleAsync(other, "Auditor", "storage.read");

        // Viewer nem hozhat létre szerepkört, de olvashatja a listát
        var viewer = await RegisterUserAsync("view");
        var viewerToken = await AddMemberAsync(ws, viewer, TestData.RoleViewer);
        await AssertError(await WithToken(viewerToken).PostAsJsonAsync(RolesUrl(ws.WorkspaceId),
            new { name = "Hack", permissions = Array.Empty<string>() }), HttpStatusCode.Forbidden, "NINCS_JOGOSULTSAG");
        Assert.Equal(HttpStatusCode.OK, (await WithToken(viewerToken).GetAsync(RolesUrl(ws.WorkspaceId))).StatusCode);

        // Kívülálló nem olvashatja
        var outsider = await RegisterUserAsync("out");
        Assert.Equal(HttpStatusCode.Forbidden, (await WithToken(outsider.Token).GetAsync(RolesUrl(ws.WorkspaceId))).StatusCode);
    }

    [Fact]
    public async Task Admin_CannotGrantPermissionsBeyondOwn()
    {
        var ws = await CreateOwnerWithWorkspaceAsync();
        var list = await ListRolesAsync(ws);
        string Perms(Guid id) => string.Join(",", Find(list, id)!.Value.GetProperty("permissions").EnumerateArray().Select(p => p.GetString()));
        var adminPerms = Perms(TestData.RoleAdmin).Split(',').ToHashSet();
        var ownerOnly = Perms(TestData.RoleOwner).Split(',').Where(p => !adminPerms.Contains(p) && !p.StartsWith("system.")).ToList();
        Assert.NotEmpty(ownerOnly);

        var admin = await RegisterUserAsync("adm");
        var adminToken = await AddMemberAsync(ws, admin, TestData.RoleAdmin);
        var client = WithToken(adminToken);

        await AssertError(await client.PostAsJsonAsync(RolesUrl(ws.WorkspaceId),
            new { name = "Tul sok", permissions = new[] { ownerOnly[0] } }), HttpStatusCode.Forbidden, "NINCS_JOGOSULTSAG");
        Assert.Equal(HttpStatusCode.Created, (await client.PostAsJsonAsync(RolesUrl(ws.WorkspaceId),
            new { name = "Rendben", permissions = new[] { "storage.read" } })).StatusCode);
    }

    [Fact]
    public async Task StorageRoles_ListGlobalPlusOwnWorkspaceCustomRoles_Only()
    {
        var wsA = await CreateOwnerWithWorkspaceAsync();
        var wsB = await CreateOwnerWithWorkspaceAsync();
        var roleA = await CreateRoleAsync(wsA, null, "storage.read");
        var roleB = await CreateRoleAsync(wsB, null, "storage.read");

        var rolesA = await ReadJson(await WithToken(wsA.Token).GetAsync("/api/storage/roles"));
        var idsA = rolesA.EnumerateArray().Select(r => r.GetProperty("id").GetGuid()).ToList();

        Assert.Contains(roleA, idsA);
        Assert.DoesNotContain(roleB, idsA);
        Assert.Contains(TestData.RoleViewer, idsA);

        // Idegen munkaterület szerepköre nem állítható be láthatóságként
        var folder = await WithToken(wsA.Token).PostAsJsonAsync("/api/storage/folders",
            new { workspaceId = wsA.WorkspaceId, folderName = $"F{Guid.NewGuid():N}"[..8], roleIds = new[] { roleB } });
        Assert.Equal(HttpStatusCode.BadRequest, folder.StatusCode);
    }

    [Fact]
    public async Task GlobalAdminEndpoints_OnlyExposeGlobalRoles()
    {
        var ws = await CreateOwnerWithWorkspaceAsync();
        var custom = await CreateRoleAsync(ws, null, "storage.read");
        var admin = await AdminAsync();

        var roles = await ReadJson(await admin.GetAsync("/api/roles"));
        Assert.Null(Find(roles, custom));
        Assert.NotNull(Find(roles, TestData.RoleViewer));

        await AssertError(await admin.PutAsJsonAsync($"/api/roles/{custom}/permissions",
            new { permissions = new[] { "storage.read" } }), HttpStatusCode.NotFound);
    }
}
