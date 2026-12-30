using System.Net;
using System.Net.Http.Json;
using Okligon_backend.Tests.Infrastructure;
using Xunit;

namespace Okligon_backend.Tests;

/// <summary>A bejelentkezett jelszó-ellenőrzések a fiókzárolásba számítanak, az e-mailes kód kérése korlátozott.</summary>
public class PasswordAttemptLimitTests : ApiTestBase
{
    public PasswordAttemptLimitTests(ApiFactory factory) : base(factory) { }

    private const string Wrong = "RosszJelszo1!";

    private static Task<HttpResponseMessage> SendAsync(HttpClient client, string operation, string password)
    {
        var (method, url, body) = operation switch
        {
            "setup" => (HttpMethod.Post, "/api/auth/2fa/setup", (object)new { password }),
            "disable" => (HttpMethod.Delete, "/api/auth/2fa/disable", password),
            "enable-email" => (HttpMethod.Post, "/api/auth/me/2fa/enable-email", new { password }),
            "recovery-codes" => (HttpMethod.Post, "/api/auth/me/2fa/recovery-codes", new { password }),
            "change-password" => (HttpMethod.Post, "/api/users/me/change-password",
                new { currentPassword = password, newPassword = "UjJelszo1234!" }),
            _ => (HttpMethod.Delete, "/api/users/me", new { password }),
        };
        return client.SendAsync(new HttpRequestMessage(method, url) { Content = JsonContent.Create(body) });
    }

    [Theory]
    [InlineData("setup")]
    [InlineData("disable")]
    [InlineData("enable-email")]
    [InlineData("recovery-codes")]
    [InlineData("change-password")]
    [InlineData("delete-account")]
    public async Task RepeatedWrongPassword_LocksAccount(string operation)
    {
        var user = await RegisterUserAsync("lim");
        var client = WithToken(user.Token);
        // A kódok újragenerálása csak bekapcsolt 2FA-nál jut el a jelszó-ellenőrzésig.
        if (operation is "recovery-codes" or "disable")
            Assert.Equal(HttpStatusCode.OK, (await SendAsync(client, "enable-email", user.Password)).StatusCode);

        for (var i = 0; i < 10; i++)
            await AssertError(await SendAsync(client, operation, Wrong), HttpStatusCode.BadRequest, "ERVENYTELEN_KERES");

        await AssertError(await SendAsync(client, operation, user.Password), HttpStatusCode.TooManyRequests, "FIOK_ZAROLVA");
    }

    [Fact]
    public async Task SecondFactorCode_CannotBeRequestedAgainWithin30Seconds()
    {
        var user = await RegisterUserAsync("cool");
        var client = WithToken(user.Token);
        Assert.Equal(HttpStatusCode.OK, (await SendAsync(client, "enable-email", user.Password)).StatusCode);

        Assert.Equal(HttpStatusCode.NoContent, (await client.PostAsync("/api/users/me/2fa-code", null)).StatusCode);

        await AssertError(await client.PostAsync("/api/users/me/2fa-code", null), HttpStatusCode.TooManyRequests, "TUL_SOK_KERES");
    }

    [Theory]
    [InlineData("change-password")]
    [InlineData("login")]
    public async Task ParallelWrongPasswords_CannotExceedTheThreshold(string operation)
    {
        var user = await RegisterUserAsync("par");
        var client = WithToken(user.Token);
        Task<HttpResponseMessage> Try(string password) => operation == "login"
            ? Anonymous().PostAsJsonAsync("/api/auth/login", new { email = user.Email, password })
            : SendAsync(client, operation, password);

        var responses = await Task.WhenAll(Enumerable.Range(0, 30).Select(_ => Try(Wrong)).ToList());

        // Legfeljebb a küszöbnyi kérés jelszavát ellenőrizheti a szerver, a többi zárolást kap.
        var verified = responses.Count(r => r.StatusCode != HttpStatusCode.TooManyRequests);
        Assert.InRange(verified, 1, 10);
        await AssertError(await Try(user.Password), HttpStatusCode.TooManyRequests, "FIOK_ZAROLVA");
    }

    [Fact]
    public async Task CorrectPasswords_DoNotUseUpTheAttempts()
    {
        var user = await RegisterUserAsync("ok");
        var client = WithToken(user.Token);
        for (var i = 0; i < 9; i++)
            await AssertError(await SendAsync(client, "setup", Wrong), HttpStatusCode.BadRequest, "ERVENYTELEN_KERES");

        for (var i = 0; i < 3; i++)
            Assert.Equal(HttpStatusCode.OK, (await SendAsync(client, "setup", user.Password)).StatusCode);

        await AssertError(await SendAsync(client, "setup", Wrong), HttpStatusCode.BadRequest, "ERVENYTELEN_KERES");
        await AssertError(await SendAsync(client, "setup", user.Password), HttpStatusCode.TooManyRequests, "FIOK_ZAROLVA");
    }
}
