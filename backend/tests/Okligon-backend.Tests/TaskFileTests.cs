using System.Net;
using System.Net.Http.Json;
using System.Text;
using Okligon_backend.Tests.Infrastructure;
using Xunit;

namespace Okligon_backend.Tests;

/// <summary>Feladathoz csatolt fájlok: feltöltés, csatolás, leválasztás és lekérdezés.</summary>
public class TaskFileTests : ApiTestBase
{
    public TaskFileTests(ApiFactory factory) : base(factory) { }

    private static MultipartFormDataContent UploadForm(Guid workspaceId, Guid? taskId, Guid? parentId = null)
    {
        var form = new MultipartFormDataContent
        {
            { new StringContent(workspaceId.ToString()), "WorkspaceId" },
            { new StringContent(Guid.Empty.ToString()), "UserId" },
            { new ByteArrayContent(Encoding.UTF8.GetBytes("tartalom")), "File", "csatolmany.txt" }
        };
        if (taskId != null) form.Add(new StringContent(taskId.ToString()!), "TaskId");
        if (parentId != null) form.Add(new StringContent(parentId.ToString()!), "ParentId");
        return form;
    }

    [Fact]
    public async Task Upload_WithTask_LinksFileAndDefaultsToProjectFolder()
    {
        var ws = await CreateOwnerWithWorkspaceAsync();
        var projectId = await CreateProjectAsync(ws);
        var taskId = await CreateTaskAsync(ws, projectId);
        var client = WithToken(ws.Token);

        var res = await client.PostAsync("/api/storage/upload", UploadForm(ws.WorkspaceId, taskId));
        Assert.Equal(HttpStatusCode.Created, res.StatusCode);
        var body = await ReadJson(res);
        Assert.Equal(taskId, body.GetProperty("taskId").GetGuid());
        Assert.Equal(projectId, body.GetProperty("projectId").GetGuid());
        Assert.NotEqual(JsonValueKindNull, body.GetProperty("parentId").ValueKind);

        var files = await ReadJson(await client.GetAsync($"/api/storage/tasks/{taskId}/files"));
        Assert.Single(files.EnumerateArray());
    }

    [Fact]
    public async Task Detach_And_Attach_ExistingProjectFile()
    {
        var ws = await CreateOwnerWithWorkspaceAsync();
        var projectId = await CreateProjectAsync(ws);
        var taskId = await CreateTaskAsync(ws, projectId);
        var client = WithToken(ws.Token);

        var nodeId = (await ReadJson(await client.PostAsync("/api/storage/upload", UploadForm(ws.WorkspaceId, taskId))))
            .GetProperty("id").GetGuid();

        var detach = await client.PutAsJsonAsync($"/api/storage/nodes/{nodeId}/task", new { taskId = (Guid?)null });
        Assert.Equal(HttpStatusCode.OK, detach.StatusCode);
        Assert.Empty((await ReadJson(await client.GetAsync($"/api/storage/tasks/{taskId}/files"))).EnumerateArray());

        var attach = await client.PutAsJsonAsync($"/api/storage/nodes/{nodeId}/task", new { taskId });
        Assert.Equal(HttpStatusCode.OK, attach.StatusCode);
        Assert.Single((await ReadJson(await client.GetAsync($"/api/storage/tasks/{taskId}/files"))).EnumerateArray());
    }

    [Fact]
    public async Task Attach_FileFromOtherProject_Returns400()
    {
        var ws = await CreateOwnerWithWorkspaceAsync();
        var projectA = await CreateProjectAsync(ws);
        var projectB = await CreateProjectAsync(ws);
        var taskA = await CreateTaskAsync(ws, projectA);
        var taskB = await CreateTaskAsync(ws, projectB);
        var client = WithToken(ws.Token);

        var nodeId = (await ReadJson(await client.PostAsync("/api/storage/upload", UploadForm(ws.WorkspaceId, taskA))))
            .GetProperty("id").GetGuid();

        var res = await client.PutAsJsonAsync($"/api/storage/nodes/{nodeId}/task", new { taskId = taskB });
        await AssertError(res, HttpStatusCode.BadRequest, "ERVENYTELEN_KERES");
    }

    [Fact]
    public async Task Upload_WithUnknownTask_Returns404()
    {
        var ws = await CreateOwnerWithWorkspaceAsync();
        var res = await WithToken(ws.Token).PostAsync("/api/storage/upload", UploadForm(ws.WorkspaceId, TestData.Missing));
        await AssertError(res, HttpStatusCode.NotFound, "NEM_TALALHATO");
    }

    [Fact]
    public async Task TaskFiles_ForeignWorkspaceUser_IsDenied()
    {
        var ws = await CreateOwnerWithWorkspaceAsync();
        var other = await CreateOwnerWithWorkspaceAsync();
        var taskId = await CreateTaskAsync(ws, await CreateProjectAsync(ws));

        var res = await WithToken(other.Token).GetAsync($"/api/storage/tasks/{taskId}/files");
        Assert.True(res.StatusCode is HttpStatusCode.Forbidden or HttpStatusCode.NotFound);
    }

    [Fact]
    public async Task Upload_WithoutTask_RemainsUnlinked()
    {
        var ws = await CreateOwnerWithWorkspaceAsync();
        var res = await WithToken(ws.Token).PostAsync("/api/storage/upload", UploadForm(ws.WorkspaceId, null));
        Assert.Equal(HttpStatusCode.Created, res.StatusCode);
        Assert.Equal(System.Text.Json.JsonValueKind.Null, (await ReadJson(res)).GetProperty("taskId").ValueKind);
    }

    private const System.Text.Json.JsonValueKind JsonValueKindNull = System.Text.Json.JsonValueKind.Null;
}
