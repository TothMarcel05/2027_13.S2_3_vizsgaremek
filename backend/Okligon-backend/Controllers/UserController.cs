using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Logging;
using Okligon_backend.DTOs.Users;
using Okligon_backend.Extensions;
using Okligon_backend.Services.Auth;
using Okligon_backend.Services.Users;

namespace Okligon_backend.Controllers
{
    [Authorize]
    [ApiController]
    [Route("api/users")]
    public class UserController : ControllerBase
    {
        private readonly IUserService _userService;
        private readonly IAuthService _authService;
        private readonly IAvatarStorage _avatars;
        private readonly ILogger<UserController> _logger;

        public UserController(IUserService userService, IAuthService authService, IAvatarStorage avatars, ILogger<UserController> logger)
        {
            _userService = userService;
            _authService = authService;
            _avatars = avatars;
            _logger = logger;
        }

        // 1. GET /api/users/me -> Saját adatok lekérése
        [HttpGet("me")]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status401Unauthorized)]
        [ProducesResponseType(StatusCodes.Status404NotFound)]
        [ProducesResponseType(StatusCodes.Status500InternalServerError)]
        public async Task<IActionResult> GetCurrentUserProfile()
        {
            var userId = User.GetUserId();
            var profile = await _userService.GetUserProfileAsync(userId);

            if (profile == null)
            {
                return NotFound(new { error = new { message = "A felhasználó nem található.", code = "NEM_TALALHATO" } });
            }

            return Ok(profile);
            
        }

        // 2. PUT /api/users/me -> Saját adatok frissítése
        [HttpPut("me")]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status400BadRequest)]
        [ProducesResponseType(StatusCodes.Status401Unauthorized)]
        [ProducesResponseType(StatusCodes.Status404NotFound)]
        [ProducesResponseType(StatusCodes.Status500InternalServerError)]
        public async Task<IActionResult> UpdateCurrentUserProfile([FromBody] UserModifyRequestDto dto)
        {
            if (string.IsNullOrWhiteSpace(dto.Name))
            {
                return BadRequest(new { error = new { message = "A felhasználó neve nem lehet üres.", code = "ERVENYTELEN_KERES" } });
            }

            var userId = User.GetUserId();
            var updatedProfile = await _userService.UpdateUserProfileAsync(userId, dto);

            if (updatedProfile == null)
            {
                return NotFound(new { error = new { message = "A felhasználó nem található.", code = "NEM_TALALHATO" } });
            }

            return Ok(updatedProfile);
            
        }

        // 3. POST /api/users/me/change-password -> Jelszó módosítása
        [HttpPost("me/change-password")]
        [ProducesResponseType(StatusCodes.Status204NoContent)]
        [ProducesResponseType(StatusCodes.Status400BadRequest)]
        [ProducesResponseType(StatusCodes.Status401Unauthorized)]
        [ProducesResponseType(StatusCodes.Status500InternalServerError)]
        public async Task<IActionResult> ChangePassword([FromBody] ChangePasswordRequestDto dto)
        {
            if (string.IsNullOrWhiteSpace(dto.CurrentPassword) || string.IsNullOrWhiteSpace(dto.NewPassword))
            {
                return BadRequest(new { error = new { message = "A jelenlegi és az új jelszó megadása kötelező.", code = "ERVENYTELEN_KERES" } });
            }

            if (dto.NewPassword.Length < 8)
            {
                return BadRequest(new { error = new { message = "Az új jelszónak legalább 8 karakter hosszúnak kell lennie.", code = "ERVENYTELEN_KERES" } });
            }

            if (dto.CurrentPassword == dto.NewPassword)
            {
                return BadRequest(new { error = new { message = "Az új jelszó nem egyezhet meg a jelenlegi jelszóval.", code = "ERVENYTELEN_KERES" } });
            }

            var userId = User.GetUserId();
            var success = await _userService.ChangePasswordAsync(userId, dto, User.GetSessionId());

            if (!success)
            {
                return BadRequest(new { error = new { message = "A jelenlegi jelszó hibás vagy a felhasználó nem található.", code = "ERVENYTELEN_KERES" } });
            }

            return NoContent();
            
        }

        // 4. DELETE /api/users/me -> Saját fiók törlése (Soft delete)
        // Törzs: { password, code? } — jelszó, és bekapcsolt 2FA esetén a második faktor kódja kötelező.
        // Munkaterület-tulajdonos nem törölheti a fiókját (409), és törléskor minden munkamenete lezárul.
        [HttpDelete("me")]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status400BadRequest)]
        [ProducesResponseType(StatusCodes.Status401Unauthorized)]
        [ProducesResponseType(StatusCodes.Status404NotFound)]
        [ProducesResponseType(StatusCodes.Status409Conflict)]
        [ProducesResponseType(StatusCodes.Status500InternalServerError)]
        public async Task<IActionResult> DeleteCurrentUserAccount([FromBody] DeleteAccountRequestDto? dto)
        {
            var userId = User.GetUserId();

            if (dto == null || string.IsNullOrWhiteSpace(dto.Password)
                || !await _authService.VerifyPasswordAndSecondFactorAsync(userId, dto.Password, dto.Code))
            {
                return BadRequest(new { error = new { message = "Hibás jelszó vagy megerősítő kód.", code = "ERVENYTELEN_KERES" } });
            }

            var result = await _userService.DeleteUserAccountAsync(userId);

            if (result == null)
            {
                return NotFound(new { error = new { message = "A felhasználó nem található.", code = "NEM_TALALHATO" } });
            }

            return Ok(result);
            
        }

        // 5. GET /api/users/{id} -> Egy adott csapattag publikus profilja
        [HttpGet("{id:guid}")]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status400BadRequest)]
        [ProducesResponseType(StatusCodes.Status401Unauthorized)]
        [ProducesResponseType(StatusCodes.Status404NotFound)]
        [ProducesResponseType(StatusCodes.Status500InternalServerError)]
        public async Task<IActionResult> GetPublicProfile(Guid id)
        {
            if (id == Guid.Empty)
            {
                return BadRequest(new { error = new { message = "Érvénytelen felhasználói azonosító.", code = "ERVENYTELEN_KERES" } });
            }

            var publicProfile = await _userService.GetPublicProfileByIdAsync(id, User.GetUserId(), User.IsSystemAdmin());

            if (publicProfile == null)
            {
                return NotFound(new { error = new { message = "A felhasználó nem található.", code = "NEM_TALALHATO" } });
            }

            return Ok(publicProfile);
            
        }

        // 6. GET /api/users/search?q=kovacs -> Csapattagok keresése
        [HttpGet("search")]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status400BadRequest)]
        [ProducesResponseType(StatusCodes.Status401Unauthorized)]
        [ProducesResponseType(StatusCodes.Status500InternalServerError)]
        public async Task<IActionResult> SearchUsers([FromQuery] string q)
        {
            if (string.IsNullOrWhiteSpace(q) || q.Trim().Length < 2)
            {
                return BadRequest(new { error = new { message = "A keresési kifejezésnek legalább 2 karakterből kell állnia.", code = "ERVENYTELEN_KERES" } });
            }

            var users = await _userService.SearchUsersAsync(q, User.GetUserId(), User.IsSystemAdmin());
            return Ok(users);
            
        }

        // 7. GET /api/users/me/sessions -> Saját aktív munkamenetek ("Aktív eszközök")
        [HttpGet("me/sessions")]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status401Unauthorized)]
        public async Task<IActionResult> GetMySessions()
        {
            return Ok(await _userService.GetMySessionsAsync(User.GetUserId(), User.GetSessionId()));
        }

        // 8. DELETE /api/users/me/sessions/{id} -> Egy saját munkamenet (eszköz) kijelentkeztetése
        [HttpDelete("me/sessions/{sessionId:guid}")]
        [ProducesResponseType(StatusCodes.Status204NoContent)]
        [ProducesResponseType(StatusCodes.Status401Unauthorized)]
        [ProducesResponseType(StatusCodes.Status404NotFound)]
        public async Task<IActionResult> RevokeMySession(Guid sessionId)
        {
            await _userService.RevokeMySessionAsync(User.GetUserId(), sessionId);
            return NoContent();
        }

        // 9. DELETE /api/users/me/sessions -> Minden más eszköz kijelentkeztetése (a jelenlegi megmarad)
        [HttpDelete("me/sessions")]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status401Unauthorized)]
        public async Task<IActionResult> RevokeOtherSessions()
        {
            var revoked = await _userService.RevokeOtherSessionsAsync(User.GetUserId(), User.GetSessionId());
            return Ok(new { revoked });
        }

        // 10. POST /api/users/me/2fa-code -> E-mailes 2FA esetén megerősítő kód küldése (pl. fióktörléshez)
        [HttpPost("me/2fa-code")]
        [ProducesResponseType(StatusCodes.Status204NoContent)]
        [ProducesResponseType(StatusCodes.Status400BadRequest)]
        [ProducesResponseType(StatusCodes.Status401Unauthorized)]
        public async Task<IActionResult> SendSecondFactorCode()
        {
            try
            {
                await _authService.SendSecondFactorCodeAsync(User.GetUserId());
                return NoContent();
            }
            catch (InvalidOperationException ex) when (ex.Message.Contains("30 másodperc"))
            {
                return StatusCode(StatusCodes.Status429TooManyRequests, new { error = new { message = ex.Message, code = "TUL_SOK_KERES" } });
            }
        }

        // 11. POST /api/users/me/avatar -> Profilkép feltöltése (PNG/JPEG/WebP/GIF, max. 2 MB, a tárhelykvótán kívül)
        [HttpPost("me/avatar")]
        [RequestSizeLimit(AvatarStorage.MaxBytes + 64 * 1024)]
        [RequestFormLimits(MultipartBodyLengthLimit = AvatarStorage.MaxBytes + 64 * 1024)]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status400BadRequest)]
        [ProducesResponseType(StatusCodes.Status401Unauthorized)]
        public async Task<IActionResult> UploadAvatar(IFormFile file)
        {
            var url = await _avatars.SaveAsync(User.GetUserId(), file);
            return Ok(new { avatarUrl = url });
        }

        // 12. DELETE /api/users/me/avatar -> Feltöltött profilkép törlése
        [HttpDelete("me/avatar")]
        [ProducesResponseType(StatusCodes.Status204NoContent)]
        [ProducesResponseType(StatusCodes.Status401Unauthorized)]
        public async Task<IActionResult> DeleteAvatar()
        {
            await _avatars.RemoveAsync(User.GetUserId());
            return NoContent();
        }

        // 13. GET /api/users/{id}/avatar -> Feltöltött profilkép (névtelenül is elérhető, hogy <img> címként működjön)
        [HttpGet("{id:guid}/avatar")]
        [AllowAnonymous]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status404NotFound)]
        public IActionResult GetAvatar(Guid id)
        {
            var found = _avatars.Find(id) ?? throw new KeyNotFoundException("A profilkép nem található.");
            Response.Headers.CacheControl = "public, max-age=86400";
            return PhysicalFile(found.Path, found.ContentType);
        }
    }
}