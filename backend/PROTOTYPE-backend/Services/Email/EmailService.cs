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
        private const string FontStack = "-apple-system,Segoe UI,Helvetica,Arial,sans-serif";
        private const string LogoCid = "okligon-logo";
        private const string LogoResource = "PROTOTYPE_backend.Services.Email.Assets.okligon-icon.png";

        public async Task SendPasswordResetEmailAsync(string toEmail, string resetLink)
        {
            var link = Enc(resetLink);
            var content =
                Heading("Jelszó", "visszaállítás") +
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

            await SendEmailAsync(toEmail, "Jelszó visszaállítási kérelem", BuildLayout("Jelszó visszaállítás", "Biztonsági értesítés", content), text);
        }

        public async Task SendTwoFactorCodeEmailAsync(string toEmail, string code)
        {
            var content =
                Heading("Kétfaktoros", "hitelesítési kód") +
                Paragraph("A bejelentkezéshez szükséges egyszeri biztonsági kódod az alábbi:") +
                CodeBox(code) +
                Note("Ha nem te próbáltál meg belépni, hagyd figyelmen kívül ezt az üzenetet, és ne oszd meg senkivel a kódot. Munkatársaink soha nem kérik el.");

            var text =
                "Kétfaktoros hitelesítési kód\n\n" +
                "A bejelentkezéshez szükséges egyszeri biztonsági kódod:\n" +
                $"{code}\n\n" +
                "A kód 5 percig érvényes. Ha nem te próbáltál meg belépni, hagyd figyelmen kívül ezt az üzenetet.";

            await SendEmailAsync(toEmail, "Bejelentkezési biztonsági kód", BuildLayout("Kétfaktoros hitelesítési kód", "Biztonsági értesítés", content), text);
        }

        public async Task SendInvitationEmailAsync(string toEmail, string inviterName, string targetName, string inviteLink)
        {
            var inviter = Enc(inviterName);
            var link = Enc(inviteLink);
            var content =
                Heading("Meghívót kaptál", "az Okligonba") +
                Paragraph($"<strong style='color:{Ink};'>{inviter}</strong> meghívott, hogy csatlakozz:") +
                InfoPanel("Meghívás ide", targetName) +
                Button(link, "Meghívó megnyitása") +
                FallbackLink(link) +
                Note("A meghívó 7 napig érvényes. Ha még nincs fiókod, ezzel az e-mail címmel regisztrálj.");

            var text =
                "Meghívót kaptál az Okligonba\n\n" +
                $"{inviterName} meghívott ide: {targetName}.\n" +
                $"Meghívó megnyitása: {inviteLink}\n\n" +
                "A meghívó 7 napig érvényes. Ha még nincs fiókod, ezzel az e-mail címmel regisztrálj.";

            await SendEmailAsync(toEmail, $"Meghívó: {targetName}", BuildLayout("Meghívó", "Meghívó", content), text);
        }

        // ── Közös sablon-építőelemek ──

        private static string Enc(string value) => System.Net.WebUtility.HtmlEncode(value);

        private const string Serif = "Georgia,Times New Roman,serif";

        private static string BuildLayout(string title, string eyebrow, string content) =>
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
<table role='presentation' width='560' cellpadding='0' cellspacing='0' border='0' style='width:100%;max-width:560px;background-color:{Surface};border:1px solid {Line};border-radius:18px;overflow:hidden;'>
<tr><td height='4' style='height:4px;line-height:4px;font-size:0;background-color:{AccentStrong};'>&nbsp;</td></tr>
<tr><td align='center' bgcolor='{Sand}' style='background-color:{Sand};padding:34px 36px 26px 36px;border-bottom:1px solid {Line};'>
<img src='cid:{LogoCid}' width='52' height='52' alt='Okligon' style='display:block;border:0;outline:none;width:52px;height:52px;margin:0 auto 12px auto;'>
<div style='font-family:{Serif};font-size:13px;font-weight:700;letter-spacing:7px;color:{Ink};padding-left:7px;'>OKLIGON</div>
<table role='presentation' cellpadding='0' cellspacing='0' border='0' style='margin:16px auto 0 auto;'><tr>
<td style='width:28px;border-top:1px solid #C9BFB2;font-size:0;line-height:0;'>&nbsp;</td>
<td style='padding:0 12px;font-family:{FontStack};font-size:10.5px;font-weight:700;letter-spacing:2.6px;color:{AccentStrong};white-space:nowrap;'>{Enc(eyebrow.ToUpperInvariant())}</td>
<td style='width:28px;border-top:1px solid #C9BFB2;font-size:0;line-height:0;'>&nbsp;</td>
</tr></table>
</td></tr>
<tr><td align='center' style='padding:40px 40px 38px 40px;font-family:{FontStack};'>
{content}
</td></tr>
<tr><td bgcolor='{Bg}' align='center' style='background-color:{Bg};border-top:1px solid {Line};padding:24px 36px 28px 36px;font-family:{FontStack};'>
<img src='cid:{LogoCid}' width='20' height='20' alt='' style='display:block;border:0;width:20px;height:20px;margin:0 auto 10px auto;opacity:0.55;'>
<div style='font-family:{Serif};font-size:11px;font-weight:700;letter-spacing:4px;color:{Faint};padding-left:4px;'>OKLIGON</div>
<div style='margin-top:8px;font-size:11.5px;line-height:1.7;color:#A39A90;'>Csapat- és projektmenedzsment egy helyen.<br>Ez egy automatikus üzenet, kérjük, ne válaszolj rá.</div>
<div style='margin-top:10px;font-size:11px;color:#B8AFA4;'>© {DateTime.UtcNow.Year} Okligon</div>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>";

        private static string Heading(params string[] lines) =>
            $"<h1 style='margin:0 0 14px 0;font-family:{Serif};font-size:30px;line-height:1.2;font-weight:400;letter-spacing:-0.3px;color:{Ink};text-align:center;'>{string.Join("<br>", lines.Select(Enc))}</h1>";

        private static string Paragraph(string html) =>
            $"<p style='margin:0 auto 10px auto;max-width:400px;font-family:{FontStack};font-size:15.5px;line-height:1.65;color:{Muted};text-align:center;'>{html}</p>";

        private static string Note(string text) =>
            $@"<table role='presentation' width='100%' cellpadding='0' cellspacing='0' border='0' style='margin-top:26px;'><tr>
<td width='3' bgcolor='{Accent}' style='width:3px;background-color:{Accent};border-radius:3px;font-size:0;line-height:0;'>&nbsp;</td>
<td style='padding:2px 0 2px 16px;font-family:{FontStack};font-size:13px;line-height:1.65;color:{Faint};text-align:left;'>{Enc(text)}</td>
</tr></table>";

        private static string Button(string encodedHref, string label) =>
            $@"<table role='presentation' cellpadding='0' cellspacing='0' border='0' style='margin:28px auto 8px auto;'><tr>
<td align='center' bgcolor='{AccentStrong}' style='background-color:{AccentStrong};border:1px solid #7C3F20;border-radius:999px;box-shadow:0 4px 12px rgba(147,79,44,0.28);'>
<a href='{encodedHref}' target='_blank' style='display:inline-block;padding:15px 38px;font-family:{FontStack};font-size:15px;font-weight:600;letter-spacing:0.3px;line-height:1.2;color:#FFFFFF;text-decoration:none;border-radius:999px;'>{Enc(label)} &nbsp;&rarr;</a>
</td></tr></table>";

        private static string FallbackLink(string encodedHref) =>
            $@"<div style='margin-top:22px;background-color:{Bg};border:1px dashed #D9D0C4;border-radius:12px;padding:14px 16px;text-align:left;'>
<div style='margin:0 0 5px 0;font-family:{FontStack};font-size:12px;line-height:1.5;color:{Faint};'>Ha a gomb nem működik, másold be ezt a linket a böngésződbe:</div>
<div style='margin:0;font-family:{FontStack};font-size:12px;line-height:1.5;word-break:break-all;'><a href='{encodedHref}' style='color:{AccentStrong};text-decoration:underline;'>{encodedHref}</a></div>
</div>";

        private static string InfoPanel(string label, string value)
        {
            var initial = string.IsNullOrWhiteSpace(value) ? "O" : value.Trim()[..1].ToUpperInvariant();
            return $@"<table role='presentation' width='100%' cellpadding='0' cellspacing='0' border='0' style='margin:20px 0 0 0;background-color:{Sand};border:1px solid {Line};border-radius:14px;'><tr>
<td width='64' align='center' valign='middle' style='padding:18px 0 18px 20px;'><div style='width:44px;height:44px;line-height:44px;text-align:center;background-color:{AccentStrong};border-radius:12px;font-family:{Serif};font-size:20px;color:#FFFFFF;'>{Enc(initial)}</div></td>
<td valign='middle' style='padding:18px 20px 18px 14px;font-family:{FontStack};text-align:left;'>
<div style='font-size:10.5px;font-weight:700;letter-spacing:2px;color:{Faint};'>{Enc(label.ToUpperInvariant())}</div>
<div style='margin-top:3px;font-family:{Serif};font-size:19px;color:{Ink};word-break:break-word;'>{Enc(value)}</div>
</td></tr></table>";
        }

        private static string CodeBox(string code)
        {
            var chars = code.Trim().ToCharArray();
            var group = chars.Length == 6 ? 3 : int.MaxValue;
            var cells = new System.Text.StringBuilder();
            for (var i = 0; i < chars.Length; i++)
            {
                var left = i == group ? 12 : 4;
                cells.Append($"<td style='padding:0 4px 0 {left}px;'><div style='width:42px;height:56px;line-height:56px;text-align:center;background-color:{Surface};border:1px solid #E0D8CD;border-bottom:2px solid {Accent};border-radius:10px;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:28px;font-weight:700;color:{Ink};'>{Enc(chars[i].ToString())}</div></td>");
            }
            return $@"<table role='presentation' cellpadding='0' cellspacing='0' border='0' style='margin:18px auto 8px auto;background-color:{Sand};border:1px solid {Line};border-radius:16px;'><tr><td style='padding:22px 22px 18px 22px;'>
<table role='presentation' cellpadding='0' cellspacing='0' border='0' align='center'><tr>{cells}</tr></table>
<div style='text-align:center;padding-top:14px;font-family:{FontStack};font-size:12px;letter-spacing:0.4px;color:{Faint};'>Érvényes <strong style='color:{AccentStrong};'>5 percig</strong></div>
</td></tr></table>";
        }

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