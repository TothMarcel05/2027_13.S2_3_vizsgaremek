
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;
using Microsoft.OpenApi.Models;
using Okligon_backend.Authorization;
using Okligon_backend.Data;
using Okligon_backend.Extensions;
using Okligon_backend.Hubs;
using Okligon_backend.Logging;
using Okligon_backend.Middleware;
using Okligon_backend.Security;
using Okligon_backend.Services.Admin;
using Okligon_backend.Services.Auth;
using Okligon_backend.Services.Calendar;
using Okligon_backend.Services.Chat;
using Okligon_backend.Services.Email;
using Okligon_backend.Services.Invitations;
using Okligon_backend.Services.Notification;
using Okligon_backend.Services.Projects;
using Okligon_backend.Services.SoftDelete;
using Okligon_backend.Services.Storage;
using Okligon_backend.Services.Token;
using Okligon_backend.Services.Users;
using Okligon_backend.Services.Workspaces;
using Scalar.AspNetCore;
using System.Security.Claims;
using System.Text;
using System.Threading.RateLimiting;

var builder = WebApplication.CreateBuilder(args);

builder.Configuration.AddJsonFile("errorMessages.json", optional: false, reloadOnChange: true);

// Fájlnaplózás (logs/log-yyyyMMdd.txt); az admin naplónézegető ugyanezt a könyvtárat olvassa.
builder.Services.AddSingleton(new LogFileLocation(Path.Combine(builder.Environment.ContentRootPath, "logs")));
builder.Logging.AddProvider(new FileLoggerProvider(
    Path.Combine(builder.Environment.ContentRootPath, "logs"),
    retainedFileCount: builder.Configuration.GetValue("FileLogging:RetainedFileCountLimit", 30),
    fileSizeLimitBytes: builder.Configuration.GetValue("FileLogging:FileSizeLimitBytes", 104_857_600L)));

// Rögzített alkalmazásnév: a titkosított 2FA kulcsok nem függnek a projektmappa útvonalától.
builder.Services.AddDataProtection().SetApplicationName("Okligon");

builder.Services.AddExceptionHandler<GlobalExceptionHandler>();
builder.Services.AddProblemDetails();

builder.Services.AddControllers()
    .ConfigureApiBehaviorOptions(options =>
    {
        // Modellvalidációs hibák egységes { "error": { "message", "code" } } formátumban
        options.InvalidModelStateResponseFactory = context =>
        {
            var messages = context.ModelState.Values
                .SelectMany(v => v.Errors)
                .Select(e => string.IsNullOrWhiteSpace(e.ErrorMessage) ? "Érvénytelen kérés." : e.ErrorMessage)
                .Distinct()
                .ToList();

            return new Microsoft.AspNetCore.Mvc.BadRequestObjectResult(new
            {
                error = new
                {
                    message = messages.Count > 0 ? string.Join(" ", messages) : "A küldött adatok formátuma hibás.",
                    code = "ERVENYTELEN_KERES"
                }
            });
        };
    });

builder.Services.AddEndpointsApiExplorer();
builder.Services.AddSwaggerGen(c =>
{
    c.CustomSchemaIds(type => type.FullName);

    c.AddSecurityDefinition("Bearer", new OpenApiSecurityScheme
    {
        Description = "Illeszd be a JWT tokent!",
        Name = "Authorization",
        In = ParameterLocation.Header,
        Type = SecuritySchemeType.Http,
        Scheme = "Bearer",              
        BearerFormat = "JWT"
    });

    c.AddSecurityRequirement(new OpenApiSecurityRequirement
    {
        {
            new OpenApiSecurityScheme
            {
                Reference = new OpenApiReference
                {
                    Type = ReferenceType.SecurityScheme,
                    Id = "Bearer"
                }
            },
            Array.Empty<string>()
        }
    });
});

var connectionString = builder.Configuration.GetConnectionString("DefaultConnection");
builder.Services.AddDbContext<AppDbContext>(options =>
    options.UseMySql(connectionString, ServerVersion.AutoDetect(connectionString)));

builder.Services.AddHttpContextAccessor();

builder.Services.AddSingleton<IAuthorizationPolicyProvider, PermissionPolicyProvider>();
builder.Services.AddAuthorization();

builder.Services.AddScoped<ISoftDeleteService, SoftDeleteService>();
builder.Services.AddScoped<IWorkspaceService, WorkspaceService>();
builder.Services.AddScoped<IStorageService, StorageService>();
builder.Services.AddScoped<IAdminService, AdminService>();
builder.Services.AddMemoryCache();
builder.Services.AddSingleton<ISessionValidator, SessionValidator>();
builder.Services.AddScoped<IAuthService, AuthService>();
builder.Services.AddScoped<ICalendarService, CalendarService>();
builder.Services.AddScoped<ITokenService, TokenService>();
builder.Services.AddScoped<IUserService, UserService>();
builder.Services.AddScoped<IPermissionLoader, PermissionLoader>();
builder.Services.AddScoped<IAuthorizationHandler, PermissionHandler>();
builder.Services.AddScoped<IEmailService, EmailService>();
builder.Services.AddScoped<INotificationService, NotificationService>();
builder.Services.AddScoped<IProjectService, ProjectService>();
builder.Services.AddScoped<IChatService, ChatService>();
builder.Services.AddScoped<IInvitationService, InvitationService>();
builder.Services.AddScoped<INotificationPublisher, NotificationPublisher>();
builder.Services.AddScoped<IProjectBroadcastService, ProjectBroadcastService>();
builder.Services.AddScoped<IDeadlineReminderService, DeadlineReminderService>();
builder.Services.AddSingleton<IRoomPresence, RoomPresence>();
builder.Services.AddHostedService<DeadlineReminderWorker>();
builder.Services.AddScoped<IProjectCollaborationService, ProjectCollaborationService>();
builder.Services.AddScoped<IAvatarStorage, AvatarStorage>();
builder.Services.AddHostedService<Okligon_backend.Services.SoftDelete.RetentionPurgeService>();

builder.Services.AddSignalR();
builder.Services.AddSingleton<HubConnectionTracker>();
builder.Services.AddSingleton<IHubConnectionTracker>(sp => sp.GetRequiredService<HubConnectionTracker>());
builder.Services.AddSingleton<HubSessionWatcher>();
builder.Services.AddHostedService(sp => sp.GetRequiredService<HubSessionWatcher>());

// Engedélyezett frontend originök: "Cors:AllowedOrigins" (appsettings / környezeti változó), alapértelmezés a helyi fejlesztői portok.
var corsOrigins = builder.Configuration.GetSection("Cors:AllowedOrigins").Get<string[]>() is { Length: > 0 } configured
    ? configured
    : ["http://localhost:5173", "http://localhost:4200", "http://localhost:3000"];

builder.Services.AddCors(options =>
{
    options.AddDefaultPolicy(policy =>
        policy.WithOrigins(corsOrigins)
              .AllowAnyHeader()
              .AllowAnyMethod()
              .AllowCredentials());
});


var jwtSection = builder.Configuration.GetSection("JwtSettings");

builder.Services
    .AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
    .AddJwtBearer(options =>
    {
        options.TokenValidationParameters = new TokenValidationParameters
        {
            ValidateIssuer = true,
            ValidIssuer = jwtSection["Issuer"],

            ValidateAudience = true,
            ValidAudience = jwtSection["Audience"],

            ValidateIssuerSigningKey = true,
            IssuerSigningKey = new SymmetricSecurityKey(
                Encoding.UTF8.GetBytes(jwtSection["Secret"]!)),

            ValidateLifetime = true,
            ClockSkew = TimeSpan.FromSeconds(30)
        };

        // SignalR (WebSocket) nem tud Authorization headert küldeni -> access_token query paraméter
        options.Events = new JwtBearerEvents
        {
            // A hozzáférési token csak érvényes (nem visszavont / lejárt) munkamenethez tartozhat: a "sid" claim
            // kötelező, a munkamenet és a felhasználó állapotát rövid ideig gyorsítótárazva ellenőrizzük.
            OnTokenValidated = async context =>
            {
                var principal = context.Principal;
                var sessionId = principal?.GetSessionId();
                if (principal == null || sessionId == null)
                {
                    context.Fail("A token nem tartalmaz munkamenet-azonosítót.");
                    return;
                }

                Guid userId;
                try { userId = principal.GetUserId(); }
                catch (UnauthorizedAccessException)
                {
                    context.Fail("A token nem tartalmaz felhasználó-azonosítót.");
                    return;
                }

                var validator = context.HttpContext.RequestServices.GetRequiredService<ISessionValidator>();
                // A rendszerszerepkör is egyezzen az adatbázissal: visszaminősítés után a régi token nem használható.
                if (!await validator.IsActiveAsync(userId, sessionId.Value, principal.FindFirstValue(ClaimTypes.Role)))
                    context.Fail("A munkamenet visszavont, lejárt vagy a fiók inaktív.");
            },
            OnMessageReceived = context =>
            {
                var accessToken = context.Request.Query["access_token"];
                if (!string.IsNullOrEmpty(accessToken) &&
                    context.HttpContext.Request.Path.StartsWithSegments("/hubs"))
                {
                    context.Token = accessToken;
                }
                return Task.CompletedTask;
            }
        };
    });

builder.Services.AddRateLimiter(options =>
{
    options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    options.AddAuthRateLimit(builder.Configuration);
});


var app = builder.Build();

if (app.Environment.IsDevelopment())
{
    using var scope = app.Services.CreateScope();
    await DatabaseInitializer.InitializeAsync(scope.ServiceProvider, app.Environment);
}

// A böngésző ne találgassa a feltöltött fájlok típusát (MIME sniffing -> tárolt XSS ellen).
// OnStarting: a hibakezelő által újraírt válaszokra is rákerül.
app.Use(async (context, next) =>
{
    context.Response.OnStarting(() =>
    {
        context.Response.Headers["X-Content-Type-Options"] = "nosniff";
        return Task.CompletedTask;
    });
    await next();
});

app.UseExceptionHandler();

app.UseStatusCodePages(async context =>
{
    var response = context.HttpContext.Response;
    var request = context.HttpContext.Request;

    if (response.HasStarted) return;

    var statusKey = response.StatusCode.ToString();
    var section = app.Configuration.GetSection($"ErrorCatalog:StatusCodes:{statusKey}");

    if (!section.Exists())
    {
        section = app.Configuration.GetSection("ErrorCatalog:StatusCodes:Default");
    }

    var errorCode = section["Code"] ?? "HTTP_HIBA";
    var rawMessage = section["Message"] ?? "Hiba történt a kérés során.";

    var formattedMessage = rawMessage
        .Replace("{method}", request.Method)
        .Replace("{path}", request.Path)
        .Replace("{statusCode}", statusKey);

    await response.WriteAsJsonAsync(new
    {
        error = new
        {
            message = formattedMessage,
            code = errorCode
        }
    });
});

if (app.Environment.IsDevelopment())
{
    app.UseSwagger(options =>
    {
        options.RouteTemplate = "openapi/{documentName}.json";
    });
    app.MapScalarApiReference();
}

// Fejlesztésben (és az integrációs tesztekben) HTTP-n fut a Vite proxy mögött; máshol kötelező a HTTPS.
if (!app.Environment.IsDevelopment())
{
    app.UseHsts();
    app.UseHttpsRedirection();
}


app.UseRouting();

app.UseCors();

app.UseRateLimiter();
app.UseAuthentication();
app.UseAuthorization();

app.MapControllers();
app.MapHub<ChatHub>("/hubs/chat");

app.Run();

// A WebApplicationFactory<Program> (integrációs tesztek) eléréséhez szükséges.
public partial class Program { }
