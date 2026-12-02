using System.Collections.Concurrent;
using System.Globalization;
using System.Text;
using System.Threading.Channels;

namespace PROTOTYPE_backend.Logging;

/// <summary>
/// Naponta új fájlba író, függőségmentes naplózó (logs/log-yyyyMMdd.txt).
/// Sorformátum: <c>yyyy-MM-dd HH:mm:ss.fff +00:00 [INF] Kategória: üzenet</c>; a kivétel a következő sorokba kerül.
/// Az AdminService ugyanezt a formátumot olvassa vissza.
/// </summary>
public sealed class FileLoggerProvider : ILoggerProvider
{
    public const string TimestampFormat = "yyyy-MM-dd HH:mm:ss.fff";
    public const string FilePrefix = "log-";
    public const string FileExtension = ".txt";

    private readonly string _directory;
    private readonly int _retainedFileCount;
    private readonly long _fileSizeLimitBytes;
    private readonly Channel<string> _queue = Channel.CreateUnbounded<string>(new UnboundedChannelOptions { SingleReader = true });
    private readonly ConcurrentDictionary<string, FileLogger> _loggers = new();
    private readonly Task _writer;
    private string? _currentFile;

    public FileLoggerProvider(string directory, int retainedFileCount = 30, long fileSizeLimitBytes = 104_857_600)
    {
        _directory = directory;
        _retainedFileCount = retainedFileCount;
        _fileSizeLimitBytes = fileSizeLimitBytes;
        Directory.CreateDirectory(_directory);
        _writer = Task.Run(WriteLoopAsync);
    }

    public ILogger CreateLogger(string categoryName) =>
        _loggers.GetOrAdd(categoryName, name => new FileLogger(name, Enqueue));

    private void Enqueue(string line) => _queue.Writer.TryWrite(line);

    private async Task WriteLoopAsync()
    {
        await foreach (var line in _queue.Reader.ReadAllAsync())
        {
            try
            {
                var path = ResolvePath(DateTime.UtcNow);
                await using var stream = new FileStream(path, FileMode.Append, FileAccess.Write, FileShare.ReadWrite);
                await using var writer = new StreamWriter(stream, new UTF8Encoding(false));
                await writer.WriteAsync(line);
            }
            catch
            {
                // A naplózás hibája sosem állíthatja le a kiszolgálót.
            }
        }
    }

    private string ResolvePath(DateTime utcNow)
    {
        var baseName = $"{FilePrefix}{utcNow.ToString("yyyyMMdd", CultureInfo.InvariantCulture)}";
        var path = Path.Combine(_directory, baseName + FileExtension);

        // Méretkorlát elérésekor új, sorszámozott fájl (log-yyyyMMdd_001.txt).
        for (var i = 1; File.Exists(path) && new FileInfo(path).Length >= _fileSizeLimitBytes; i++)
            path = Path.Combine(_directory, $"{baseName}_{i:000}{FileExtension}");

        if (path != _currentFile)
        {
            _currentFile = path;
            PruneOldFiles();
        }
        return path;
    }

    private void PruneOldFiles()
    {
        try
        {
            var stale = new DirectoryInfo(_directory)
                .GetFiles($"{FilePrefix}*{FileExtension}")
                .OrderByDescending(f => f.Name, StringComparer.Ordinal)
                .Skip(_retainedFileCount);
            foreach (var file in stale) file.Delete();
        }
        catch
        {
            // A takarítás sikertelensége nem kritikus.
        }
    }

    public void Dispose()
    {
        _queue.Writer.TryComplete();
        _writer.Wait(TimeSpan.FromSeconds(2));
    }

    private sealed class FileLogger(string category, Action<string> write) : ILogger
    {
        public IDisposable? BeginScope<TState>(TState state) where TState : notnull => null;

        public bool IsEnabled(LogLevel logLevel) => logLevel != LogLevel.None;

        public void Log<TState>(LogLevel logLevel, EventId eventId, TState state, Exception? exception,
            Func<TState, Exception?, string> formatter)
        {
            if (!IsEnabled(logLevel)) return;

            var message = formatter(state, exception).Replace("\r\n", "\n").Replace('\r', '\n');
            var sb = new StringBuilder()
                .Append(DateTime.UtcNow.ToString(TimestampFormat, CultureInfo.InvariantCulture))
                .Append(" +00:00 [").Append(Abbreviate(logLevel)).Append("] ")
                .Append(category).Append(": ").Append(message);
            if (exception != null) sb.Append('\n').Append(exception);
            sb.Append('\n');
            write(sb.ToString());
        }

        private static string Abbreviate(LogLevel level) => level switch
        {
            LogLevel.Trace => "VRB",
            LogLevel.Debug => "DBG",
            LogLevel.Information => "INF",
            LogLevel.Warning => "WRN",
            LogLevel.Error => "ERR",
            LogLevel.Critical => "FTL",
            _ => "INF",
        };
    }
}

/// <summary>A naplófájlok könyvtára (az olvasó szolgáltatásnak).</summary>
public sealed record LogFileLocation(string Directory);
