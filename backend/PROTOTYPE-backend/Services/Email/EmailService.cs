using System.Diagnostics;
using MailKit;
using MailKit.Net.Smtp;
using MailKit.Security;
using Microsoft.Extensions.Logging;
using MimeKit;

namespace PROTOTYPE_backend.Services.Email
{
    public class EmailService : IEmailService
    {
        private readonly IConfiguration _config;
        private readonly ILogger<EmailService> _logger;

        public EmailService(IConfiguration config, ILogger<EmailService> logger)
        {
            _config = config;
            _logger = logger;
        }

        // ── Design tokenek (a frontend base.css világos témájával egyezően) ──
        private const string Bg = "#FAF8F5";
        private const string Surface = "#FFFFFF";
        private const string Sand = "#F3EFEA";
        private const string Line = "#EAE4DC";
        private const string Ink = "#1F1D1A";
        private const string Muted = "#6F6862";
        private const string Faint = "#8A8279";
        private const string Accent = "#B46C45";
        private const string AccentStrong = "#934F2C";
        private const string FontStack = "-apple-system,'Segoe UI',Helvetica,Arial,sans-serif";
        private const string LogoCid = "okligon-logo";
        private const string LogoResource = "PROTOTYPE_backend.Services.Email.Assets.okligon-icon.png";

        public async Task SendPasswordResetEmailAsync(string toEmail, string resetLink)
        {
            var link = Enc(resetLink);
            var content =
                Heading("Jelszó visszaállítás") +
                Paragraph("Szia! Jelszó-visszaállítási kérelmet kaptunk a fiókodhoz.") +
                Paragraph("Az alábbi gombra kattintva adhatsz meg új jelszót:") +
                Button(link, "Új jelszó megadása") +
                FallbackLink(link) +
                Note("Ha nem te kérted a jelszó módosítását, nyugodtan hagyd figyelmen kívül ezt az üzenetet, a jelszavad nem változik.");

            var text =
                "Jelszó visszaállítás\n\n" +
                "Szia! Jelszó-visszaállítási kérelmet kaptunk a fiókodhoz.\n" +
                $"Új jelszó megadása: {resetLink}\n\n" +
                "Ha nem te kérted a jelszó módosítását, nyugodtan hagyd figyelmen kívül ezt az üzenetet, a jelszavad nem változik.";

            await SendEmailAsync(toEmail, "Jelszó visszaállítási kérelem", BuildLayout("Jelszó visszaállítás", content), text);
        }

        public async Task SendTwoFactorCodeEmailAsync(string toEmail, string code)
        {
            var content =
                Heading("Kétfaktoros hitelesítési kód") +
                Paragraph("A bejelentkezéshez szükséges egyszeri biztonsági kódod:") +
                CodeBox(Enc(code)) +
                Note("A kód 5 percig érvényes. Ha nem te próbáltál meg belépni, hagyd figyelmen kívül ezt az üzenetet.");

            var text =
                "Kétfaktoros hitelesítési kód\n\n" +
                "A bejelentkezéshez szükséges egyszeri biztonsági kódod:\n" +
                $"{code}\n\n" +
                "A kód 5 percig érvényes. Ha nem te próbáltál meg belépni, hagyd figyelmen kívül ezt az üzenetet.";

            await SendEmailAsync(toEmail, "Bejelentkezési biztonsági kód", BuildLayout("Kétfaktoros hitelesítési kód", content), text);
        }

        public async Task SendInvitationEmailAsync(string toEmail, string inviterName, string targetName, string inviteLink)
        {
            var inviter = Enc(inviterName);
            var target = Enc(targetName);
            var link = Enc(inviteLink);
            var content =
                Heading("Meghívót kaptál az Okligonba") +
                Paragraph($"<strong style='color:{Ink};'>{inviter}</strong> meghívott ide: <strong style='color:{Ink};'>{target}</strong>.") +
                Button(link, "Meghívó megnyitása") +
                FallbackLink(link) +
                Note("A meghívó 7 napig érvényes. Ha még nincs fiókod, ezzel az e-mail címmel regisztrálj.");

            var text =
                "Meghívót kaptál az Okligonba\n\n" +
                $"{inviterName} meghívott ide: {targetName}.\n" +
                $"Meghívó megnyitása: {inviteLink}\n\n" +
                "A meghívó 7 napig érvényes. Ha még nincs fiókod, ezzel az e-mail címmel regisztrálj.";

            await SendEmailAsync(toEmail, $"Meghívó: {targetName}", BuildLayout("Meghívó", content), text);
        }

        // ── Közös sablon-építőelemek ──

        private static string Enc(string value) => System.Net.WebUtility.HtmlEncode(value);

        private static string BuildLayout(string title, string content) =>
            $@"<!DOCTYPE html>
<html lang='hu'>
<head>
<meta charset='UTF-8'>
<meta name='viewport' content='width=device-width, initial-scale=1.0'>
<meta name='color-scheme' content='light'>
<title>{Enc(title)}</title>
</head>
<body style='margin:0;padding:0;background-color:{Bg};'>
<table role='presentation' width='100%' cellpadding='0' cellspacing='0' border='0' style='background-color:{Bg};'>
<tr><td align='center' style='padding:32px 12px;'>
<table role='presentation' width='560' cellpadding='0' cellspacing='0' border='0' style='width:100%;max-width:560px;background-color:{Surface};border:1px solid {Line};border-radius:14px;'>
<tr><td align='center' style='padding:32px 36px 8px 36px;'>
<table role='presentation' cellpadding='0' cellspacing='0' border='0'><tr>
<td valign='middle' style='padding-right:10px;'><img src='cid:{LogoCid}' width='36' height='36' alt='' style='display:block;border:0;outline:none;width:36px;height:36px;'></td>
<td valign='middle' style='font-family:{FontStack};font-size:15px;font-weight:700;letter-spacing:3px;color:{Ink};'>OKLIGON</td>
</tr></table>
</td></tr>
<tr><td style='padding:0 36px;'><div style='height:1px;line-height:1px;font-size:1px;background-color:{Line};margin-top:20px;'>&nbsp;</div></td></tr>
<tr><td style='padding:28px 36px 36px 36px;font-family:{FontStack};'>
{content}
</td></tr>
<tr><td style='padding:0 36px;'><div style='height:1px;line-height:1px;font-size:1px;background-color:{Line};'>&nbsp;</div></td></tr>
<tr><td align='center' style='padding:18px 36px 24px 36px;font-family:{FontStack};font-size:12px;line-height:1.5;color:{Faint};'>
© Okligon · Ez egy automatikus üzenet, kérjük, ne válaszolj rá.
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>";

        private static string Heading(string text) =>
            $"<h1 style='margin:0 0 16px 0;font-family:{FontStack};font-size:24px;line-height:1.3;font-weight:700;color:{Ink};'>{Enc(text)}</h1>";

        private static string Paragraph(string html) =>
            $"<p style='margin:0 0 14px 0;font-family:{FontStack};font-size:16px;line-height:1.6;color:{Muted};'>{html}</p>";

        private static string Note(string text) =>
            $"<p style='margin:24px 0 0 0;font-family:{FontStack};font-size:13px;line-height:1.6;color:{Faint};'>{Enc(text)}</p>";

        private static string Button(string encodedHref, string label) =>
            $@"<table role='presentation' cellpadding='0' cellspacing='0' border='0' style='margin:22px 0 22px 0;'><tr>
<td align='center' bgcolor='{AccentStrong}' style='background-color:{AccentStrong};border-radius:10px;'>
<a href='{encodedHref}' target='_blank' style='display:inline-block;padding:13px 28px;font-family:{FontStack};font-size:15px;font-weight:600;line-height:1.2;color:#FFFFFF;text-decoration:none;border-radius:10px;'>{Enc(label)}</a>
</td></tr></table>";

        private static string FallbackLink(string encodedHref) =>
            $@"<div style='background-color:{Sand};border:1px solid {Line};border-radius:10px;padding:14px 16px;'>
<p style='margin:0 0 6px 0;font-family:{FontStack};font-size:13px;line-height:1.5;color:{Muted};'>Ha a gomb nem működik, másold be ezt a linket a böngésződbe:</p>
<p style='margin:0;font-family:{FontStack};font-size:12px;line-height:1.5;word-break:break-all;'><a href='{encodedHref}' style='color:{AccentStrong};text-decoration:underline;'>{encodedHref}</a></p>
</div>";

        private static string CodeBox(string encodedCode) =>
            $@"<table role='presentation' cellpadding='0' cellspacing='0' border='0' style='margin:8px 0 4px 0;'><tr>
<td align='center' bgcolor='{Sand}' style='background-color:{Sand};border:1px solid {Line};border-radius:10px;padding:16px 28px;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,Courier,monospace;font-size:30px;line-height:1.2;font-weight:700;letter-spacing:8px;color:{Ink};'>{encodedCode}</td>
</tr></table>";

        private static byte[]? _logoBytes;

        private static byte[]? LoadLogo()
        {
            if (_logoBytes != null) return _logoBytes;
            using var stream = typeof(EmailService).Assembly.GetManifestResourceStream(LogoResource);
            if (stream == null) return null;
            using var ms = new MemoryStream();
            stream.CopyTo(ms);
            return _logoBytes = ms.ToArray();
        }

        private async Task SendEmailAsync(string toEmail, string subject, string htmlBody, string textBody)
        {
            var host = _config["Smtp:Host"];
            var portStr = _config["Smtp:Port"];
            var user = _config["Smtp:User"];
            var pass = _config["Smtp:Pass"];
            var useTls = _config.GetValue<bool>("Smtp:UseTls", true);

            if (string.IsNullOrWhiteSpace(host) || !int.TryParse(portStr, out var port))
            {
                _logger.LogCritical("Hiányzó vagy érvénytelen SMTP konfiguráció (Smtp:Host vagy Smtp:Port)!");
                throw new InvalidOperationException("Az SMTP szerver nincs megfelelően konfigurálva.");
            }

            var maskedEmail = MaskEmail(toEmail);

            var message = new MimeMessage();
            message.From.Add(new MailboxAddress("Noreply", "noreply@okligon.hu"));
            message.To.Add(new MailboxAddress("", toEmail));
            message.Subject = subject;

            var builder = new BodyBuilder
            {
                HtmlBody = htmlBody,
                TextBody = textBody
            };

            // A logó CID-mellékletként (inline) érkezik: Gmail/Outlook nem blokkolja, mint az SVG-t vagy a data: URI-t.
            var logo = LoadLogo();
            if (logo != null)
            {
                var image = builder.LinkedResources.Add("okligon.png", logo, new ContentType("image", "png"));
                image.ContentId = LogoCid;
                image.ContentDisposition = new ContentDisposition(ContentDisposition.Inline);
            }
            message.Body = builder.ToMessageBody();

            var stopwatch = Stopwatch.StartNew();
            using var client = new SmtpClient();

            try
            {
                _logger.LogDebug("SMTP kapcsolat indítása. Host: {SmtpHost}, Port: {SmtpPort}, Tárgy: {Subject}, Címzett: {MaskedEmail}",
                    host, port, subject, maskedEmail);

                var secureOption = useTls
                    ? SecureSocketOptions.StartTls
                    : SecureSocketOptions.None;

                await client.ConnectAsync(host, port, secureOption);

                if (!string.IsNullOrWhiteSpace(user))
                {
                    await client.AuthenticateAsync(user, pass);
                }

                await client.SendAsync(message);
                await client.DisconnectAsync(true);

                stopwatch.Stop();
                _logger.LogInformation(
                    "E-mail sikeresen elküldve. Tárgy: {Subject}, Címzett: {MaskedEmail}, Időtartam: {ElapsedMs} ms",
                    subject, maskedEmail, stopwatch.ElapsedMilliseconds);
            }
            catch (AuthenticationException authEx)
            {
                stopwatch.Stop();
                _logger.LogCritical(
                    authEx,
                    "SMTP hitelesítési hiba! Ellenőrizd az Smtp:User és Smtp:Pass beállításokat. Host: {SmtpHost}, Tárgy: {Subject}",
                    host, subject);
                throw;
            }
            catch (Exception ex)
            {
                stopwatch.Stop();
                _logger.LogError(
                    ex,
                    "E-mail küldése meghiúsult. Host: {SmtpHost}, Tárgy: {Subject}, Címzett: {MaskedEmail}, Időtartam: {ElapsedMs} ms",
                    host, subject, maskedEmail, stopwatch.ElapsedMilliseconds);
                throw;
            }
        }

        // GDPR-barát maszkolás: pl. "janos.kovacs@pelda.hu" -> "ja***@pelda.hu"
        private static string MaskEmail(string email)
        {
            if (string.IsNullOrWhiteSpace(email) || !email.Contains('@'))
                return "***";

            var parts = email.Split('@');
            var local = parts[0];
            var domain = parts[1];

            var visiblePrefix = local.Length <= 2 ? local[..1] : local[..2];
            return $"{visiblePrefix}***@{domain}";
        }
    }
}