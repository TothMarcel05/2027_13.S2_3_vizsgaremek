using System.Text.RegularExpressions;

namespace PROTOTYPE_backend.Services.Projects
{
    /// <summary>A projekt vizuális azonosítójának (kód + szín) szabályai.</summary>
    public static class ProjectVisual
    {
        public const string DefaultColor = "#C87D55";

        // \z, nem $: a $ a záró sortörést is elfogadná. Csak ASCII, ékezetes betű nem.
        private static readonly Regex CodePattern = new(@"^[A-Z0-9]{5}\z", RegexOptions.CultureInvariant);
        private static readonly Regex ColorPattern = new(@"^#[0-9A-F]{6}\z", RegexOptions.CultureInvariant);

        public static string NormalizeCode(string? code)
        {
            var normalized = code?.Trim().ToUpperInvariant() ?? string.Empty;
            if (!CodePattern.IsMatch(normalized))
                throw new ArgumentException("A projekt kódja pontosan 5 karakter lehet, csak angol betű vagy számjegy.");

            return normalized;
        }

        public static string NormalizeColor(string color)
        {
            var normalized = color.Trim().ToUpperInvariant();
            if (!ColorPattern.IsMatch(normalized))
                throw new ArgumentException("A projekt színe #RRGGBB formátumú hexadecimális érték lehet.");

            return normalized;
        }
    }
}
