using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using Okligon_backend.Tests.Infrastructure;
using Xunit;

namespace Okligon_backend.Tests;

/// <summary>
/// Mappák és fájlok szerepkör-alapú láthatósága, a "Projektek" gyökérmappa és a projektenkénti mappák.
/// </summary>
public class StorageRoleVisibilityTests : ApiTestBase
{
    public StorageRoleVisibilityTests(ApiFactory factory) : base(factory) { }

    private static readonly Guid Developer = Guid.Parse("04000000-0000-4000-8000-000000000006");

    private sealed record Member(TestUser User, string Token);

    private async Task<Member> JoinAsync(OwnedWorkspace ws, Guid role)
    {
        var user = await RegisterUserAsync("vis");
        return new Member(user, await AddMemberAsync(ws, user, role));
    }

    private async Task<Member> JoinProjectAsync(OwnedWorkspace ws, Guid projectId, Guid workspaceRole, Guid projectRole)
    {
        var user = await RegisterUserAsync("vis");
        await AddMemberAsync(ws, user, workspaceRole);
        var invitation = await WithToken(ws.Token).PostAsJsonAsync("/api/invitations",
            new { type = 2, targetId = projectId, invitedEmail = user.Email, roleId = projectRole });
        Assert.Equal(HttpStatusCode.Created, invitation.StatusCode);
        var invitationToken = (await ReadJson(invitation)).GetProperty("token").GetString();
        Assert.Equal(HttpStatusCode.OK, (await WithToken(user.Token).PostAsync($"/api/invitations/accept/{invitationToken}", null)).StatusCode);
        return new Member(user, await WorkspaceTokenAsync(user.Email, user.Password, ws.WorkspaceId, cache: false));
    }

    private async Task<Guid> CreateFolderAsync(string token, Guid workspaceId, string name, Guid? parentId = null, Guid[]? roleIds = null)
    {
        var res = await WithToken(token).PostAsJsonAsync("/api/storage/folders",
            new { workspaceId, parentId, folderName = name, roleIds });
        Assert.Equal(HttpStatusCode.Created, res.StatusCode);
        return (await ReadJson(res)).GetProperty("id").GetGuid();
    }

    private async Task<HttpResponseMessage> UploadRawAsync(string token, Guid workspaceId, Guid? parentId = null, Guid[]? roleIds = null, string name = "iratok.txt")
    {
        var form = new MultipartFormDataContent
        {
            { new StringContent(workspaceId.ToString()), "WorkspaceId" },
            { new StringContent(Guid.Empty.ToString()), "UserId" },
            { new ByteArrayContent(Encoding.UTF8.GetBytes("tartalom")), "File", name },
        };
        if (parentId.HasValue) form.Add(new StringContent(parentId.Value.ToString()), "ParentId");
        foreach (var role in roleIds ?? Array.Empty<Guid>()) form.Add(new StringContent(role.ToString()), "RoleIds");
        return await WithToken(token).PostAsync("/api/storage/upload", form);
    }

    private async Task<Guid> UploadAsync(string token, Guid workspaceId, Guid? parentId = null, Guid[]? roleIds = null)
    {
        var res = await UploadRawAsync(token, workspaceId, parentId, roleIds);
        Assert.Equal(HttpStatusCode.Created, res.StatusCode);
        return (await ReadJson(res)).GetProperty("id").GetGuid();
    }

    private async Task<List<JsonElement>> ListAsync(string token, Guid workspaceId)
    {
        var res = await WithToken(token).GetAsync($"/api/storage/nodes?workspaceId={workspaceId}");
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        return (await ReadJson(res)).EnumerateArray().ToList();
    }

    private async Task<List<Guid>> ListIdsAsync(string token, Guid workspaceId) =>
        (await ListAsync(token, workspaceId)).Select(n => n.GetProperty("id").GetGuid()).ToList();

    private Task<HttpResponseMessage> SetRolesAsync(string token, Guid nodeId, params Guid[] roleIds) =>
        WithToken(token).PutAsJsonAsync($"/api/storage/nodes/{nodeId}/roles", new { roleIds });

    // ---------- Mappa szerepkörei ----------

    [Fact]
    public async Task RestrictedFolder_IsVisibleOnlyToHoldersOfTheRole_AndAdmins()
    {
        var ws = await CreateOwnerWithWorkspaceAsync();
        var viewer = await JoinAsync(ws, TestData.RoleViewer);
        var member = await JoinAsync(ws, TestData.RoleMember);
        var folder = await CreateFolderAsync(ws.Token, ws.WorkspaceId, "Csak megfigyelőknek", roleIds: new[] { TestData.RoleViewer });

        Assert.Contains(folder, await ListIdsAsync(viewer.Token, ws.WorkspaceId));
        Assert.DoesNotContain(folder, await ListIdsAsync(member.Token, ws.WorkspaceId));
        Assert.Contains(folder, await ListIdsAsync(ws.Token, ws.WorkspaceId));
        Assert.Contains(folder, await ListIdsAsync(await WorkspaceTokenAsync(TestData.AdminEmail, TestData.AdminPassword, ws.WorkspaceId, cache: false), ws.WorkspaceId));
    }

    [Fact]
    public async Task Folder_WithoutRoles_IsVisibleToEveryWorkspaceMember()
    {
        var ws = await CreateOwnerWithWorkspaceAsync();
        var member = await JoinAsync(ws, TestData.RoleMember);
        var folder = await CreateFolderAsync(ws.Token, ws.WorkspaceId, "Mindenkinek");

        Assert.Contains(folder, await ListIdsAsync(member.Token, ws.WorkspaceId));
        var node = (await ListAsync(member.Token, ws.WorkspaceId)).Single(n => n.GetProperty("id").GetGuid() == folder);
        Assert.Empty(node.GetProperty("roleIds").EnumerateArray());
    }

    [Fact]
    public async Task ListedNode_CarriesItsRoleIds()
    {
        var ws = await CreateOwnerWithWorkspaceAsync();
        var folder = await CreateFolderAsync(ws.Token, ws.WorkspaceId, "Fejlesztők", roleIds: new[] { Developer, TestData.RoleViewer });

        var node = (await ListAsync(ws.Token, ws.WorkspaceId)).Single(n => n.GetProperty("id").GetGuid() == folder);
        var roles = node.GetProperty("roleIds").EnumerateArray().Select(r => r.GetGuid()).ToHashSet();
        Assert.Equal(new[] { Developer, TestData.RoleViewer }.ToHashSet(), roles);
    }

    [Fact]
    public async Task ContentsOfRestrictedFolder_AreHiddenAndNotDownloadable()
    {
        var ws = await CreateOwnerWithWorkspaceAsync();
        var viewer = await JoinAsync(ws, TestData.RoleViewer);
        var member = await JoinAsync(ws, TestData.RoleMember);
        var folder = await CreateFolderAsync(ws.Token, ws.WorkspaceId, "Zárt", roleIds: new[] { TestData.RoleViewer });
        var sub = await CreateFolderAsync(ws.Token, ws.WorkspaceId, "Almappa", folder);
        var file = await UploadAsync(ws.Token, ws.WorkspaceId, sub);

        var memberIds = await ListIdsAsync(member.Token, ws.WorkspaceId);
        Assert.DoesNotContain(sub, memberIds);
        Assert.DoesNotContain(file, memberIds);
        await AssertError(await WithToken(member.Token).GetAsync($"/api/storage/nodes/{file}/download"),
            HttpStatusCode.Forbidden, "NINCS_JOGOSULTSAG");

        var viewerIds = await ListIdsAsync(viewer.Token, ws.WorkspaceId);
        Assert.Contains(sub, viewerIds);
        Assert.Contains(file, viewerIds);
        Assert.Equal(HttpStatusCode.OK, (await WithToken(viewer.Token).GetAsync($"/api/storage/nodes/{file}/download")).StatusCode);
    }

    [Fact]
    public async Task Member_CannotUploadOrCreateFolderInsideHiddenFolder()
    {
        var ws = await CreateOwnerWithWorkspaceAsync();
        var member = await JoinAsync(ws, TestData.RoleMember);
        var folder = await CreateFolderAsync(ws.Token, ws.WorkspaceId, "Zárt", roleIds: new[] { TestData.RoleViewer });

        await AssertError(await UploadRawAsync(member.Token, ws.WorkspaceId, folder), HttpStatusCode.Forbidden, "NINCS_JOGOSULTSAG");
        await AssertError(await WithToken(member.Token).PostAsJsonAsync("/api/storage/folders",
            new { workspaceId = ws.WorkspaceId, parentId = folder, folderName = "Betolakodó" }), HttpStatusCode.Forbidden, "NINCS_JOGOSULTSAG");
        await AssertError(await WithToken(member.Token).DeleteAsync($"/api/storage/nodes/{folder}"), HttpStatusCode.Forbidden);
    }

    // ---------- Fájl szerepkörei ----------

    [Fact]
    public async Task RestrictedFile_IsVisibleOnlyToHoldersOfTheRole()
    {
        var ws = await CreateOwnerWithWorkspaceAsync();
        var viewer = await JoinAsync(ws, TestData.RoleViewer);
        var member = await JoinAsync(ws, TestData.RoleMember);
        var open = await UploadAsync(ws.Token, ws.WorkspaceId);
        var restricted = await UploadAsync(ws.Token, ws.WorkspaceId, roleIds: new[] { TestData.RoleViewer });

        var memberIds = await ListIdsAsync(member.Token, ws.WorkspaceId);
        Assert.Contains(open, memberIds);
        Assert.DoesNotContain(restricted, memberIds);
        await AssertError(await WithToken(member.Token).GetAsync($"/api/storage/nodes/{restricted}/download"),
            HttpStatusCode.Forbidden, "NINCS_JOGOSULTSAG");

        Assert.Contains(restricted, await ListIdsAsync(viewer.Token, ws.WorkspaceId));
        Assert.Equal(HttpStatusCode.OK, (await WithToken(viewer.Token).GetAsync($"/api/storage/nodes/{restricted}/download")).StatusCode);
    }

    [Fact]
    public async Task ProjectRole_GrantsAccessToRestrictedFolder()
    {
        var ws = await CreateOwnerWithWorkspaceAsync();
        var projectId = await CreateProjectAsync(ws);
        var developer = await JoinProjectAsync(ws, projectId, TestData.RoleMember, Developer);
        var other = await JoinAsync(ws, TestData.RoleMember);
        var folder = await CreateFolderAsync(ws.Token, ws.WorkspaceId, "Fejlesztői anyagok", roleIds: new[] { Developer });

        Assert.Contains(folder, await ListIdsAsync(developer.Token, ws.WorkspaceId));
        Assert.DoesNotContain(folder, await ListIdsAsync(other.Token, ws.WorkspaceId));
    }

    // ---------- Szerepkörök módosítása ----------

    [Fact]
    public async Task SetRoles_RestrictsThenClearsVisibility()
    {
        var ws = await CreateOwnerWithWorkspaceAsync();
        var member = await JoinAsync(ws, TestData.RoleMember);
        var file = await UploadAsync(ws.Token, ws.WorkspaceId);
        Assert.Contains(file, await ListIdsAsync(member.Token, ws.WorkspaceId));

        var restrict = await SetRolesAsync(ws.Token, file, TestData.RoleViewer);
        Assert.Equal(HttpStatusCode.OK, restrict.StatusCode);
        Assert.DoesNotContain(file, await ListIdsAsync(member.Token, ws.WorkspaceId));

        Assert.Equal(HttpStatusCode.OK, (await SetRolesAsync(ws.Token, file)).StatusCode);
        Assert.Contains(file, await ListIdsAsync(member.Token, ws.WorkspaceId));
    }

    [Fact]
    public async Task SetRoles_ReplacesTheWholeList()
    {
        var ws = await CreateOwnerWithWorkspaceAsync();
        var folder = await CreateFolderAsync(ws.Token, ws.WorkspaceId, "Csere", roleIds: new[] { TestData.RoleViewer });

        Assert.Equal(HttpStatusCode.OK, (await SetRolesAsync(ws.Token, folder, Developer)).StatusCode);

        var node = (await ListAsync(ws.Token, ws.WorkspaceId)).Single(n => n.GetProperty("id").GetGuid() == folder);
        Assert.Equal(new[] { Developer }, node.GetProperty("roleIds").EnumerateArray().Select(r => r.GetGuid()).ToArray());
    }

    [Fact]
    public async Task SetRoles_WithoutSharePermission_Returns403()
    {
        var ws = await CreateOwnerWithWorkspaceAsync();
        var member = await JoinAsync(ws, TestData.RoleMember);
        var file = await UploadAsync(ws.Token, ws.WorkspaceId);

        await AssertError(await SetRolesAsync(member.Token, file, TestData.RoleViewer), HttpStatusCode.Forbidden, "NINCS_JOGOSULTSAG");
    }

    [Fact]
    public async Task Create_WithRoles_WithoutSharePermission_IsAllowedForTheCreatorsOwnItem()
    {
        var ws = await CreateOwnerWithWorkspaceAsync();
        var member = await JoinAsync(ws, TestData.RoleMember);

        var folder = await CreateFolderAsync(member.Token, ws.WorkspaceId, "Sajátom", roleIds: new[] { TestData.RoleViewer });
        var file = await UploadAsync(member.Token, ws.WorkspaceId, roleIds: new[] { TestData.RoleViewer });

        // A létrehozó a megszorítás ellenére is látja a saját elemeit.
        var ids = await ListIdsAsync(member.Token, ws.WorkspaceId);
        Assert.Contains(folder, ids);
        Assert.Contains(file, ids);
    }

    [Fact]
    public async Task SetRoles_UnknownRole_Returns400_AndMissingNode404()
    {
        var ws = await CreateOwnerWithWorkspaceAsync();
        var file = await UploadAsync(ws.Token, ws.WorkspaceId);

        await AssertError(await SetRolesAsync(ws.Token, file, TestData.Missing), HttpStatusCode.BadRequest, "ERVENYTELEN_KERES");
        await AssertError(await SetRolesAsync(ws.Token, TestData.Missing, TestData.RoleViewer), HttpStatusCode.NotFound, "NEM_TALALHATO");
    }

    [Fact]
    public async Task SetRoles_HiddenNode_Returns403()
    {
        var ws = await CreateOwnerWithWorkspaceAsync();
        var admin = await JoinAsync(ws, TestData.RoleAdmin);
        var pm = await JoinAsync(ws, Guid.Parse("04000000-0000-4000-8000-000000000005")); // Project Manager: storage.share, de nem admin
        var folder = await CreateFolderAsync(ws.Token, ws.WorkspaceId, "Zárt", roleIds: new[] { TestData.RoleViewer });

        await AssertError(await SetRolesAsync(pm.Token, folder), HttpStatusCode.Forbidden, "NINCS_JOGOSULTSAG");
        Assert.Equal(HttpStatusCode.OK, (await SetRolesAsync(admin.Token, folder, TestData.RoleViewer)).StatusCode);
    }

    // ---------- "Projektek" gyökérmappa ----------

    [Fact]
    public async Task Listing_CreatesProjectsRootFolder_AndItIsProtected()
    {
        var ws = await CreateOwnerWithWorkspaceAsync();

        var nodes = await ListAsync(ws.Token, ws.WorkspaceId);
        var root = Assert.Single(nodes, n => n.GetProperty("name").GetString() == "Projektek");
        Assert.Equal(JsonValueKind.Null, root.GetProperty("parentId").ValueKind);
        Assert.True(root.GetProperty("isProtected").GetBoolean());
        var rootId = root.GetProperty("id").GetGuid();

        // Újabb listázás nem hoz létre másodikat
        Assert.Single(await ListAsync(ws.Token, ws.WorkspaceId), n => n.GetProperty("name").GetString() == "Projektek");

        await AssertError(await WithToken(ws.Token).PutAsJsonAsync("/api/storage/nodes/change-data",
            new { workspaceId = ws.WorkspaceId, nodeId = rootId, name = "Átnevezve" }), HttpStatusCode.Conflict, "UTKOZES");
        await AssertError(await WithToken(ws.Token).DeleteAsync($"/api/storage/nodes/{rootId}"), HttpStatusCode.Conflict, "UTKOZES");
        await AssertError(await SetRolesAsync(ws.Token, rootId, TestData.RoleViewer), HttpStatusCode.Conflict, "UTKOZES");
    }

    // ---------- Projektmappák ----------

    private async Task<JsonElement> ProjectFolderNodeAsync(string token, Guid workspaceId, Guid projectId)
    {
        var res = await WithToken(token).GetAsync($"/api/storage/projects/{projectId}/folder");
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        return await ReadJson(res);
    }

    [Fact]
    public async Task NewProject_GetsAFolderInsideProjektek()
    {
        var ws = await CreateOwnerWithWorkspaceAsync();
        var projectId = await CreateProjectAsync(ws, "Webshop");

        var nodes = await ListAsync(ws.Token, ws.WorkspaceId);
        var root = nodes.Single(n => n.GetProperty("name").GetString() == "Projektek").GetProperty("id").GetGuid();
        var folder = Assert.Single(nodes, n => n.GetProperty("projectId").ValueKind == JsonValueKind.String
            && n.GetProperty("projectId").GetGuid() == projectId);

        Assert.Equal("Webshop", folder.GetProperty("name").GetString());
        Assert.Equal(1, folder.GetProperty("type").GetInt32());
        Assert.Equal(root, folder.GetProperty("parentId").GetGuid());
        Assert.True(folder.GetProperty("isProtected").GetBoolean());

        var viaEndpoint = await ProjectFolderNodeAsync(ws.Token, ws.WorkspaceId, projectId);
        Assert.Equal(folder.GetProperty("id").GetGuid(), viaEndpoint.GetProperty("id").GetGuid());
    }

    [Fact]
    public async Task ProjectFolder_IsRestrictedToProjectMembers_ByDefault()
    {
        var ws = await CreateOwnerWithWorkspaceAsync();
        var projectId = await CreateProjectAsync(ws, "Titkos");
        var insider = await JoinProjectAsync(ws, projectId, TestData.RoleMember, Developer);
        var outsider = await JoinAsync(ws, TestData.RoleMember);
        var folderId = (await ProjectFolderNodeAsync(ws.Token, ws.WorkspaceId, projectId)).GetProperty("id").GetGuid();

        Assert.Contains(folderId, await ListIdsAsync(insider.Token, ws.WorkspaceId));
        Assert.DoesNotContain(folderId, await ListIdsAsync(outsider.Token, ws.WorkspaceId));

        await AssertError(await WithToken(outsider.Token).GetAsync($"/api/storage/projects/{projectId}/folder"),
            HttpStatusCode.Forbidden, "NINCS_JOGOSULTSAG");
        Assert.Equal(HttpStatusCode.OK, (await WithToken(insider.Token).GetAsync($"/api/storage/projects/{projectId}/folder")).StatusCode);
    }

    [Fact]
    public async Task FilesInProjectFolder_AppearInTheMainStorageAndInheritTheProject()
    {
        var ws = await CreateOwnerWithWorkspaceAsync();
        var projectId = await CreateProjectAsync(ws);
        var insider = await JoinProjectAsync(ws, projectId, TestData.RoleMember, Developer);
        var outsider = await JoinAsync(ws, TestData.RoleMember);
        var folderId = (await ProjectFolderNodeAsync(ws.Token, ws.WorkspaceId, projectId)).GetProperty("id").GetGuid();

        var file = await UploadAsync(insider.Token, ws.WorkspaceId, folderId);
        var sub = await CreateFolderAsync(insider.Token, ws.WorkspaceId, "Tervek", folderId);

        var nodes = await ListAsync(ws.Token, ws.WorkspaceId);
        foreach (var id in new[] { file, sub })
        {
            var node = nodes.Single(n => n.GetProperty("id").GetGuid() == id);
            Assert.Equal(folderId, node.GetProperty("parentId").GetGuid());
            Assert.Equal(projectId, node.GetProperty("projectId").GetGuid());
        }

        var outsiderIds = await ListIdsAsync(outsider.Token, ws.WorkspaceId);
        Assert.DoesNotContain(file, outsiderIds);
        Assert.DoesNotContain(sub, outsiderIds);
        await AssertError(await WithToken(outsider.Token).GetAsync($"/api/storage/nodes/{file}/download"), HttpStatusCode.Forbidden);
    }

    [Fact]
    public async Task ProjectFolder_RoleSelectionReplacesTheMembersOnlyDefault()
    {
        var ws = await CreateOwnerWithWorkspaceAsync();
        var projectId = await CreateProjectAsync(ws);
        var viewer = await JoinAsync(ws, TestData.RoleViewer);
        var folderId = (await ProjectFolderNodeAsync(ws.Token, ws.WorkspaceId, projectId)).GetProperty("id").GetGuid();
        Assert.DoesNotContain(folderId, await ListIdsAsync(viewer.Token, ws.WorkspaceId));

        Assert.Equal(HttpStatusCode.OK, (await SetRolesAsync(ws.Token, folderId, TestData.RoleViewer)).StatusCode);
        Assert.Contains(folderId, await ListIdsAsync(viewer.Token, ws.WorkspaceId));
    }

    [Fact]
    public async Task RenamingTheProject_RenamesItsFolder_AndFolderCannotBeRenamedDirectly()
    {
        var ws = await CreateOwnerWithWorkspaceAsync();
        var projectId = await CreateProjectAsync(ws, "Régi név");
        var folderId = (await ProjectFolderNodeAsync(ws.Token, ws.WorkspaceId, projectId)).GetProperty("id").GetGuid();

        var update = await WithToken(ws.Token).PutAsJsonAsync($"/api/projects/{projectId}",
            new { name = "Új név", description = "d", status = 1 });
        Assert.Equal(HttpStatusCode.OK, update.StatusCode);

        var folder = (await ListAsync(ws.Token, ws.WorkspaceId)).Single(n => n.GetProperty("id").GetGuid() == folderId);
        Assert.Equal("Új név", folder.GetProperty("name").GetString());

        await AssertError(await WithToken(ws.Token).PutAsJsonAsync("/api/storage/nodes/change-data",
            new { workspaceId = ws.WorkspaceId, nodeId = folderId, name = "Mást" }), HttpStatusCode.Conflict, "UTKOZES");
        await AssertError(await WithToken(ws.Token).DeleteAsync($"/api/storage/nodes/{folderId}"), HttpStatusCode.Conflict, "UTKOZES");
    }

    [Fact]
    public async Task DeletedProject_HidesItsFolder()
    {
        var ws = await CreateOwnerWithWorkspaceAsync();
        var projectId = await CreateProjectAsync(ws, "Törlendő");
        var folderId = (await ProjectFolderNodeAsync(ws.Token, ws.WorkspaceId, projectId)).GetProperty("id").GetGuid();
        var file = await UploadAsync(ws.Token, ws.WorkspaceId, folderId);

        Assert.Equal(HttpStatusCode.NoContent, (await WithToken(ws.Token).DeleteAsync($"/api/projects/{projectId}")).StatusCode);

        var ids = await ListIdsAsync(ws.Token, ws.WorkspaceId);
        Assert.DoesNotContain(folderId, ids);
        Assert.DoesNotContain(file, ids);
    }

    [Fact]
    public async Task SeededProjects_GetTheirFolderLazily()
    {
        var ids = await ListAsync(await WorkspaceTokenAsync(TestData.AdminEmail, TestData.AdminPassword, TestData.Ws1), TestData.Ws1);

        Assert.Contains(ids, n => n.GetProperty("name").GetString() == "Projektek");
        Assert.Contains(ids, n => n.GetProperty("projectId").ValueKind == JsonValueKind.String
            && n.GetProperty("projectId").GetGuid() == TestData.Project1
            && n.GetProperty("isProtected").GetBoolean());
    }

    [Fact]
    public async Task ProjectFolder_UnknownProject_Returns404()
    {
        var ws = await CreateOwnerWithWorkspaceAsync();

        await AssertError(await WithToken(ws.Token).GetAsync($"/api/storage/projects/{TestData.Missing}/folder"), HttpStatusCode.NotFound, "NEM_TALALHATO");
    }
}
