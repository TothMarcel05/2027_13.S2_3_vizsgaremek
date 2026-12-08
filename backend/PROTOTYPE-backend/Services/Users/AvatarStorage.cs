using Microsoft.EntityFrameworkCore;
using PROTOTYPE_backend.Data;

namespace PROTOTYPE_backend.Services.Users
{
    public interface IAvatarStorage
    {
        /// <summary>Elmenti a képet és beállítja a profilkép címét. Visszaadja az új címet.</summary>
        Task<string> SaveAsync(Guid userId, IFormFile file);
        Task RemoveAsync(Guid userId);
        /// <summary>A felhasználó feltöltött profilképe, ha van.</summary>
        (string Path, string ContentType)? Find(Guid userId);
        /// <summary>Csak a lemezről törli a képet (pl. a fiók végleges anonimizálásakor).</summary>
        void DeleteFiles(Guid userId);
    }

    /// <summary>
    /// Feltöltött profilképek: Uploads/avatars/{userId}.{ext}, a munkaterület tárhelykvótáján kívül.
    /// Csak PNG, JPEG, WebP és GIF fogadható el (a fájl tartalma alapján ellenőrizve), legfeljebb 2 MB.
    /// </summary>
    public class AvatarStorage : IAvatarStorage
    {
        public const long MaxBytes = 2L * 1024 * 1024;

        private static readonly (string Ext, string ContentType, byte[] Magic)[] Formats =
        [
            (".png", "image/png", [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]),
            (".jpg", "image/jpeg", [0xFF, 0xD8, 0xFF]),
            (".gif", "image/gif", [0x47, 0x49, 0x46, 0x38]),
            (".webp", "image/webp", [0x52, 0x49, 0x46, 0x46]), // "RIFF" + 4 bájt + "WEBP" (lásd lent)
        ];

        private readonly AppDbContext _context;
        private readonly ILogger<AvatarStorage> _logger;
        private readonly string _folder;

        public AvatarStorage(AppDbContext context, ILogger<AvatarStorage> logger)
        {
            _context = context;
            _logger = logger;
            _folder = Path.Combine(Directory.GetCurrentDirectory(), "Uploads", "avatars");
        }

        public async Task<string> SaveAsync(Guid userId, IFormFile file)
        {
            if (file == null || file.Length == 0) throw new ArgumentException("A kép nem lehet üres.");
            if (file.Length > MaxBytes) throw new ArgumentException("A profilkép legfeljebb 2 MB lehet.");

            var user = await _context.AppUsers.FirstOrDefaultAsync(u => u.Id == userId && u.DeletedAt == null && u.IsActive == true)
                ?? throw new KeyNotFoundException("A felhasználó nem található.");

            await using var buffer = new MemoryStream();
            await file.CopyToAsync(buffer);
            var bytes = buffer.ToArray();
            var format = Detect(bytes) ?? throw new ArgumentException("Csak PNG, JPEG, WebP vagy GIF kép tölthető fel.");

            Directory.CreateDirectory(_folder);
            DeleteFiles(userId);
            await File.WriteAllBytesAsync(Path.Combine(_folder, userId + format.Ext), bytes);

            // A verzió paraméter miatt a böngésző nem a korábbi, gyorsítótárazott képet mutatja.
            user.AvatarUrl = $"{UserService.OwnAvatarPath(userId)}?v={DateTime.UtcNow.Ticks}";
            user.UpdatedAt = DateTime.UtcNow;
            await _context.SaveChangesAsync();

            _logger.LogInformation("Profilkép feltöltve. UserId: {UserId}, Méret: {Size}, Típus: {Type}", userId, bytes.Length, format.ContentType);
            return user.AvatarUrl;
        }

        public async Task RemoveAsync(Guid userId)
        {
            var user = await _context.AppUsers.FirstOrDefaultAsync(u => u.Id == userId && u.DeletedAt == null)
                ?? throw new KeyNotFoundException("A felhasználó nem található.");
            DeleteFiles(userId);
            if (user.AvatarUrl != null && user.AvatarUrl.StartsWith(UserService.OwnAvatarPath(userId), StringComparison.OrdinalIgnoreCase))
            {
                user.AvatarUrl = null;
                user.UpdatedAt = DateTime.UtcNow;
                await _context.SaveChangesAsync();
            }
            _logger.LogInformation("Profilkép törölve. UserId: {UserId}", userId);
        }

        public (string Path, string ContentType)? Find(Guid userId)
        {
            foreach (var format in Formats)
            {
                var path = Path.Combine(_folder, userId + format.Ext);
                if (File.Exists(path)) return (path, format.ContentType);
            }
            return null;
        }

        public void DeleteFiles(Guid userId)
        {
            foreach (var format in Formats)
            {
                var path = Path.Combine(_folder, userId + format.Ext);
                try { if (File.Exists(path)) File.Delete(path); }
                catch (IOException ex) { _logger.LogWarning(ex, "A korábbi profilkép nem törölhető. Path: {Path}", path); }
            }
        }

        private static (string Ext, string ContentType, byte[] Magic)? Detect(byte[] bytes)
        {
            foreach (var format in Formats)
            {
                if (bytes.Length < format.Magic.Length || !bytes.AsSpan(0, format.Magic.Length).SequenceEqual(format.Magic)) continue;
                if (format.Ext == ".webp" && (bytes.Length < 12 || !bytes.AsSpan(8, 4).SequenceEqual("WEBP"u8))) continue;
                return format;
            }
            return null;
        }
    }
}
