using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.SignalR;
using Microsoft.Extensions.Logging;
using Okligon_backend.DTOs.Chat;
using Okligon_backend.Extensions;
using Okligon_backend.Services.Chat;

namespace Okligon_backend.Hubs
{
    [Authorize]
    public class ChatHub : Hub
    {
        private readonly IChatService _chatService;
        private readonly ILogger<ChatHub> _logger;
        private readonly IHubConnectionTracker _tracker;

        private readonly IRoomPresence _presence;

        public ChatHub(IChatService chatService, ILogger<ChatHub> logger, IHubConnectionTracker tracker, IRoomPresence presence)
        {
            _presence = presence;
            _chatService = chatService;
            _logger = logger;
            _tracker = tracker;
        }

        public override Task OnConnectedAsync()
        {
            // A csatlakozáskori hitelesítés után a HubSessionWatcher időszakosan újraellenőrzi a munkamenetet.
            var sessionId = Context.User?.GetSessionId();
            if (Context.User != null && sessionId != null)
                _tracker.Add(Context.ConnectionId, Context.User.GetUserId(), sessionId.Value, Context.Abort);

            return base.OnConnectedAsync();
        }

        public async Task JoinRoom(string roomId)
        {
            var userId = Context.User.GetUserId();

            if (!Guid.TryParse(roomId, out var roomGuid))
            {
                _logger.LogWarning("SignalR JoinRoom elutasítva: érvénytelen RoomId formátum. UserId: {UserId}, RoomId: {RoomId}, ConnectionId: {ConnectionId}",
                    userId, roomId, Context.ConnectionId);
                return;
            }

            var isMember = await _chatService.IsUserMemberOfRoomAsync(userId, roomGuid);

            if (isMember)
            {
                await Groups.AddToGroupAsync(Context.ConnectionId, roomId);
                _presence.Enter(Context.ConnectionId, userId, roomGuid);
                _logger.LogDebug("Felhasználó csatlakozott a SignalR szobához. UserId: {UserId}, RoomId: {RoomId}, ConnectionId: {ConnectionId}",
                    userId, roomGuid, Context.ConnectionId);
            }
            else
            {
                _logger.LogWarning("Jogosulatlan SignalR JoinRoom kísérlet! UserId: {UserId}, RoomId: {RoomId}, ConnectionId: {ConnectionId}",
                    userId, roomGuid, Context.ConnectionId);
            }
        }

        public async Task LeaveRoom(string roomId)
        {
            await Groups.RemoveFromGroupAsync(Context.ConnectionId, roomId);
            if (Guid.TryParse(roomId, out var roomGuid)) _presence.Leave(Context.ConnectionId, roomGuid);
            _logger.LogDebug("Felhasználó elhagyta a SignalR szobát. UserId: {UserId}, RoomId: {RoomId}, ConnectionId: {ConnectionId}",
                Context.User.GetUserId(), roomId, Context.ConnectionId);
        }

        public async Task SendMessage(SendMessageDto dto)
        {
            var userId = Context.User.GetUserId();
            var savedMessage = await _chatService.SaveMessageAsync(userId, dto);

            // A "ReceiveMessage" eseményt a ChatService küldi, a REST végpontnál is.
            if (savedMessage == null)
            {
                _logger.LogWarning("SignalR SendMessage sikertelen (nem szobatag). UserId: {UserId}, RoomId: {RoomId}, ConnectionId: {ConnectionId}",
                    userId, dto.RoomId, Context.ConnectionId);
            }
        }

        public override Task OnDisconnectedAsync(Exception? exception)
        {
            _tracker.Remove(Context.ConnectionId);
            _presence.Disconnect(Context.ConnectionId);
            var userId = Context.User?.GetUserId();

            if (exception != null)
            {
                _logger.LogWarning(exception, "SignalR kapcsolat váratlanul megszakadt. UserId: {UserId}, ConnectionId: {ConnectionId}",
                    userId, Context.ConnectionId);
            }
            else
            {
                _logger.LogDebug("SignalR kapcsolat normál módon lezárult. UserId: {UserId}, ConnectionId: {ConnectionId}",
                    userId, Context.ConnectionId);
            }

            return base.OnDisconnectedAsync(exception);
        }
    }
}