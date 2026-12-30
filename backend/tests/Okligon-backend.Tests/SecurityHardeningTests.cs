using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using Okligon_backend.Tests.Infrastructure;
using Xunit;

namespace Okligon_backend.Tests;

/// <summary>
/// Hitelesítés és munkamenetek megerősítése: fiókzárolás, eszközönkénti munkamenet, refresh token
/// újrahasználat-észlelés, jelszóváltáskori kijelentkeztetés, saját munkamenetek, fióktörlés, keresési hatókör.
/// </summary>
public class SecurityHardeningTests : ApiTestBase
{
    public SecurityHardeningTests(ApiFactory factory) : base(factory) { }

    private record Tokens(string Access, string Refresh);

    private async Task<Tokens> LoginRawAsync(string email, string password, string? deviceId = null)
    {
        var res = await Anonymous().PostAsJsonAsync("/api/auth/login", new { email, password, deviceId });
        var auth = (await ReadJson(res)).GetProperty("auth");
        return new Tokens(auth.GetProperty("accessToken").GetString()!, auth.GetProperty("refreshToken").GetString()!);
    }

    private Task<HttpResponseMessage> RefreshAsync(string refreshToken) =>
        Anonymous().PostAsJsonAsync("/api/auth/refresh", new { refreshToken });

    // ---------- Fiókzárolás ----------

    [Fact]
    public async Task Login_TenFailures_LocksAccount_EvenForCorrectPassword()
    {
        var user = await RegisterUserAsync("lock");

        for (var i = 0; i < 10; i++)
        {
            var bad = await Anonymous().PostAsJsonAsync("/api/auth/login", new { email = user.Email, password = "rossz-jelszo" });
            await AssertError(bad, HttpStatusCode.Unauthorized, "NINCS_HITELESITVE");
        }

        var locked = await Anonymous().PostAsJsonAsync("/api/auth/login", new { email = user.Email, password = user.Password });
        await AssertError(locked, HttpStatusCode.TooManyRequests, "FIOK_ZAROLVA");
    }

    [Fact]
    public async Task Login_SuccessResetsFailureCounter()
    {
        var user = await RegisterUserAsync("lockreset");

        for (var i = 0; i < 9; i++)
            await Anonymous().PostAsJsonAsync("/api/auth/login", new { email = user.Email, password = "rossz-jelszo" });

        await LoginRawAsync(user.Email, user.Password);

        // A számláló nullázódott: újabb hibás próbálkozás után sem zárolt a fiók.
        await Anonymous().PostAsJsonAsync("/api/auth/login", new { email = user.Email, password = "rossz-jelszo" });
        var ok = await Anonymous().PostAsJsonAsync("/api/auth/login", new { email = user.Email, password = user.Password });
        Assert.Equal(HttpStatusCode.OK, ok.StatusCode);
    }

    // ---------- Munkamenetek és refresh token ----------

    [Fact]
    public async Task Login_TwoDevices_KeepsBothSessionsValid()
    {
        var user = await RegisterUserAsync("dev2");
        var a = await LoginRawAsync(user.Email, user.Password, "device-a");
        var b = await LoginRawAsync(user.Email, user.Password, "device-b");

        Assert.Equal(HttpStatusCode.OK, (await RefreshAsync(a.Refresh)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await RefreshAsync(b.Refresh)).StatusCode);
    }

    [Fact]
    public async Task Login_SameDeviceAgain_RevokesPreviousSessionOfThatDevice()
    {
        var user = await RegisterUserAsync("dev1");
        var first = await LoginRawAsync(user.Email, user.Password, "device-x");
        var second = await LoginRawAsync(user.Email, user.Password, "device-x");

        await AssertError(await RefreshAsync(first.Refresh), HttpStatusCode.Unauthorized, "NINCS_HITELESITVE");
        Assert.Equal(HttpStatusCode.OK, (await RefreshAsync(second.Refresh)).StatusCode);
    }

    [Fact]
    public async Task Refresh_ReusingRotatedToken_AfterGracePeriod_RevokesSession()
    {
        var user = await RegisterUserAsync("reuse");
        var login = await LoginRawAsync(user.Email, user.Password);

        var rotated = (await ReadJson(await RefreshAsync(login.Refresh))).GetProperty("refreshToken").GetString()!;

        // A türelmi idő (tesztben 2 mp) letelte után a régi token bemutatása -> 401, és a munkamenet lezárul.
        await Task.Delay(TimeSpan.FromSeconds(3.5));
        await AssertError(await RefreshAsync(login.Refresh), HttpStatusCode.Unauthorized, "NINCS_HITELESITVE");
        await AssertError(await RefreshAsync(rotated), HttpStatusCode.Unauthorized, "NINCS_HITELESITVE");
    }

    [Fact]
    public async Task Refresh_ReusingRotatedToken_WithinGracePeriod_IssuesNewPair()
    {
        var user = await RegisterUserAsync("grace");
        var login = await LoginRawAsync(user.Email, user.Password);

        await ReadJson(await RefreshAsync(login.Refresh));   // a válasz "elveszett": a kliens a régi tokennel próbálkozik újra

        var retry = await RefreshAsync(login.Refresh);
        Assert.Equal(HttpStatusCode.OK, retry.StatusCode);
        var auth = await ReadJson(retry);
        var newRefresh = auth.GetProperty("refreshToken").GetString()!;
        var newAccess = auth.GetProperty("accessToken").GetString()!;

        Assert.Equal(HttpStatusCode.OK, (await WithToken(newAccess).GetAsync("/api/users/me")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await RefreshAsync(newRefresh)).StatusCode);
    }

    // ---------- Kérésenkénti munkamenet-ellenőrzés (a kiadott access token azonnal érvénytelen) ----------

    [Fact]
    public async Task AccessToken_AfterLogout_Returns401Immediately()
    {
        var user = await RegisterUserAsync("lgout");
        var tokens = await LoginRawAsync(user.Email, user.Password);
        Assert.Equal(HttpStatusCode.OK, (await WithToken(tokens.Access).GetAsync("/api/users/me")).StatusCode);   // gyorsítótár feltöltése

        var logout = await WithToken(tokens.Access).PostAsJsonAsync("/api/auth/logout", new { refreshToken = tokens.Refresh });
        Assert.True(logout.IsSuccessStatusCode);

        await AssertError(await WithToken(tokens.Access).GetAsync("/api/users/me"), HttpStatusCode.Unauthorized, "NINCS_HITELESITVE");
    }

    [Fact]
    public async Task AccessToken_AfterRemoteRevoke_Returns401_ButCurrentDeviceKeepsWorking()
    {
        var user = await RegisterUserAsync("remrev");
        var current = await LoginRawAsync(user.Email, user.Password, "dev-current");
        var other = await LoginRawAsync(user.Email, user.Password, "dev-other");
        Assert.Equal(HttpStatusCode.OK, (await WithToken(other.Access).GetAsync("/api/users/me")).StatusCode);

        Assert.Equal(HttpStatusCode.OK, (await WithToken(current.Access).DeleteAsync("/api/users/me/sessions")).StatusCode);

        await AssertError(await WithToken(other.Access).GetAsync("/api/users/me"), HttpStatusCode.Unauthorized, "NINCS_HITELESITVE");
        Assert.Equal(HttpStatusCode.OK, (await WithToken(current.Access).GetAsync("/api/users/me")).StatusCode);
    }

    [Fact]
    public async Task AccessToken_AfterSuspension_Returns401Immediately()
    {
        var user = await RegisterUserAsync("suspat");
        var tokens = await LoginRawAsync(user.Email, user.Password);
        Assert.Equal(HttpStatusCode.OK, (await WithToken(tokens.Access).GetAsync("/api/users/me")).StatusCode);

        Assert.Equal(HttpStatusCode.OK, (await (await AdminAsync()).PatchAsync($"/api/admin/users/{user.Id}/status", null)).StatusCode);

        await AssertError(await WithToken(tokens.Access).GetAsync("/api/users/me"), HttpStatusCode.Unauthorized, "NINCS_HITELESITVE");
    }

    [Fact]
    public async Task AccessToken_AfterPasswordChange_OtherDeviceRejected_CurrentKept()
    {
        var user = await RegisterUserAsync("pwtok");
        var current = await LoginRawAsync(user.Email, user.Password, "pw-here");
        var other = await LoginRawAsync(user.Email, user.Password, "pw-there");
        Assert.Equal(HttpStatusCode.OK, (await WithToken(other.Access).GetAsync("/api/users/me")).StatusCode);

        var res = await WithToken(current.Access).PostAsJsonAsync("/api/users/me/change-password",
            new { currentPassword = user.Password, newPassword = "UjJelszo1234!" });
        Assert.Equal(HttpStatusCode.NoContent, res.StatusCode);

        await AssertError(await WithToken(other.Access).GetAsync("/api/users/me"), HttpStatusCode.Unauthorized, "NINCS_HITELESITVE");
        Assert.Equal(HttpStatusCode.OK, (await WithToken(current.Access).GetAsync("/api/users/me")).StatusCode);
    }

    [Fact]
    public async Task ChangePassword_RevokesOtherSessions_KeepsCurrent()
    {
        var user = await RegisterUserAsync("chpw");
        var current = await LoginRawAsync(user.Email, user.Password, "here");
        var other = await LoginRawAsync(user.Email, user.Password, "there");

        var res = await WithToken(current.Access).PostAsJsonAsync("/api/users/me/change-password",
            new { currentPassword = user.Password, newPassword = "UjJelszo1234!" });
        Assert.Equal(HttpStatusCode.NoContent, res.StatusCode);

        Assert.Equal(HttpStatusCode.OK, (await RefreshAsync(current.Refresh)).StatusCode);
        await AssertError(await RefreshAsync(other.Refresh), HttpStatusCode.Unauthorized, "NINCS_HITELESITVE");
    }

    [Fact]
    public async Task MySessions_ListsCurrent_AndRevokesAnotherDevice()
    {
        var user = await RegisterUserAsync("mysess");
        var current = await LoginRawAsync(user.Email, user.Password, "laptop");
        var other = await LoginRawAsync(user.Email, user.Password, "phone");
        var client = WithToken(current.Access);

        var list = await ReadJson(await client.GetAsync("/api/users/me/sessions"));
        var sessions = list.EnumerateArray().ToList();
        Assert.True(sessions.Count >= 2);
        Assert.Single(sessions, s => s.GetProperty("isCurrent").GetBoolean());

        // A lista sorrendjére nem lehet építeni (másodperc pontos időbélyegek, a regisztrációs belépés is szerepel):
        // a "phone" munkamenetet a saját tokenjének "sid" claimje azonosítja.
        var otherId = Guid.Parse(new System.IdentityModel.Tokens.Jwt.JwtSecurityTokenHandler()
            .ReadJwtToken(other.Access).Claims.First(c => c.Type == "sid").Value);
        Assert.Contains(sessions, s => s.GetProperty("sessionId").GetGuid() == otherId);
        Assert.Equal(HttpStatusCode.NoContent, (await client.DeleteAsync($"/api/users/me/sessions/{otherId}")).StatusCode);

        await AssertError(await RefreshAsync(other.Refresh), HttpStatusCode.Unauthorized, "NINCS_HITELESITVE");
        Assert.Equal(HttpStatusCode.OK, (await RefreshAsync(current.Refresh)).StatusCode);
    }

    [Fact]
    public async Task MySessions_RevokeOthers_KeepsCurrent()
    {
        var user = await RegisterUserAsync("mysess2");
        var current = await LoginRawAsync(user.Email, user.Password, "one");
        var other = await LoginRawAsync(user.Email, user.Password, "two");

        var res = await WithToken(current.Access).DeleteAsync("/api/users/me/sessions");
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);

        await AssertError(await RefreshAsync(other.Refresh), HttpStatusCode.Unauthorized, "NINCS_HITELESITVE");
        Assert.Equal(HttpStatusCode.OK, (await RefreshAsync(current.Refresh)).StatusCode);
    }

    [Fact]
    public async Task MySessions_OtherUsersSession_Returns404()
    {
        var owner = await RegisterUserAsync("sessowner");
        var ownerTokens = await LoginRawAsync(owner.Email, owner.Password, "owner-dev");
        var ownerSessions = await ReadJson(await WithToken(ownerTokens.Access).GetAsync("/api/users/me/sessions"));
        var sessionId = ownerSessions.EnumerateArray().First().GetProperty("sessionId").GetGuid();

        var intruder = await RegisterUserAsync("sessintr");
        var res = await WithToken(intruder.Token).DeleteAsync($"/api/users/me/sessions/{sessionId}");

        await AssertError(res, HttpStatusCode.NotFound, "NEM_TALALHATO");
        Assert.Equal(HttpStatusCode.OK, (await RefreshAsync(ownerTokens.Refresh)).StatusCode);
    }

    [Fact]
    public async Task AdminCloseSessions_WithoutUserId_Returns400()
    {
        var res = await (await AdminAsync()).DeleteAsync("/api/auth/sessions");
        await AssertError(res, HttpStatusCode.BadRequest, "ERVENYTELEN_KERES");
    }

    [Fact]
    public async Task AdminCloseSessions_ForUser_RevokesOnlyThatUser()
    {
        var target = await RegisterUserAsync("admrev");
        var tokens = await LoginRawAsync(target.Email, target.Password);
        var bystander = await RegisterUserAsync("admby");
        var bystanderTokens = await LoginRawAsync(bystander.Email, bystander.Password);

        var res = await (await AdminAsync()).DeleteAsync($"/api/auth/sessions?userId={target.Id}");
        Assert.Equal(HttpStatusCode.NoContent, res.StatusCode);

        await AssertError(await RefreshAsync(tokens.Refresh), HttpStatusCode.Unauthorized, "NINCS_HITELESITVE");
        Assert.Equal(HttpStatusCode.OK, (await RefreshAsync(bystanderTokens.Refresh)).StatusCode);
    }

    [Fact]
    public async Task Suspension_RevokesSessionsImmediately()
    {
        var user = await RegisterUserAsync("susp");
        var tokens = await LoginRawAsync(user.Email, user.Password);
        var admin = await AdminAsync();

        Assert.Equal(HttpStatusCode.OK, (await admin.PatchAsync($"/api/admin/users/{user.Id}/status", null)).StatusCode);
        await AssertError(await RefreshAsync(tokens.Refresh), HttpStatusCode.Unauthorized, "NINCS_HITELESITVE");

        // Visszaállítás után újra be tud jelentkezni.
        Assert.Equal(HttpStatusCode.OK, (await admin.PatchAsync($"/api/admin/users/{user.Id}/status", null)).StatusCode);
        await LoginRawAsync(user.Email, user.Password);
    }

    // ---------- Fióktörlés ----------

    private Task<HttpResponseMessage> DeleteMeAsync(string token, object? body) =>
        WithToken(token).SendAsync(new HttpRequestMessage(HttpMethod.Delete, "/api/users/me")
        {
            Content = body == null ? null : JsonContent.Create(body)
        });

    [Fact]
    public async Task DeleteMe_WithoutPassword_Returns400()
    {
        var user = await RegisterUserAsync("delnopw");
        await AssertError(await DeleteMeAsync(user.Token, new { password = "" }), HttpStatusCode.BadRequest, "ERVENYTELEN_KERES");
    }

    [Fact]
    public async Task DeleteMe_WrongPassword_Returns400()
    {
        var user = await RegisterUserAsync("delbadpw");
        await AssertError(await DeleteMeAsync(user.Token, new { password = "rossz" }), HttpStatusCode.BadRequest, "ERVENYTELEN_KERES");
    }

    [Fact]
    public async Task DeleteMe_WorkspaceOwner_Returns409()
    {
        var ws = await CreateOwnerWithWorkspaceAsync();
        var res = await DeleteMeAsync(ws.Owner.Token, new { password = ws.Owner.Password });
        await AssertError(res, HttpStatusCode.Conflict, "UTKOZES");
    }

    [Fact]
    public async Task DeleteMe_TwoFactorUser_RequiresCode()
    {
        // A seedelt 2FA-s felhasználó tokent csak 2FA után kap; itt a kód hiányát a jelszóellenőrzés után vizsgáljuk.
        var user = await RegisterUserAsync("del2fa");
        var setup = await WithToken(user.Token).PostAsync("/api/auth/me/2fa/enable-email",
            JsonContent.Create(new { password = user.Password }));
        Assert.Equal(HttpStatusCode.OK, setup.StatusCode);

        var res = await DeleteMeAsync(user.Token, new { password = user.Password });
        await AssertError(res, HttpStatusCode.BadRequest, "ERVENYTELEN_KERES");
    }

    [Fact]
    public async Task DeleteMe_RevokesSessions()
    {
        var user = await RegisterUserAsync("delsess");
        var tokens = await LoginRawAsync(user.Email, user.Password);

        Assert.Equal(HttpStatusCode.OK, (await DeleteMeAsync(tokens.Access, new { password = user.Password })).StatusCode);
        await AssertError(await RefreshAsync(tokens.Refresh), HttpStatusCode.Unauthorized, "NINCS_HITELESITVE");
    }

    // ---------- Keresés és nyilvános profil ----------

    [Fact]
    public async Task Search_OnlyFindsUsersSharingAWorkspace()
    {
        var loner = await RegisterUserAsync("loner");
        var res = await ReadJson(await WithToken(loner.Token).GetAsync("/api/users/search?q=david.horvath"));
        Assert.Equal(0, res.GetArrayLength());

        var colleague = await UserAsync(TestData.ViewerEmail);
        var found = await ReadJson(await colleague.GetAsync("/api/users/search?q=david.horvath"));
        Assert.Contains(found.EnumerateArray(), u => u.GetProperty("userId").GetGuid() == TestData.DevId);
    }

    [Fact]
    public async Task Search_AsSystemAdmin_FindsEveryone()
    {
        var res = await ReadJson(await (await AdminAsync()).GetAsync("/api/users/search?q=nora.papp"));
        Assert.Contains(res.EnumerateArray(), u => u.GetProperty("userId").GetGuid() == TestData.OutsiderId);
    }

    [Fact]
    public async Task PublicProfile_NoSharedWorkspace_HidesEmail()
    {
        var stranger = await RegisterUserAsync("stranger");
        var profile = await ReadJson(await WithToken(stranger.Token).GetAsync($"/api/users/{TestData.DevId}"));
        Assert.Equal(JsonValueKind.Null, profile.GetProperty("email").ValueKind);

        var colleague = await ReadJson(await (await UserAsync(TestData.ViewerEmail)).GetAsync($"/api/users/{TestData.DevId}"));
        Assert.Equal(TestData.DevEmail, colleague.GetProperty("email").GetString());
    }

    // ---------- Megerősítés (hardening) ----------

    [Theory]
    [InlineData("http://example.com/a.png")]
    [InlineData("javascript:alert(1)")]
    [InlineData("data:image/png;base64,AAAA")]
    public async Task UpdateProfile_NonHttpsAvatar_Returns400(string avatarUrl)
    {
        var user = await RegisterUserAsync("avbad");
        var res = await WithToken(user.Token).PutAsJsonAsync("/api/users/me", new { name = user.Name, avatarURL = avatarUrl });
        await AssertError(res, HttpStatusCode.BadRequest, "ERVENYTELEN_KERES");
    }

    [Fact]
    public async Task UpdateProfile_HttpsAvatar_Returns200()
    {
        var user = await RegisterUserAsync("avok");
        var res = await WithToken(user.Token).PutAsJsonAsync("/api/users/me", new { name = user.Name, avatarURL = "https://example.com/a.png" });
        Assert.Equal("https://example.com/a.png", (await ReadJson(res)).GetProperty("avatarUrl").GetString());
    }

    [Fact]
    public async Task Upload_Over25MB_Returns400()
    {
        var ws = await CreateOwnerWithWorkspaceAsync();
        var form = new MultipartFormDataContent
        {
            { new StringContent(ws.WorkspaceId.ToString()), "WorkspaceId" },
            { new StringContent(Guid.Empty.ToString()), "UserId" },
            { new ByteArrayContent(new byte[25 * 1024 * 1024 + 1]), "File", "nagy.bin" }
        };

        var res = await WithToken(ws.Token).PostAsync("/api/storage/upload", form);
        await AssertError(res, HttpStatusCode.BadRequest, "ERVENYTELEN_KERES");
    }

    [Fact]
    public async Task Responses_CarryNoSniffHeader()
    {
        var res = await Anonymous().GetAsync("/api/users/me");
        Assert.Equal("nosniff", res.Headers.GetValues("X-Content-Type-Options").Single());
    }
}
