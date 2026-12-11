using System.IdentityModel.Tokens.Jwt;
using System.Net.Http.Json;
using Microsoft.AspNetCore.Http.Connections;
using Microsoft.AspNetCore.SignalR.Client;
using Microsoft.Extensions.DependencyInjection;
using PROTOTYPE_backend.Services.Chat;
using PROTOTYPE_backend.Tests.Infrastructure;
using Xunit;

namespace PROTOTYPE_backend.Tests;

/// <summary>A nyitott SignalR kapcsolatok lezárása a munkamenet visszavonása után (HubSessionWatcher).</summary>
public class HubSessionWatcherTests : ApiTestBase
{
    public HubSessionWatcherTests(ApiFactory factory) : base(factory) { }

    private sealed record Login(string Access, string Refresh, Guid SessionId);

    private async Task<Login> LoginAsync(TestUser user, string deviceId)
    {
        var res = await Anonymous().PostAsJsonAsync("/api/auth/login", new { email = user.Email, password = user.Password, deviceId });
        var auth = (await ReadJson(res)).GetProperty("auth");
        var access = auth.GetProperty("accessToken").GetString()!;
        var sid = Guid.Parse(new JwtSecurityTokenHandler().ReadJwtToken(access).Claims.First(c => c.Type == "sid").Value);
        return new Login(access, auth.GetProperty("refreshToken").GetString()!, sid);
    }

    [Fact]
    public async Task Watcher_AbortsConnectionOfRevokedSession_AndKeepsOthers()
    {
        var user = await RegisterUserAsync("hubw");
        var revoked = await LoginAsync(user, "hub-a");
        var kept = await LoginAsync(user, "hub-b");

        var tracker = Factory.Services.GetRequiredService<HubConnectionTracker>();
        var watcher = Factory.Services.GetRequiredService<HubSessionWatcher>();

        var revokedAborted = false;
        var keptAborted = false;
        var revokedConn = Guid.NewGuid().ToString();
        var keptConn = Guid.NewGuid().ToString();
        tracker.Add(revokedConn, user.Id, revoked.SessionId, () => revokedAborted = true);
        tracker.Add(keptConn, user.Id, kept.SessionId, () => keptAborted = true);

        try
        {
            // Érvényes munkamenetek: semmi sem záródik le.
            await watcher.CheckAsync();
            Assert.False(revokedAborted);
            Assert.False(keptAborted);

            // Az egyik eszköz kijelentkezik -> csak annak a kapcsolata záródik le.
            var logout = await WithToken(revoked.Access).PostAsJsonAsync("/api/auth/logout", new { refreshToken = revoked.Refresh });
            Assert.True(logout.IsSuccessStatusCode);

            await watcher.CheckAsync();
            Assert.True(revokedAborted);
            Assert.False(keptAborted);
        }
        finally
        {
            tracker.Remove(revokedConn);
            tracker.Remove(keptConn);
        }
    }

    private HubConnection BuildHub(string accessToken) =>
        new HubConnectionBuilder()
            .WithUrl(new Uri(Factory.Server.BaseAddress, "/hubs/chat"), options =>
            {
                options.HttpMessageHandlerFactory = _ => Factory.Server.CreateHandler();
                options.Transports = HttpTransportType.LongPolling;   // a TestServer nem szolgál ki valódi WebSocketet
                options.AccessTokenProvider = () => Task.FromResult<string?>(accessToken);
            })
            .Build();

    private static async Task WaitUntilAsync(Func<bool> condition, int timeoutMs = 5000)
    {
        var until = DateTime.UtcNow.AddMilliseconds(timeoutMs);
        while (!condition() && DateTime.UtcNow < until) await Task.Delay(50);
    }

    [Fact]
    public async Task RealHubConnection_IsClosedByWatcher_AfterLogout()
    {
        var user = await RegisterUserAsync("hubr");
        var login = await LoginAsync(user, "hub-real");
        var watcher = Factory.Services.GetRequiredService<HubSessionWatcher>();

        await using var hub = BuildHub(login.Access);
        var closed = false;
        hub.Closed += _ => { closed = true; return Task.CompletedTask; };

        await hub.StartAsync();
        Assert.Equal(HubConnectionState.Connected, hub.State);

        // Érvényes munkamenet: az ellenőrző kör nem zárja le.
        await watcher.CheckAsync();
        await Task.Delay(300);
        Assert.Equal(HubConnectionState.Connected, hub.State);

        var logout = await WithToken(login.Access).PostAsJsonAsync("/api/auth/logout", new { refreshToken = login.Refresh });
        Assert.True(logout.IsSuccessStatusCode);

        Assert.True(await watcher.CheckAsync() >= 1);
        await WaitUntilAsync(() => closed);
        Assert.True(closed);
        Assert.NotEqual(HubConnectionState.Connected, hub.State);
    }

    [Fact]
    public async Task RealHubConnection_WithRevokedSessionToken_CannotConnect()
    {
        var user = await RegisterUserAsync("hubn");
        var login = await LoginAsync(user, "hub-denied");
        await WithToken(login.Access).PostAsJsonAsync("/api/auth/logout", new { refreshToken = login.Refresh });

        await using var hub = BuildHub(login.Access);
        await Assert.ThrowsAnyAsync<Exception>(() => hub.StartAsync());
        Assert.NotEqual(HubConnectionState.Connected, hub.State);
    }

    [Fact]
    public async Task Watcher_AbortsConnection_WhenUserSuspended()
    {
        var user = await RegisterUserAsync("hubs");
        var login = await LoginAsync(user, "hub-s");

        var tracker = Factory.Services.GetRequiredService<HubConnectionTracker>();
        var watcher = Factory.Services.GetRequiredService<HubSessionWatcher>();

        var aborted = false;
        var conn = Guid.NewGuid().ToString();
        tracker.Add(conn, user.Id, login.SessionId, () => aborted = true);

        try
        {
            await watcher.CheckAsync();
            Assert.False(aborted);

            await (await AdminAsync()).PatchAsync($"/api/admin/users/{user.Id}/status", null);

            await watcher.CheckAsync();
            Assert.True(aborted);
        }
        finally
        {
            tracker.Remove(conn);
        }
    }
}
