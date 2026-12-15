using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Logging;
using Okligon_backend.Authorization;
using Okligon_backend.DTOs.Chat;
using Okligon_backend.Extensions;
using Okligon_backend.Services.Chat;
using Okligon_backend.Services.Workspaces;

namespace Okligon_backend.Controllers
{
    [Authorize]
    [ApiController]
    [Route("api/chat")]
    public class ChatController : ControllerBase
    {
        private readonly IChatService _chatService;
        private readonly ILogger<ChatController> _logger;

        private readonly IAuthorizationService _authorizationService;

        private readonly IWorkspaceService _workspaceService;

        public ChatController(IChatService chatService, ILogger<ChatController> logger,
            IAuthorizationService authorizationService, IWorkspaceService workspaceService)
        {
            _workspaceService = workspaceService;
            _authorizationService = authorizationService;
            _chatService = chatService;
            _logger = logger;
        }

        // 1. GET /api/chat/rooms?workspaceId=guid -> Adott workspace szobái ([Authorize])
        [HttpGet("rooms")]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status400BadRequest)]
        [ProducesResponseType(StatusCodes.Status401Unauthorized)]
        [ProducesResponseType(StatusCodes.Status500InternalServerError)]
        public async Task<IActionResult> GetUserRooms([FromQuery] Guid workspaceId)
        {
            if (workspaceId == Guid.Empty)
            {
                return BadRequest(new { error = new { message = "A 'workspaceId' megadása kötelező.", code = "ERVENYTELEN_KERES" } });
            }

            var userId = User.GetUserId();
            var rooms = await _chatService.GetUserRoomsByWorkspaceAsync(userId, workspaceId);
            return Ok(rooms);
            
        }

        // 2. POST /api/chat/rooms -> Új szoba (direct, group, project_channel)
        [HttpPost("rooms")]
        [Authorize(Policy = "chat.room.create")]
        [ProducesResponseType(StatusCodes.Status201Created)]
        [ProducesResponseType(StatusCodes.Status400BadRequest)]
        [ProducesResponseType(StatusCodes.Status401Unauthorized)]
        [ProducesResponseType(StatusCodes.Status403Forbidden)]
        [ProducesResponseType(StatusCodes.Status500InternalServerError)]
        public async Task<IActionResult> CreateRoom([FromBody] CreateChatRoomDto dto)
        {
            if (dto.WorkspaceId == Guid.Empty)
            {
                return BadRequest(new { error = new { message = "A 'WorkspaceId' megadása kötelező.", code = "ERVENYTELEN_KERES" } });
            }

            await _authorizationService.EnsurePermissionOnAsync(User, "chat.room.create", "Workspace", dto.WorkspaceId);

            var userId = User.GetUserId();
            var room = await _chatService.CreateRoomAsync(userId, dto);
            return StatusCode(StatusCodes.Status201Created, room);
            
        }

        // 3. POST /api/chat/rooms/direct -> 1:1 privát szoba lekérése vagy létrehozása ([Authorize])
        [HttpPost("rooms/direct")]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status400BadRequest)]
        [ProducesResponseType(StatusCodes.Status401Unauthorized)]
        [ProducesResponseType(StatusCodes.Status500InternalServerError)]
        public async Task<IActionResult> GetOrCreateDirectRoom([FromQuery] Guid workspaceId, [FromQuery] Guid targetUserId)
        {
            if (workspaceId == Guid.Empty || targetUserId == Guid.Empty)
            {
                return BadRequest(new { error = new { message = "A 'workspaceId' és a 'targetUserId' megadása kötelező.", code = "ERVENYTELEN_KERES" } });
            }

            var userId = User.GetUserId();
            if (userId == targetUserId)
            {
                return BadRequest(new { error = new { message = "Önmagaddal nem indíthatsz privát beszélgetést.", code = "ERVENYTELEN_KERES" } });
            }

            if (!User.IsSystemAdmin())
                await _workspaceService.EnsureWorkspaceAccessAsync(workspaceId, userId);

            var room = await _chatService.GetOrCreateDirectRoomAsync(userId, workspaceId, targetUserId);
            return Ok(room);
            
        }

        // 4. GET /api/chat/rooms/{roomId:guid}/messages -> Üzenethistória ([Authorize])
        [HttpGet("rooms/{roomId:guid}/messages")]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status400BadRequest)]
        [ProducesResponseType(StatusCodes.Status401Unauthorized)]
        [ProducesResponseType(StatusCodes.Status403Forbidden)]
        [ProducesResponseType(StatusCodes.Status500InternalServerError)]
        public async Task<IActionResult> GetRoomMessages(Guid roomId, [FromQuery] int page = 1, [FromQuery] int limit = 50)
        {
            if (page < 1 || limit < 1 || limit > 100)
            {
                return BadRequest(new { error = new { message = "Érvénytelen lapozási paraméterek (page >= 1, 1 <= limit <= 100).", code = "ERVENYTELEN_KERES" } });
            }

            var userId = User.GetUserId();

            if (!await _chatService.IsUserMemberOfRoomAsync(userId, roomId))
            {
                return StatusCode(StatusCodes.Status403Forbidden, new { error = new { message = "Nem vagy tagja ennek a csevegőszobának.", code = "NINCS_JOGOSULTSAG" } });
            }

            var messages = await _chatService.GetRoomMessagesAsync(userId, roomId, page, limit);
            return Ok(messages);
            
        }

        // 5. POST /api/chat/rooms/{roomId:guid}/messages -> Üzenet küldése a csevegőszobába ([Authorize])
        [HttpPost("rooms/{roomId:guid}/messages")]
        [ProducesResponseType(StatusCodes.Status201Created)]
        [ProducesResponseType(StatusCodes.Status400BadRequest)]
        [ProducesResponseType(StatusCodes.Status401Unauthorized)]
        [ProducesResponseType(StatusCodes.Status403Forbidden)]
        [ProducesResponseType(StatusCodes.Status500InternalServerError)]
        public async Task<IActionResult> SendMessage(Guid roomId, [FromBody] SendMessageDto dto)
        {
            if (string.IsNullOrWhiteSpace(dto.MessageText) && (dto.Attachments == null || dto.Attachments.Count == 0))
            {
                return BadRequest(new { error = new { message = "Az üzenet szövege és a mellékletek listája egyszerre nem lehet üres.", code = "ERVENYTELEN_KERES" } });
            }

            var userId = User.GetUserId();
            var message = await _chatService.SendMessageAsync(userId, roomId, dto);
            return StatusCode(StatusCodes.Status201Created, message);
            
        }

        // 7. GET /api/chat/unread -> Olvasatlan üzenetek száma és előnézete ([Authorize])
        [HttpGet("unread")]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status401Unauthorized)]
        [ProducesResponseType(StatusCodes.Status500InternalServerError)]
        public async Task<IActionResult> GetUnread()
        {
            var userId = User.GetUserId();
            return Ok(await _chatService.GetUnreadSummaryAsync(userId));
        }

        // 8. POST /api/chat/rooms/{roomId:guid}/read -> Szoba olvasottnak jelölése ([Authorize])
        [HttpPost("rooms/{roomId:guid}/read")]
        [ProducesResponseType(StatusCodes.Status204NoContent)]
        [ProducesResponseType(StatusCodes.Status401Unauthorized)]
        [ProducesResponseType(StatusCodes.Status403Forbidden)]
        [ProducesResponseType(StatusCodes.Status500InternalServerError)]
        public async Task<IActionResult> MarkRoomAsRead(Guid roomId)
        {
            var userId = User.GetUserId();
            await _chatService.MarkRoomAsReadAsync(userId, roomId);
            return NoContent();
        }

        // 9. POST /api/chat/rooms/{roomId:guid}/members -> Tagok felvétele csoportos / projektszobába
        //    (szobatag + chat.room.create a munkaterületen, vagy SystemAdmin; direct szobánál 400)
        [HttpPost("rooms/{roomId:guid}/members")]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status400BadRequest)]
        [ProducesResponseType(StatusCodes.Status401Unauthorized)]
        [ProducesResponseType(StatusCodes.Status403Forbidden)]
        [ProducesResponseType(StatusCodes.Status404NotFound)]
        public async Task<IActionResult> AddRoomMembers(Guid roomId, [FromBody] AddRoomMembersDto dto)
        {
            var isAdmin = await EnsureCanManageRoomAsync(roomId);
            var room = await _chatService.AddMembersAsync(User.GetUserId(), roomId, dto.UserIds, isAdmin);
            return Ok(room);
        }

        // 10. DELETE /api/chat/rooms/{roomId:guid}/members/{userId:guid} -> Tag eltávolítása (saját magad: kilépés)
        [HttpDelete("rooms/{roomId:guid}/members/{userId:guid}")]
        [ProducesResponseType(StatusCodes.Status204NoContent)]
        [ProducesResponseType(StatusCodes.Status400BadRequest)]
        [ProducesResponseType(StatusCodes.Status401Unauthorized)]
        [ProducesResponseType(StatusCodes.Status403Forbidden)]
        [ProducesResponseType(StatusCodes.Status404NotFound)]
        public async Task<IActionResult> RemoveRoomMember(Guid roomId, Guid userId)
        {
            var callerId = User.GetUserId();
            var isAdmin = callerId == userId ? false : await EnsureCanManageRoomAsync(roomId);
            await _chatService.RemoveMemberAsync(callerId, roomId, userId, isAdmin);
            return NoContent();
        }

        // 11. POST /api/chat/rooms/{roomId:guid}/leave -> Kilépés egy csoportos / projektszobából
        [HttpPost("rooms/{roomId:guid}/leave")]
        [ProducesResponseType(StatusCodes.Status204NoContent)]
        [ProducesResponseType(StatusCodes.Status400BadRequest)]
        [ProducesResponseType(StatusCodes.Status401Unauthorized)]
        [ProducesResponseType(StatusCodes.Status404NotFound)]
        public async Task<IActionResult> LeaveRoom(Guid roomId)
        {
            var userId = User.GetUserId();
            await _chatService.RemoveMemberAsync(userId, roomId, userId);
            return NoContent();
        }

        // 12. PUT /api/chat/rooms/{roomId:guid}/mute -> A saját üzenetértesítések némítása / visszakapcsolása
        [HttpPut("rooms/{roomId:guid}/mute")]
        [ProducesResponseType(StatusCodes.Status204NoContent)]
        [ProducesResponseType(StatusCodes.Status401Unauthorized)]
        [ProducesResponseType(StatusCodes.Status403Forbidden)]
        public async Task<IActionResult> SetMuted(Guid roomId, [FromBody] MuteRoomDto dto)
        {
            await _chatService.SetMutedAsync(User.GetUserId(), roomId, dto.Muted);
            return NoContent();
        }

        // A szoba munkaterületén chat.room.create jogosultság kell (SystemAdmin kivétel). Igazat ad vissza SystemAdmin esetén.
        private async Task<bool> EnsureCanManageRoomAsync(Guid roomId)
        {
            if (User.IsSystemAdmin()) return true;
            var workspaceId = await _chatService.GetRoomWorkspaceIdAsync(roomId);
            await _authorizationService.EnsurePermissionOnAsync(User, "chat.room.create", "Workspace", workspaceId);
            return false;
        }

        // 6. DELETE /api/chat/messages/{messageId:guid} -> Saját üzenet törlése ([Authorize])
        [HttpDelete("messages/{messageId:guid}")]
        [ProducesResponseType(StatusCodes.Status204NoContent)]
        [ProducesResponseType(StatusCodes.Status401Unauthorized)]
        [ProducesResponseType(StatusCodes.Status403Forbidden)]
        [ProducesResponseType(StatusCodes.Status404NotFound)]
        [ProducesResponseType(StatusCodes.Status500InternalServerError)]
        public async Task<IActionResult> DeleteMessage(Guid messageId)
        {
            var userId = User.GetUserId();
            await _chatService.DeleteMessageAsync(userId, messageId);
            return NoContent();
            
        }
    }
}