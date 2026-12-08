namespace PROTOTYPE_backend.Services.SoftDelete
{
    /// <summary>
    /// Naponta lefutó karbantartás: a megőrzési időn (30 nap) túli lomtárelemek végleges törlése és a
    /// törölt fiókok anonimizálása (ISoftDeleteService.HardDeleteExpiredItemsAsync). Az admin végpontok
    /// (DELETE /api/SoftDelete/purge-expired, /api/storage/purge-expired) ugyanezt azonnal futtatják.
    /// Beállítások: Retention:PurgeEnabled (alapból true), Retention:PurgeIntervalHours (24),
    /// Retention:InitialDelayMinutes (5).
    /// </summary>
    public class RetentionPurgeService : BackgroundService
    {
        private readonly IServiceScopeFactory _scopes;
        private readonly ILogger<RetentionPurgeService> _logger;
        private readonly bool _enabled;
        private readonly TimeSpan _interval;
        private readonly TimeSpan _initialDelay;

        public RetentionPurgeService(IServiceScopeFactory scopes, IConfiguration config, ILogger<RetentionPurgeService> logger)
        {
            _scopes = scopes;
            _logger = logger;
            _enabled = config.GetValue("Retention:PurgeEnabled", true);
            _interval = TimeSpan.FromHours(Math.Max(1, config.GetValue("Retention:PurgeIntervalHours", 24)));
            _initialDelay = TimeSpan.FromMinutes(Math.Max(0, config.GetValue("Retention:InitialDelayMinutes", 5)));
        }

        protected override async Task ExecuteAsync(CancellationToken stoppingToken)
        {
            if (!_enabled)
            {
                _logger.LogInformation("Az ütemezett lomtárürítés ki van kapcsolva (Retention:PurgeEnabled = false).");
                return;
            }

            try
            {
                await Task.Delay(_initialDelay, stoppingToken);
                using var timer = new PeriodicTimer(_interval);
                do
                {
                    await RunOnceAsync(stoppingToken);
                } while (await timer.WaitForNextTickAsync(stoppingToken));
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                // Leállítás.
            }
        }

        private async Task RunOnceAsync(CancellationToken stoppingToken)
        {
            try
            {
                using var scope = _scopes.CreateScope();
                var service = scope.ServiceProvider.GetRequiredService<ISoftDeleteService>();
                var count = await service.HardDeleteExpiredItemsAsync();
                _logger.LogInformation("Ütemezett lomtárürítés lefutott. Érintett rekordok: {Count}", count);
            }
            catch (Exception ex) when (!stoppingToken.IsCancellationRequested)
            {
                // Egy sikertelen futás nem állítja le a szolgáltatást; a következő napon újra próbálkozik.
                _logger.LogError(ex, "Az ütemezett lomtárürítés sikertelen.");
            }
        }
    }
}
