using System.Net;
using System.Net.Http.Json;
using System.Text;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Okligon_backend.Data;
using Okligon_backend.Services.SoftDelete;
using Okligon_backend.Tests.Infrastructure;
using Xunit;

namespace Okligon_backend.Tests;

/// <summary>
/// A lomtár és a végleges törlés szabályai (C1):
///  - Soft delete: csak a deleted_at kerül kitöltésre; a 30 napos megőrzési időn belül visszaállítható.
///  - Végleges törlés (purge): a megőrzési időn túli munkaterület / projekt / tárhelyelem sora törlődik, az
///    adatbázis kaszkádolja a hozzá tartozó sorokat, és a kaszkáddal eltűnő fájlok is lekerülnek a lemezről.
///  - Felhasználó: a sor megmarad, de anonimizálódik, így az e-mail cím újra regisztrálható.
///  - A megőrzési időn belüli elemeket a purge nem érinti.
/// </summary>
public class SoftDeleteCascadeTests : ApiTestBase
{
    public SoftDeleteCascadeTests(ApiFactory factory) : base(factory) { }

    private async Task WithDbAsync(Func<AppDbContext, Task> action)
    {
        using var scope = Factory.Services.CreateScope();
        await action(scope.ServiceProvider.GetRequiredService<AppDbContext>());
    }

    private static DateTime Expired => DateTime.UtcNow.AddDays(-(SoftDeleteService.RetentionDays + 1));

    private async Task PurgeAsync() =>
        Assert.Equal(HttpStatusCode.OK, (await (await AdminAsync()).DeleteAsync("/api/SoftDelete/purge-expired")).StatusCode);

    private async Task<Guid> UploadAsync(OwnedWorkspace ws, Guid? parentId, string name = "fajl.txt")
    {
        var form = new MultipartFormDataContent
        {
            { new StringContent(ws.WorkspaceId.ToString()), "WorkspaceId" },
            { new StringContent(Guid.Empty.ToString()), "UserId" },
            { new ByteArrayContent(Encoding.UTF8.GetBytes("tartalom")), "File", name },
        };
        if (parentId.HasValue) form.Add(new StringContent(parentId.Value.ToString()), "ParentId");
        var res = await WithToken(ws.Token).PostAsync("/api/storage/upload", form);
        Assert.Equal(HttpStatusCode.Created, res.StatusCode);
        return (await ReadJson(res)).GetProperty("id").GetGuid();
    }

    private async Task<string> StoragePathAsync(Guid nodeId)
    {
        string? path = null;
        await WithDbAsync(async db => path = await db.StorageNodes.Where(n => n.Id == nodeId).Select(n => n.StoragePath).SingleAsync());
        Assert.False(string.IsNullOrEmpty(path));
        Assert.True(File.Exists(path), $"A feltöltött fájl nem található: {path}");
        return path!;
    }

    private async Task<Guid> CreateFolderAsync(OwnedWorkspace ws)
    {
        var res = await WithToken(ws.Token).PostAsJsonAsync("/api/storage/folders",
            new { workspaceId = ws.WorkspaceId, folderName = $"Mappa {Guid.NewGuid():N}" });
        Assert.Equal(HttpStatusCode.Created, res.StatusCode);
        return (await ReadJson(res)).GetProperty("id").GetGuid();
    }

    [Fact]
    public async Task ExpiredProject_PurgeRemovesTasksCommentsActivityNodesAndFiles()
    {
        var ws = await CreateOwnerWithWorkspaceAsync();
        var projectId = await CreateProjectAsync(ws);
        var taskId = await CreateTaskAsync(ws, projectId);
        var owner = WithToken(ws.Token);
        await ReadJson(await owner.PostAsJsonAsync($"/api/projects/tasks/{taskId}/comments", new { content = "Komment" }));
        var folderId = (await ReadJson(await owner.GetAsync($"/api/storage/projects/{projectId}/folder"))).GetProperty("id").GetGuid();
        var fileId = await UploadAsync(ws, folderId);
        var path = await StoragePathAsync(fileId);

        Assert.Equal(HttpStatusCode.NoContent, (await owner.DeleteAsync($"/api/projects/{projectId}")).StatusCode);
        await WithDbAsync(async db =>
        {
            var project = await db.Projects.SingleAsync(p => p.Id == projectId);
            project.DeletedAt = Expired;
            await db.SaveChangesAsync();
        });

        await PurgeAsync();

        await WithDbAsync(async db =>
        {
            Assert.False(await db.Projects.AnyAsync(p => p.Id == projectId));
            Assert.False(await db.ProjectTasks.AnyAsync(t => t.ProjectId == projectId));
            Assert.False(await db.ProjectComments.AnyAsync(c => c.TaskId == taskId));
            Assert.False(await db.ProjectActivityLogs.AnyAsync(a => a.ProjectId == projectId));
            Assert.False(await db.StorageNodes.AnyAsync(n => n.Id == fileId || n.Id == folderId));
            Assert.True(await db.Workspaces.AnyAsync(w => w.Id == ws.WorkspaceId && w.DeletedAt == null));
        });
        Assert.False(File.Exists(path), "A projekt fájlja a lemezen maradt.");
    }

    [Fact]
    public async Task ExpiredFolder_PurgeRemovesDescendantsAndTheirFiles()
    {
        var ws = await CreateOwnerWithWorkspaceAsync();
        var folderId = await CreateFolderAsync(ws);
        var fileId = await UploadAsync(ws, folderId);
        var path = await StoragePathAsync(fileId);

        var del = await WithToken(ws.Token).PostAsJsonAsync("/api/SoftDelete/delete", new { entityName = "StorageNode", entityId = folderId.ToString() });
        Assert.Equal(HttpStatusCode.OK, del.StatusCode);
        await WithDbAsync(async db =>
        {
            (await db.StorageNodes.SingleAsync(n => n.Id == folderId)).DeletedAt = Expired;
            await db.SaveChangesAsync();
        });

        await PurgeAsync();

        await WithDbAsync(async db => Assert.False(await db.StorageNodes.AnyAsync(n => n.Id == folderId || n.Id == fileId)));
        Assert.False(File.Exists(path), "A mappa alatti fájl a lemezen maradt.");
    }

    [Fact]
    public async Task ExpiredWorkspace_PurgeRemovesProjectsMembersAndFiles()
    {
        var ws = await CreateOwnerWithWorkspaceAsync();
        var projectId = await CreateProjectAsync(ws);
        var fileId = await UploadAsync(ws, null);
        var path = await StoragePathAsync(fileId);

        Assert.Equal(HttpStatusCode.NoContent, (await WithToken(ws.Token).DeleteAsync($"/api/workspaces/{ws.WorkspaceId}")).StatusCode);
        await WithDbAsync(async db =>
        {
            (await db.Workspaces.SingleAsync(w => w.Id == ws.WorkspaceId)).DeletedAt = Expired;
            await db.SaveChangesAsync();
        });

        await PurgeAsync();

        await WithDbAsync(async db =>
        {
            Assert.False(await db.Workspaces.AnyAsync(w => w.Id == ws.WorkspaceId));
            Assert.False(await db.Projects.AnyAsync(p => p.Id == projectId));
            Assert.False(await db.WorkspaceMembers.AnyAsync(m => m.WorkspaceId == ws.WorkspaceId));
            Assert.False(await db.StorageNodes.AnyAsync(n => n.WorkspaceId == ws.WorkspaceId));
            // A tulajdonos fiókja megmarad.
            Assert.True(await db.AppUsers.AnyAsync(u => u.Id == ws.Owner.Id && u.DeletedAt == null));
        });
        Assert.False(File.Exists(path), "A munkaterület fájlja a lemezen maradt.");
    }

    [Fact]
    public async Task WithinRetention_PurgeKeepsItemsRestorable()
    {
        var ws = await CreateOwnerWithWorkspaceAsync();
        var folderId = await CreateFolderAsync(ws);
        var fileId = await UploadAsync(ws, folderId);
        var path = await StoragePathAsync(fileId);
        var owner = WithToken(ws.Token);
        var body = new { entityName = "StorageNode", entityId = folderId.ToString() };

        Assert.Equal(HttpStatusCode.OK, (await owner.PostAsJsonAsync("/api/SoftDelete/delete", body)).StatusCode);
        await PurgeAsync();

        Assert.True(File.Exists(path));
        Assert.Equal(HttpStatusCode.OK, (await owner.PostAsJsonAsync("/api/SoftDelete/restore", body)).StatusCode);
        var nodes = await ReadJson(await owner.GetAsync($"/api/storage/nodes?workspaceId={ws.WorkspaceId}"));
        Assert.Contains(nodes.EnumerateArray(), n => n.GetProperty("id").GetGuid() == folderId);
    }

    [Fact]
    public async Task ExpiredAccount_PurgeAnonymizesAndFreesEmail()
    {
        var ws = await CreateOwnerWithWorkspaceAsync();
        var user = await RegisterUserAsync("anon");
        await AddMemberAsync(ws, user, TestData.RoleMember);

        var delete = new HttpRequestMessage(HttpMethod.Delete, "/api/users/me") { Content = JsonContent.Create(new { password = user.Password }) };
        Assert.True((await WithToken(user.Token).SendAsync(delete)).IsSuccessStatusCode);
        await WithDbAsync(async db =>
        {
            (await db.AppUsers.SingleAsync(u => u.Id == user.Id)).DeletedAt = Expired;
            await db.SaveChangesAsync();
        });

        await PurgeAsync();

        await WithDbAsync(async db =>
        {
            var row = await db.AppUsers.AsNoTracking().SingleAsync(u => u.Id == user.Id);
            Assert.EndsWith("@" + SoftDeleteService.AnonymizedEmailDomain, row.Email);
            Assert.NotEqual(user.Name, row.Name);
            Assert.False(row.IsActive);
            Assert.Null(row.AvatarUrl);
            Assert.False(await db.WorkspaceMembers.AnyAsync(m => m.UserId == user.Id));
            Assert.False(await db.UserSessions.AnyAsync(s => s.UserId == user.Id));
        });

        // Az e-mail cím újra regisztrálható, és az új fiók független a régitől.
        var reg = await Anonymous().PostAsJsonAsync("/api/auth/register", new { username = "ujra" + Guid.NewGuid().ToString("N")[..8], password = "Jelszo1234!", email = user.Email, acceptTerms = true });
        Assert.Equal(HttpStatusCode.Created, reg.StatusCode);
        Assert.NotEqual(user.Id, (await ReadJson(reg)).GetProperty("id").GetGuid());

        // Másodszor már nincs mit anonimizálni.
        await PurgeAsync();
        await WithDbAsync(async db => Assert.Equal(1, await db.AppUsers.CountAsync(u => u.Email == user.Email)));
    }
}
