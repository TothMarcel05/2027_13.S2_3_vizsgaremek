namespace Okligon_backend.Models;

/// <summary>Elküldött határidő-emlékeztető; a kulcs akadályozza meg az ismételt kiküldést.</summary>
public class NotificationReminder
{
    public const sbyte Task = 1;
    public const sbyte CalendarEvent = 2;

    public Guid UserId { get; set; }
    public sbyte EntityType { get; set; }
    public Guid EntityId { get; set; }
    public DateTime DueAt { get; set; }
    public DateTime SentAt { get; set; }
}
