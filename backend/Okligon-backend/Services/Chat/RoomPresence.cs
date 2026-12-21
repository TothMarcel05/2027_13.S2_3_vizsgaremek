using System.Collections.Concurrent;

namespace Okligon_backend.Services.Chat
{
    /// <summary>Melyik kapcsolat melyik szobát nézi éppen; a nézett szobáról nem készül értesítés.</summary>
    public interface IRoomPresence
    {
        void Enter(string connectionId, Guid userId, Guid roomId);
        void Leave(string connectionId, Guid roomId);
        void Disconnect(string connectionId);
        HashSet<Guid> ViewersOf(Guid roomId);
    }

    public class RoomPresence : IRoomPresence
    {
        private readonly ConcurrentDictionary<(string Connection, Guid Room), Guid> _viewers = new();

        public void Enter(string connectionId, Guid userId, Guid roomId) => _viewers[(connectionId, roomId)] = userId;

        public void Leave(string connectionId, Guid roomId) => _viewers.TryRemove((connectionId, roomId), out _);

        public void Disconnect(string connectionId)
        {
            foreach (var key in _viewers.Keys.Where(k => k.Connection == connectionId).ToList())
                _viewers.TryRemove(key, out _);
        }

        public HashSet<Guid> ViewersOf(Guid roomId) =>
            _viewers.Where(v => v.Key.Room == roomId).Select(v => v.Value).ToHashSet();
    }
}
