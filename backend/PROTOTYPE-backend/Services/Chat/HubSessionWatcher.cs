// KM

using PROTOTYPE_backend.Services.Auth;
using System.Collections.Concurrent;

namespace PROTOTYPE_backend.Services.Chat
{
    /// <summary>
    /// Nyilvántartja a nyitott SignalR kapcsolatokat a hozzájuk tartozó munkamenettel, hogy a munkamenet
    /// visszavonása (kijelentkezés, felfüggesztés, jelszócsere stb.) után a már élő WebSocket is lezárható legyen.
    /// A hitelesítés ugyanis csak a csatlakozáskor fut le.
    /// </summary>
    public interface IHubConnectionTracker
    {
        void Add(string connectionId, Guid userId, Guid sessionId, Action abort);
        void Remove(string connectionId);
    }

    public class HubConnectionTracker : IHubConnectionTracker
    {
        public sealed record Entry(Guid UserId, Guid SessionId, Action Abort);

        private readonly ConcurrentDictionary<string, Entry> _connections = new();

        public void Add(string connectionId, Guid userId, Guid sessionId, Action abort) =>
            _connections[connectionId] = new Entry(userId, sessionId, abort);

        public void Remove(string connectionId) => _connections.TryRemove(connectionId, out _);

        internal IReadOnlyList<KeyValuePair<string, Entry>> Snapshot() => _connections.ToArray();
    }

    /// <summary>Időszakosan (alapból 30 mp-enként) újraellenőrzi a nyitott kapcsolatok munkamenetét, és lezárja a érvénytelenekét.</summary>
    public class HubSessionWatcher : BackgroundService
    {
        private readonly HubConnectionTracker _tracker;
        private readonly ISessionValidator _validator;
        private readonly ILogger<HubSessionWatcher> _logger;
        private readonly TimeSpan _interval;

        public HubSessionWatcher(HubConnectionTracker tracker, ISessionValidator validator,
            IConfiguration config, ILogger<HubSessionWatcher> logger)
        {
            _tracker = tracker;
            _validator = validator;
            _logger = logger;
            _interval = TimeSpan.FromSeconds(Math.Max(1, config.GetValue("Security:HubSessionCheckSeconds", 30)));
        }

        protected override async Task ExecuteAsync(CancellationToken stoppingToken)
        {
            using var timer = new PeriodicTimer(_interval);
            try
            {
                while (await timer.WaitForNextTickAsync(stoppingToken))
                {
                    try { await CheckAsync(); }
                    catch (Exception ex) { _logger.LogError(ex, "A SignalR munkamenet-ellenőrzés hibára futott."); }
                }
            }
            catch (OperationCanceledException) { /* leállás */ }
        }

        /// <summary>Egy ellenőrző kör; a háttérfeladat hívja, de közvetlenül is hívható (pl. tesztből). Visszaadja a lezárt kapcsolatok számát.</summary>
        public async Task<int> CheckAsync()
        {
            var closed = 0;
            foreach (var group in _tracker.Snapshot().GroupBy(c => (c.Value.UserId, c.Value.SessionId)))
            {
                if (await _validator.IsActiveAsync(group.Key.UserId, group.Key.SessionId)) continue;

                foreach (var (connectionId, entry) in group)
                {
                    _tracker.Remove(connectionId);
                    try { entry.Abort(); } catch { /* a kapcsolat már lezárulhatott */ }
                    closed++;
                    _logger.LogWarning("SignalR kapcsolat lezárva: a munkamenet visszavont vagy a fiók inaktív. UserId: {UserId}, SessionId: {SessionId}, ConnectionId: {ConnectionId}",
                        entry.UserId, entry.SessionId, connectionId);
                }
            }
            return closed;
        }
    }
}
