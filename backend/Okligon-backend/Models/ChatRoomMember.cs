using System;
using System.Collections.Generic;

namespace Okligon_backend.Models;

/// <summary>
/// Chat szoba tagok
/// </summary>
public partial class ChatRoomMember
{
    /// <summary>
    /// Szoba
    /// </summary>
    public Guid RoomId { get; set; }

    /// <summary>
    /// Tag
    /// </summary>
    public Guid UserId { get; set; }

    /// <summary>
    /// Csatlakozás ideje
    /// </summary>
    public DateTime? JoinedAt { get; set; }

    /// <summary>
    /// Az utolsó elolvasott üzenet ideje; NULL = még nem nyitotta meg
    /// </summary>
    public DateTime? LastReadAt { get; set; }

    /// <summary>
    /// Némított szoba: nem készül értesítés az új üzenetekről
    /// </summary>
    public bool IsMuted { get; set; }

    public virtual ChatRoom Room { get; set; } = null!;

    public virtual AppUser User { get; set; } = null!;
}
