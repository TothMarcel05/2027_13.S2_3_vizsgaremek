using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using Okligon_backend.Data;
using Okligon_backend.DTOs.Chat;
using Okligon_backend.Hubs;
using Okligon_backend.Models;
using Okligon_backend.Services.Notification;

namespace Okligon_backend.Services.Chat
{
    public class ChatService : IChatService
    {
        private const sbyte SystemAdminRole = 2; // app_user.global_role
        private const sbyte DirectRoomType = 1;
        private const int UnreadPreviewLimit = 20;
        private const int PreviewLength = 140;

        private readonly AppDbContext _context;
        private readonly ILogger<ChatService> _logger;

        private readonly IHubContext<ChatHub> _hub;

        private readonly INotificationPublisher _notifications;
        private readonly IRoomPresence _presence;

        public ChatService(AppDbContext context, ILogger<ChatService> logger, IHubContext<ChatHub> hub,
            INotificationPublisher notifications, IRoomPresence presence)
        {
            _notifications = notifications;
            _presence = presence;
            _hub = hub;
            _context = context;
            _logger = logger;
        }

        // 1. DIVERZ SZOBÁK LÉTREHOZÁSA (direct, group, project_channel)
        public async Task<ChatRoomDto> CreateRoomAsync(Guid userId, CreateChatRoomDto dto)
        {
            if (!await _context.Workspaces.AnyAsync(w => w.Id == dto.WorkspaceId))
                throw new KeyNotFoundException("A megadott munkaterület nem található.");

            if (dto.ProjectId.HasValue
                && !await _context.Projects.AnyAsync(p => p.Id == dto.ProjectId && p.WorkspaceId == dto.WorkspaceId))
                throw new ArgumentException("A megadott projekt nem ehhez a munkaterülethez tartozik.");

            if (dto.Type is < 1 or > 3)
                throw new ArgumentException("Érvénytelen szobatípus (1 = direct, 2 = group, 3 = project_channel).");

            if (dto.Name?.Length > 255)
                throw new ArgumentException("A szoba neve legfeljebb 255 karakter lehet.");

            var otherMemberIds = (dto.MemberUserIds ?? new List<Guid>())
                .Where(id => id != userId)
                .Distinct()
                .ToList();

            // Ha direct (1) csevegés, megnézzük létezik-e már a két fél között ebben a workspace-ben
            if (dto.Type == 1)
            {
                if (otherMemberIds.Count != 1)
                    throw new ArgumentException("Privát beszélgetéshez pontosan egy másik résztvevő szükséges.");

                return await GetOrCreateDirectRoomAsync(userId, dto.WorkspaceId, otherMemberIds[0]);
            }

            await EnsureUsersBelongToWorkspaceAsync(dto.WorkspaceId, otherMemberIds);

            var room = new ChatRoom
            {
                Id = Guid.NewGuid(),
                WorkspaceId = dto.WorkspaceId,
                ProjectId = dto.ProjectId,
                Name = dto.Name ?? (dto.Type == 3 ? "Projekt Csatorna" : "Csoportos Csevegés"),
                Type = dto.Type,
                IsPrivate = dto.IsPrivate,
                CreatedBy = userId,
                CreatedAt = DateTime.UtcNow
            };

            _context.ChatRooms.Add(room);

            // Létrehozó hozzáadása
            _context.ChatRoomMembers.Add(new ChatRoomMember
            {
                RoomId = room.Id,
                UserId = userId,
                JoinedAt = DateTime.UtcNow
            });

            int memberCount = 1;

            // Tagok hozzáadása
            foreach (var memberId in otherMemberIds)
            {
                _context.ChatRoomMembers.Add(new ChatRoomMember
                {
                    RoomId = room.Id,
                    UserId = memberId,
                    JoinedAt = DateTime.UtcNow
                });
                memberCount++;
            }

            await _context.SaveChangesAsync();

            _logger.LogInformation(
                "Új chat szoba létrehozva. RoomId: {RoomId}, WorkspaceId: {WorkspaceId}, ProjectId: {ProjectId}, Type: {RoomType}, CreatedBy: {UserId}, TagokSzáma: {MemberCount}",
                room.Id, room.WorkspaceId, room.ProjectId, room.Type, userId, memberCount);

            await NotifyRoomAsync(room.Id, "RoomCreated", new { roomId = room.Id, workspaceId = room.WorkspaceId });

            return await ToRoomDtoAsync(room);
        }

        // 2. DIRECT (1:1) SZOBA KERESÉSE VAGY LÉTREHOZÁSA
        public async Task<ChatRoomDto> GetOrCreateDirectRoomAsync(Guid userId, Guid workspaceId, Guid targetUserId)
        {
            // Rendszeradminnal folytatott privát beszélgetés nem kötődik munkaterülethez.
            var initiatorIsAdmin = await IsSystemAdminAsync(userId);
            var isGlobal = initiatorIsAdmin || await IsSystemAdminAsync(targetUserId);

            var existingRoomId = await _context.ChatRoomMembers
                .Where(m => (isGlobal || m.Room.WorkspaceId == workspaceId) && m.Room.Type == DirectRoomType
                    && (m.UserId == userId || m.UserId == targetUserId))
                .GroupBy(m => m.RoomId)
                .Where(g => g.Count() == 2)
                .Select(g => g.Key)
                .FirstOrDefaultAsync();

            if (existingRoomId != Guid.Empty)
            {
                var existingRoom = await _context.ChatRooms.FirstAsync(r => r.Id == existingRoomId);
                return await ToRoomDtoAsync(existingRoom);
            }

            if (!await _context.Workspaces.AnyAsync(w => w.Id == workspaceId))
                throw new KeyNotFoundException("A megadott munkaterület nem található.");

            if (!initiatorIsAdmin)
                await EnsureUsersBelongToWorkspaceAsync(workspaceId, new List<Guid> { targetUserId });
            else if (!await _context.AppUsers.AnyAsync(u => u.Id == targetUserId && u.DeletedAt == null))
                throw new KeyNotFoundException("A megadott felhasználó nem található.");

            var targetUser = await _context.AppUsers.FindAsync(targetUserId);
            var newRoom = new ChatRoom
            {
                Id = Guid.NewGuid(),
                WorkspaceId = workspaceId,
                Name = targetUser != null ? targetUser.Name : "Privát beszélgetés",
                Type = 1, // direct
                IsPrivate = true,
                CreatedBy = userId,
                CreatedAt = DateTime.UtcNow
            };

            _context.ChatRooms.Add(newRoom);

            _context.ChatRoomMembers.AddRange(
                new ChatRoomMember { RoomId = newRoom.Id, UserId = userId, JoinedAt = DateTime.UtcNow },
                new ChatRoomMember { RoomId = newRoom.Id, UserId = targetUserId, JoinedAt = DateTime.UtcNow }
            );

            await _context.SaveChangesAsync();

            _logger.LogInformation(
                "Új 1:1 (direct) chat szoba létrehozva. RoomId: {RoomId}, WorkspaceId: {WorkspaceId}, InitiatorUserId: {UserId}, TargetUserId: {TargetUserId}",
                newRoom.Id, workspaceId, userId, targetUserId);

            await NotifyRoomAsync(newRoom.Id, "RoomCreated", new { roomId = newRoom.Id, workspaceId });

            return await ToRoomDtoAsync(newRoom);
        }

        // 3. SZOBÁK LISTÁZÁSA WORKSPACE ALAPJÁN
        public async Task<IEnumerable<ChatRoomDto>> GetUserRoomsByWorkspaceAsync(Guid userId, Guid workspaceId)
        {
            var isAdmin = await IsSystemAdminAsync(userId);

            // Saját szobák a munkaterületen, a rendszeradminos privát beszélgetések bármelyik munkaterületről,
            // rendszeradminnak pedig a munkaterület összes nem privát (nem direct) szobája is.
            return await _context.ChatRooms
                .AsNoTracking()
                .Where(r =>
                    (r.ChatRoomMembers.Any(m => m.UserId == userId)
                        && (r.WorkspaceId == workspaceId
                            || (r.Type == DirectRoomType && r.ChatRoomMembers.Any(m => m.User.GlobalRole == SystemAdminRole))))
                    || (isAdmin && r.WorkspaceId == workspaceId && r.Type != DirectRoomType))
                .Select(r => new ChatRoomDto(
                    r.Id,
                    r.WorkspaceId,
                    r.ProjectId,
                    r.Name,
                    r.Type,
                    r.IsPrivate,
                    r.CreatedBy,
                    r.CreatedAt,
                    r.ChatMessages
                        .Where(msg => msg.DeletedAt == null)
                        .OrderByDescending(msg => msg.CreatedAt)
                        .Select(msg => new ChatMessageDto(
                            msg.Id,
                            msg.RoomId,
                            msg.SenderId,
                            msg.Sender != null ? msg.Sender.Name : null,
                            msg.Sender != null ? msg.Sender.AvatarUrl : null,
                            msg.MessageText,
                            msg.ParentId,
                            msg.CreatedAt,
                            msg.ChatMessageAttachments.Select(a => new ChatMessageAttachmentDto(
                                a.Id, a.FileUrl, a.FileName, a.StorageNodeId
                            )).ToList(),
                            msg.Sender != null && msg.Sender.GlobalRole == SystemAdminRole
                        ))
                        .FirstOrDefault(),
                    r.ChatRoomMembers
                        .Select(x => new ChatRoomMemberDto(x.UserId, x.User.Name, x.User.AvatarUrl, x.User.Bio))
                        .ToList(),
                    r.Project != null ? r.Project.Code : null,
                    r.Project != null ? r.Project.Color : null,
                    r.ChatRoomMembers.Any(m => m.UserId == userId && m.IsMuted)
                ))
                .ToListAsync();
        }

        // 4. ÜZENET KÜLDÉSE (A Controller SendMessage akciójához)
        public async Task<ChatMessageDto> SendMessageAsync(Guid userId, Guid roomId, SendMessageDto dto)
        {
            // Biztosítjuk, hogy a DTO-ban a szoba azonosítója megegyezzen az URL paraméterrel
            var requestDto = dto with { RoomId = roomId };

            var messageDto = await SaveMessageAsync(userId, requestDto);

            if (messageDto == null)
            {
                throw new UnauthorizedAccessException("Nem vagy tagja ennek a csevegőszobának!");
            }

            return messageDto;
        }

        // 5. ÜZENET MENTÉSE ÉS MELLÉKLETEK CSATOLÁSA (Háttérlogika)
        public async Task<ChatMessageDto?> SaveMessageAsync(Guid userId, SendMessageDto dto)
        {
            var isMember = await IsUserMemberOfRoomAsync(userId, dto.RoomId);
            if (!isMember)
            {
                _logger.LogWarning("Üzenetmentés elutasítva: a felhasználó nem tagja a szobának. UserId: {UserId}, RoomId: {RoomId}", userId, dto.RoomId);
                return null;
            }

            var text = dto.MessageText?.Trim() ?? string.Empty;
            if (text.Length == 0 && (dto.Attachments == null || dto.Attachments.Count == 0))
                throw new ArgumentException("Az üzenet szövege és a mellékletek listája egyszerre nem lehet üres.");

            if (dto.ParentId.HasValue && !await _context.ChatMessages.AnyAsync(
                    m => m.Id == dto.ParentId && m.RoomId == dto.RoomId && m.DeletedAt == null))
                throw new ArgumentException("A megválaszolt üzenet nem található ebben a csevegőszobában.");

            var attachments = await ResolveAttachmentsAsync(dto.RoomId, dto.Attachments);

            var user = await _context.AppUsers.FindAsync(userId);

            var message = new ChatMessage
            {
                Id = Guid.NewGuid(),
                RoomId = dto.RoomId,
                SenderId = userId,
                ParentId = dto.ParentId,
                MessageText = text,
                CreatedAt = DateTime.UtcNow
            };

            _context.ChatMessages.Add(message);

            var attachmentDtos = new List<ChatMessageAttachmentDto>();

            // Mellékletek mentése (ha vannak)
            if (attachments.Count > 0)
            {
                foreach (var att in attachments)
                {
                    var attachment = new ChatMessageAttachment
                    {
                        Id = Guid.NewGuid(),
                        MessageId = message.Id,
                        FileUrl = att.FileUrl,
                        FileName = att.FileName,
                        StorageNodeId = att.StorageNodeId
                    };
                    _context.ChatMessageAttachments.Add(attachment);
                    attachmentDtos.Add(new ChatMessageAttachmentDto(attachment.Id, attachment.FileUrl, attachment.FileName, attachment.StorageNodeId));
                }
            }

            await _context.SaveChangesAsync();

            _logger.LogDebug(
                "Chat üzenet elmentve. MessageId: {MessageId}, RoomId: {RoomId}, SenderId: {UserId}, MellékletekSzáma: {AttachmentCount}",
                message.Id, dto.RoomId, userId, attachmentDtos.Count);

            var result = new ChatMessageDto(
                message.Id,
                message.RoomId,
                message.SenderId,
                user?.Name,
                user?.AvatarUrl,
                message.MessageText,
                message.ParentId,
                message.CreatedAt,
                attachmentDtos,
                user?.GlobalRole == SystemAdminRole
            );

            await NotifyRoomAsync(message.RoomId, "ReceiveMessage", result);
            await NotifyNewMessageAsync(message, user?.Name, attachmentDtos.FirstOrDefault()?.FileName);

            return result;
        }

        // Értesítés a többi szobatagnak; kimarad, aki éppen nézi a szobát vagy elnémította.
        // Szobánként egy olvasatlan értesítés van, ami a legfrissebb üzenetre frissül.
        private async Task NotifyNewMessageAsync(ChatMessage message, string? senderName, string? attachmentName)
        {
            try
            {
                var viewing = _presence.ViewersOf(message.RoomId);
                var recipients = (await _context.ChatRoomMembers
                        .Where(m => m.RoomId == message.RoomId && m.UserId != message.SenderId && !m.IsMuted
                            && m.User.DeletedAt == null && m.User.IsActive == true)
                        .Select(m => m.UserId)
                        .ToListAsync())
                    .Where(id => !viewing.Contains(id))
                    .ToList();
                if (recipients.Count == 0) return;

                var room = await _context.ChatRooms.AsNoTracking()
                    .Where(r => r.Id == message.RoomId).Select(r => new { r.Name, r.Type }).FirstAsync();
                var where = room.Type == DirectRoomType ? senderName : $"{senderName} ({room.Name})";
                await _notifications.NotifyCoalescedAsync(recipients, NotificationTypes.ChatMessage, message.RoomId,
                    $"Új üzenet – {where}: {ToPreview(message.MessageText, attachmentName)}");
            }
            catch (Exception ex)
            {
                // Az üzenet már elmentve; az értesítés hibája nem hiúsíthatja meg a küldést.
                _logger.LogWarning(ex, "Üzenetértesítés sikertelen. RoomId: {RoomId}", message.RoomId);
            }
        }

        public async Task SetMutedAsync(Guid userId, Guid roomId, bool muted)
        {
            var membership = await _context.ChatRoomMembers
                .FirstOrDefaultAsync(m => m.RoomId == roomId && m.UserId == userId)
                ?? throw new UnauthorizedAccessException("Nem vagy tagja ennek a csevegőszobának!");
            membership.IsMuted = muted;
            await _context.SaveChangesAsync();
        }

        // 6. ÜZENETHISTÓRIA LEKÉRDEZÉSE
        public async Task<IEnumerable<ChatMessageDto>> GetRoomMessagesAsync(Guid userId, Guid roomId, int page = 1, int limit = 50)
        {
            var isMember = await IsUserMemberOfRoomAsync(userId, roomId);
            if (!isMember)
            {
                _logger.LogWarning("Üzenethistória lekérdezése elutasítva: nem szobatag. UserId: {UserId}, RoomId: {RoomId}", userId, roomId);
                return Enumerable.Empty<ChatMessageDto>();
            }

            var pageItems = await _context.ChatMessages
                .AsNoTracking()
                .Where(m => m.RoomId == roomId && m.DeletedAt == null)
                .OrderByDescending(m => m.CreatedAt)
                .ThenByDescending(m => m.Id) // azonos másodpercben is stabil lapozás
                .Skip((page - 1) * limit)
                .Take(limit)
                .Select(m => new ChatMessageDto(
                    m.Id,
                    m.RoomId,
                    m.SenderId,
                    m.Sender != null ? m.Sender.Name : null,
                    m.Sender != null ? m.Sender.AvatarUrl : null,
                    m.MessageText,
                    m.ParentId,
                    m.CreatedAt,
                    m.ChatMessageAttachments.Select(a => new ChatMessageAttachmentDto(
                        a.Id, a.FileUrl, a.FileName, a.StorageNodeId
                    )).ToList(),
                    m.Sender != null && m.Sender.GlobalRole == SystemAdminRole
                ))
                .ToListAsync();

            // Sorted in memory: EF cannot translate OrderBy on a constructor-projected DTO.
            return pageItems.OrderBy(m => m.CreatedAt).ToList();
        }

        // 7. SAJÁT ÜZENET TÖRLÉSE (DELETE /chat/messages/{id})
        public async Task DeleteMessageAsync(Guid userId, Guid messageId)
        {
            var message = await _context.ChatMessages
                .FirstOrDefaultAsync(m => m.Id == messageId && m.DeletedAt == null);

            if (message == null)
            {
                _logger.LogWarning("Üzenet törlése sikertelen: az üzenet nem található. MessageId: {MessageId}, UserId: {UserId}", messageId, userId);
                throw new KeyNotFoundException("Az üzenet nem található!");
            }

            if (message.SenderId != userId)
            {
                _logger.LogWarning("Jogosulatlan üzenettörlési kísérlet! MessageId: {MessageId}, SenderId: {SenderId}, InitiatorUserId: {UserId}",
                    messageId, message.SenderId, userId);
                throw new UnauthorizedAccessException("Csak a saját üzenetedet törölheted!");
            }

            if (!await IsUserMemberOfRoomAsync(userId, message.RoomId))
                throw new UnauthorizedAccessException("Nem vagy tagja ennek a csevegőszobának!");

            // Soft delete: a fizikai törlés a parent_id kaszkád miatt mások válaszait is eltüntetné.
            var roomId = message.RoomId;
            message.DeletedAt = DateTime.UtcNow;
            await _context.SaveChangesAsync();

            await NotifyRoomAsync(roomId, "MessageDeleted", new { roomId, messageId });

            _logger.LogInformation("Chat üzenet törölve. MessageId: {MessageId}, RoomId: {RoomId}, UserId: {UserId}", messageId, roomId, userId);
        }

        // 9. OLVASATLAN ÜZENETEK (GET /chat/unread)
        // Csak a saját tagságú szobák számítanak; a nem tagként betekintő rendszeradminnak nincs olvasottsági állapota.
        public async Task<ChatUnreadSummaryDto> GetUnreadSummaryAsync(Guid userId)
        {
            var isAdmin = await IsSystemAdminAsync(userId);

            var memberships = _context.ChatRoomMembers
                .AsNoTracking()
                .Where(m => m.UserId == userId
                    && m.Room.Workspace.DeletedAt == null
                    && (isAdmin
                        || m.Room.Workspace.OwnerId == userId
                        || m.Room.Workspace.WorkspaceMembers.Any(w => w.UserId == userId)
                        || (m.Room.Type == DirectRoomType && m.Room.ChatRoomMembers.Any(x => x.User.GlobalRole == SystemAdminRole))));

            // A saját üzenet sosem olvasatlan. Megnyitás előtt a csatlakozás óta érkezett üzenetek számítanak.
            var unread =
                from m in memberships
                join msg in _context.ChatMessages.AsNoTracking() on m.RoomId equals msg.RoomId
                where msg.DeletedAt == null && msg.SenderId != userId
                    && (m.LastReadAt == null ? msg.CreatedAt >= m.JoinedAt : msg.CreatedAt > m.LastReadAt)
                select msg;

            var rooms = await unread
                .GroupBy(msg => msg.RoomId)
                .Select(g => new { RoomId = g.Key, Count = g.Count() })
                .ToListAsync();

            var latest = await unread
                .OrderByDescending(msg => msg.CreatedAt)
                .ThenByDescending(msg => msg.Id)
                .Take(UnreadPreviewLimit)
                .Select(msg => new
                {
                    msg.Id,
                    msg.RoomId,
                    msg.Room.WorkspaceId,
                    RoomType = msg.Room.Type,
                    RoomName = msg.Room.Name,
                    SenderName = msg.Sender != null ? msg.Sender.Name : null,
                    SenderAvatarUrl = msg.Sender != null ? msg.Sender.AvatarUrl : null,
                    msg.MessageText,
                    AttachmentName = msg.ChatMessageAttachments.Select(a => a.FileName).FirstOrDefault(),
                    msg.CreatedAt
                })
                .ToListAsync();

            var messages = latest
                .Select(x => new ChatUnreadMessageDto(
                    x.Id,
                    x.RoomId,
                    x.WorkspaceId,
                    x.RoomType,
                    x.RoomType == DirectRoomType ? null : x.RoomName,
                    x.SenderName,
                    x.SenderAvatarUrl,
                    ToPreview(x.MessageText, x.AttachmentName),
                    x.CreatedAt))
                .ToList();

            return new ChatUnreadSummaryDto(
                rooms.Sum(r => r.Count),
                rooms.Select(r => new ChatRoomUnreadDto(r.RoomId, r.Count)).ToList(),
                messages);
        }

        // 10. SZOBA OLVASOTTNAK JELÖLÉSE (POST /chat/rooms/{roomId}/read)
        public async Task MarkRoomAsReadAsync(Guid userId, Guid roomId)
        {
            if (!await IsUserMemberOfRoomAsync(userId, roomId))
                throw new UnauthorizedAccessException("Nem vagy tagja ennek a csevegőszobának!");

            var membership = await _context.ChatRoomMembers
                .FirstOrDefaultAsync(m => m.RoomId == roomId && m.UserId == userId);

            // Nem tag rendszeradmin: nincs mit jelölni.
            if (membership == null)
                return;

            // A szoba megnyitásával az üzenetértesítés is olvasott.
            await _context.UserNotifications
                .Where(n => n.UserId == userId && !n.IsRead && n.Type == NotificationTypes.ChatMessage && n.ReferenceId == roomId)
                .ExecuteUpdateAsync(s => s.SetProperty(n => n.IsRead, true));

            // A tárolt üzenetidőt vesszük át, így az összehasonlítást nem torzítja az óra vagy a kerekítés.
            var newest = await _context.ChatMessages
                .Where(m => m.RoomId == roomId && m.DeletedAt == null)
                .MaxAsync(m => m.CreatedAt);

            if (newest == null || membership.LastReadAt >= newest)
                return;

            membership.LastReadAt = newest;
            await _context.SaveChangesAsync();

            try
            {
                // A felhasználó többi lapja / eszköze is frissíti a számlálóit.
                await _hub.Clients.User(userId.ToString()).SendAsync("RoomRead", new { roomId });
            }
            catch (Exception ex)
            {
                _logger.LogWarning(ex, "SignalR értesítés sikertelen. RoomId: {RoomId}, Esemény: {EventName}", roomId, "RoomRead");
            }
        }

        private static string ToPreview(string text, string? attachmentName)
        {
            var value = string.IsNullOrWhiteSpace(text) ? attachmentName ?? string.Empty : text;
            if (value.Length <= PreviewLength)
                return value;

            // Emoji (surrogate pár) közepén nem vágunk.
            var cut = char.IsHighSurrogate(value[PreviewLength - 1]) ? PreviewLength - 1 : PreviewLength;
            return value[..cut] + "…";
        }

        // 8. HOZZÁFÉRÉS ELLENŐRZÉSE: tag, vagy rendszeradmin egy nem privát (nem direct) szobánál.
        // Mások privát beszélgetéseihez a rendszeradmin sem fér hozzá.
        // ---------- Szobatagság ----------

        public async Task<Guid> GetRoomWorkspaceIdAsync(Guid roomId) =>
            await _context.ChatRooms.AsNoTracking().Where(r => r.Id == roomId).Select(r => (Guid?)r.WorkspaceId).FirstOrDefaultAsync()
            ?? throw new KeyNotFoundException("A csevegőszoba nem található.");

        private async Task<ChatRoom> ManageableRoomAsync(Guid callerId, Guid roomId, bool isSystemAdmin)
        {
            var room = await _context.ChatRooms.FirstOrDefaultAsync(r => r.Id == roomId)
                ?? throw new KeyNotFoundException("A csevegőszoba nem található.");
            if (room.Type == DirectRoomType)
                throw new ArgumentException("Privát (1:1) beszélgetés tagjai nem módosíthatók.");
            if (!isSystemAdmin && !await IsUserMemberOfRoomAsync(callerId, roomId))
                throw new UnauthorizedAccessException("Csak a szoba tagjai kezelhetik a szoba tagságát.");
            return room;
        }

        public async Task<ChatRoomDto> AddMembersAsync(Guid callerId, Guid roomId, List<Guid> userIds, bool isSystemAdmin = false)
        {
            var room = await ManageableRoomAsync(callerId, roomId, isSystemAdmin);
            var existing = await _context.ChatRoomMembers.Where(m => m.RoomId == roomId).Select(m => m.UserId).ToListAsync();
            var added = (userIds ?? new List<Guid>()).Where(id => id != Guid.Empty && !existing.Contains(id)).Distinct().ToList();
            if (added.Count == 0)
                throw new ArgumentException("Adj meg legalább egy új tagot.");

            await EnsureUsersBelongToWorkspaceAsync(room.WorkspaceId, added);
            foreach (var userId in added)
                _context.ChatRoomMembers.Add(new ChatRoomMember { RoomId = roomId, UserId = userId, JoinedAt = DateTime.UtcNow, LastReadAt = DateTime.UtcNow });
            await _context.SaveChangesAsync();

            _logger.LogInformation("Csevegőszoba tagjai bővítve. RoomId: {RoomId}, Új tagok: {Added}, Hívó: {CallerId}",
                roomId, string.Join(",", added), callerId);

            await NotifyRoomAsync(roomId, "RoomMembersChanged", new { roomId, workspaceId = room.WorkspaceId });
            return await ToRoomDtoAsync(room);
        }

        public async Task RemoveMemberAsync(Guid callerId, Guid roomId, Guid userId, bool isSystemAdmin = false)
        {
            var leaving = callerId == userId;
            var room = leaving
                ? await _context.ChatRooms.FirstOrDefaultAsync(r => r.Id == roomId) ?? throw new KeyNotFoundException("A csevegőszoba nem található.")
                : await ManageableRoomAsync(callerId, roomId, isSystemAdmin);
            if (room.Type == DirectRoomType)
                throw new ArgumentException("Privát (1:1) beszélgetésből nem lehet kilépni.");

            var membership = await _context.ChatRoomMembers.FirstOrDefaultAsync(m => m.RoomId == roomId && m.UserId == userId)
                ?? throw new KeyNotFoundException(leaving ? "Nem vagy tagja ennek a szobának." : "A felhasználó nem tagja a szobának.");

            _context.ChatRoomMembers.Remove(membership);
            await _context.SaveChangesAsync();

            _logger.LogInformation("Csevegőszoba tag eltávolítva. RoomId: {RoomId}, UserId: {UserId}, Kilépés: {Leaving}, Hívó: {CallerId}",
                roomId, userId, leaving, callerId);

            // A kézbesítés minden küldéskor az adatbázisból olvassa a címzetteket, így az eltávolított tag azonnal
            // nem kap több üzenetet; ezek az események csak a felületeket frissítik.
            await NotifyRoomAsync(roomId, "RoomMembersChanged", new { roomId, workspaceId = room.WorkspaceId });
            try
            {
                await _hub.Clients.User(userId.ToString()).SendAsync("RemovedFromRoom", new { roomId, workspaceId = room.WorkspaceId });
            }
            catch (Exception ex)
            {
                _logger.LogWarning(ex, "SignalR értesítés sikertelen. RoomId: {RoomId}, Esemény: RemovedFromRoom", roomId);
            }
        }

        public async Task<bool> IsUserMemberOfRoomAsync(Guid userId, Guid roomId)
        {
            if (await _context.ChatRoomMembers.AnyAsync(m => m.UserId == userId && m.RoomId == roomId))
                return true;

            return await IsSystemAdminAsync(userId)
                && await _context.ChatRooms.AnyAsync(r => r.Id == roomId && r.Type != DirectRoomType);
        }

        private Task<bool> IsSystemAdminAsync(Guid userId) =>
            _context.AppUsers.AnyAsync(u => u.Id == userId && u.DeletedAt == null && u.GlobalRole == SystemAdminRole);

        private async Task<ChatRoomDto> ToRoomDtoAsync(ChatRoom room)
        {
            var members = await _context.ChatRoomMembers
                .AsNoTracking()
                .Where(m => m.RoomId == room.Id)
                .Select(m => new ChatRoomMemberDto(m.UserId, m.User.Name, m.User.AvatarUrl, m.User.Bio))
                .ToListAsync();

            var project = room.ProjectId == null
                ? null
                : await _context.Projects
                    .AsNoTracking()
                    .Where(p => p.Id == room.ProjectId)
                    .Select(p => new { p.Code, p.Color })
                    .FirstOrDefaultAsync();

            return new ChatRoomDto(
                room.Id,
                room.WorkspaceId,
                room.ProjectId,
                room.Name,
                room.Type,
                room.IsPrivate,
                room.CreatedBy,
                room.CreatedAt,
                null,
                members,
                project?.Code,
                project?.Color
            );
        }

        private async Task EnsureUsersBelongToWorkspaceAsync(Guid workspaceId, List<Guid> userIds)
        {
            if (userIds.Count == 0)
                return;

            var found = await _context.AppUsers
                .CountAsync(u => userIds.Contains(u.Id) && u.DeletedAt == null
                    && (_context.WorkspaceMembers.Any(m => m.WorkspaceId == workspaceId && m.UserId == u.Id)
                        || _context.Workspaces.Any(w => w.Id == workspaceId && w.OwnerId == u.Id)));

            if (found != userIds.Count)
                throw new ArgumentException("Csak a munkaterület tagjai vehetők fel a csevegésbe.");
        }

        // Tárhelyes mellékletnél a név és az URL a szerveren áll elő, a kliens értékeiben nem bízunk.
        private async Task<List<ChatMessageAttachmentDto>> ResolveAttachmentsAsync(Guid roomId, List<ChatMessageAttachmentDto>? requested)
        {
            var resolved = new List<ChatMessageAttachmentDto>();
            if (requested == null || requested.Count == 0)
                return resolved;

            var workspaceId = await _context.ChatRooms
                .Where(r => r.Id == roomId)
                .Select(r => r.WorkspaceId)
                .FirstAsync();

            foreach (var att in requested)
            {
                if (att.StorageNodeId is Guid nodeId)
                {
                    var name = await _context.StorageNodes
                        .Where(n => n.Id == nodeId && n.WorkspaceId == workspaceId && n.DeletedAt == null && n.Type == 2)
                        .Select(n => n.Name)
                        .FirstOrDefaultAsync();

                    if (name == null)
                        throw new ArgumentException("A csatolt fájl nem található ezen a munkaterületen.");

                    resolved.Add(att with { FileName = name, FileUrl = $"/api/storage/nodes/{nodeId}/download" });
                    continue;
                }

                var isWebLink = Uri.TryCreate(att.FileUrl, UriKind.Absolute, out var uri)
                    && (uri.Scheme == Uri.UriSchemeHttp || uri.Scheme == Uri.UriSchemeHttps);

                if (!isWebLink || att.FileUrl.Length > 500 || string.IsNullOrWhiteSpace(att.FileName) || att.FileName.Length > 255)
                    throw new ArgumentException("Érvénytelen melléklet: tárhelyfájl vagy http(s) hivatkozás és fájlnév szükséges.");

                resolved.Add(att);
            }

            return resolved;
        }

        // A címzetteket küldéskor az adatbázisból vesszük, így az eltávolított tag a nyitott kapcsolatán sem kap semmit.
        private async Task NotifyRoomAsync(Guid roomId, string eventName, object payload)
        {
            try
            {
                var userIds = await _context.ChatRoomMembers
                    .Where(m => m.RoomId == roomId)
                    .Select(m => m.UserId)
                    .ToListAsync();

                // A nem direct szobák eseményeit a (nem tag) rendszeradminok is megkapják.
                if (await _context.ChatRooms.AnyAsync(r => r.Id == roomId && r.Type != DirectRoomType))
                {
                    var adminIds = await _context.AppUsers
                        .Where(u => u.DeletedAt == null && u.GlobalRole == SystemAdminRole)
                        .Select(u => u.Id)
                        .ToListAsync();
                    userIds = userIds.Union(adminIds).ToList();
                }

                await _hub.Clients.Users(userIds.Select(id => id.ToString()).ToList()).SendAsync(eventName, payload);
            }
            catch (Exception ex)
            {
                // A mentés már megtörtént, az értesítés hibája nem hiúsíthatja meg a kérést.
                _logger.LogWarning(ex, "SignalR értesítés sikertelen. RoomId: {RoomId}, Esemény: {EventName}", roomId, eventName);
            }
        }
    }
}