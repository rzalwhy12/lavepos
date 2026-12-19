import crypto from "node:crypto";
import nodemailer from "nodemailer";

/**
 * Helper server-only untuk generate token verifikasi SHA-256 dan mengirim email
 * melalui Nodemailer (SMTP). Jangan pernah mengimpor file ini di Client Component.
 */

export function generateVerificationToken(): {
  plainToken: string;
  tokenHash: string;
} {
  const plainToken = crypto.randomBytes(32).toString("hex");
  const tokenHash = hashVerificationToken(plainToken);
  return { plainToken, tokenHash };
}

export function hashVerificationToken(plainToken: string): string {
  return crypto
    .createHash("sha256")
    .update(plainToken.trim())
    .digest("hex");
}

function buildVerificationEmailHtml(params: {
  to: string;
  verifyUrl: string;
  expiresMinutes: number;
}): string {
  return `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Verifikasi Email — LavePOS</title>
</head>
<body style="margin:0;padding:0;background-color:#F4F6FA;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#0B1730;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#F4F6FA;padding:40px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:520px;background-color:#FFFFFF;border-radius:24px;overflow:hidden;border:1px solid #E2E8F0;">
          <tr>
            <td align="center" style="background-color:#0B1730;padding:34px 32px 28px 32px;">
              <div style="font-size:24px;font-weight:800;color:#FFFFFF;letter-spacing:-0.4px;">
                Lave<span style="color:#FB923C;">POS</span>
              </div>
              <p style="margin:8px 0 0 0;font-size:11px;font-weight:600;letter-spacing:0.6px;text-transform:uppercase;color:#BCCCE5;">
                Sistem Kasir &amp; Usaha
              </p>
            </td>
          </tr>
          <tr><td style="height:4px;background-color:#F97316;font-size:0;line-height:0;">&nbsp;</td></tr>
          <tr>
            <td style="padding:34px 32px 28px 32px;">
              <span style="display:inline-block;padding:5px 12px;border-radius:999px;background-color:#FFF7ED;border:1px solid #FED7AA;color:#C2410C;font-size:11px;font-weight:700;">
                VERIFIKASI EMAIL
              </span>
              <h1 style="margin:16px 0 10px 0;font-size:22px;font-weight:800;color:#0B1730;">
                Konfirmasi alamat email Anda
              </h1>
              <p style="margin:0 0 16px 0;font-size:14px;line-height:1.65;color:#475569;">
                Halo! Klik tombol di bawah ini untuk memverifikasi email <strong style="color:#0B1730;">${params.to}</strong>.
                Tautan ini berlaku selama <strong>${params.expiresMinutes} menit</strong> dan hanya dapat dipakai satu kali.
              </p>
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:24px 0;">
                <tr>
                  <td align="center">
                    <a href="${params.verifyUrl}" target="_blank" style="display:inline-block;width:100%;box-sizing:border-box;text-align:center;background-color:#F97316;color:#FFFFFF;text-decoration:none;font-size:15px;font-weight:700;padding:14px 24px;border-radius:14px;">
                      Verifikasi Email
                    </a>
                  </td>
                </tr>
              </table>
              <p style="margin:20px 0 6px 0;font-size:12px;color:#64748B;">
                Jika tombol tidak bekerja, salin link berikut ke browser Anda:
              </p>
              <p style="margin:0;word-break:break-all;font-size:11px;color:#1E3A6D;">
                <a href="${params.verifyUrl}" style="color:#1E3A6D;text-decoration:underline;">${params.verifyUrl}</a>
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding:18px 32px 24px 32px;border-top:1px solid #F1F5F9;background-color:#FAFBFE;text-align:center;">
              <p style="margin:0;font-size:11px;color:#94A3B8;">
                Abaikan email ini jika Anda tidak merasa mendaftar akun LavePOS.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export async function sendVerificationEmail(
  to: string,
  verifyUrl: string,
  expiresMinutes = 60
): Promise<{ ok: boolean; error?: string }> {
  const smtpHost = process.env.SMTP_HOST?.trim() || "smtp.gmail.com";
  const smtpPort = Number(process.env.SMTP_PORT || 465);
  const smtpSecure =
    process.env.SMTP_SECURE !== undefined
      ? process.env.SMTP_SECURE === "true"
      : smtpPort === 465;
  const smtpUser = process.env.SMTP_USER?.trim();
  const smtpPass = process.env.SMTP_PASS?.replace(/\s+/g, "");
  const from = process.env.EMAIL_FROM?.trim() || (smtpUser ? `LavePOS <${smtpUser}>` : "");

  if (!smtpUser || !smtpPass || smtpPass === "ISI_APP_PASSWORD_GMAIL_DISINI") {
    return {
      ok: false,
      error:
        "Konfigurasi SMTP Nodemailer belum lengkap. Isi SMTP_USER dan SMTP_PASS (16 karakter App Password Gmail) di .env.local lalu restart server.",
    };
  }

  const text = [
    "Verifikasi Email LavePOS",
    "",
    `Halo! Klik tautan berikut untuk memverifikasi email ${to}:`,
    verifyUrl,
    "",
    `Tautan berlaku selama ${expiresMinutes} menit dan hanya dapat digunakan satu kali.`,
    "Abaikan email ini jika Anda tidak merasa mendaftar akun LavePOS.",
  ].join("\n");

  try {
    const transporter = nodemailer.createTransport({
      host: smtpHost,
      port: smtpPort,
      secure: smtpSecure,
      auth: {
        user: smtpUser,
        pass: smtpPass,
      },
    });

    const info = await transporter.sendMail({
      from,
      to,
      subject: "Verifikasi email LavePOS Anda",
      text,
      html: buildVerificationEmailHtml({ to, verifyUrl, expiresMinutes }),
    });

    console.log("[Nodemailer] sent OK:", info.messageId, "to:", to);
    return { ok: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[Nodemailer] failed:", msg);
    return {
      ok: false,
      error: `Gagal mengirim email melalui SMTP Nodemailer: ${msg}`,
    };
  }
}

export async function sendTeamInvitationEmail(params: {
  to: string;
  businessName: string;
  role: "admin" | "cashier";
  inviteUrl: string;
  displayName?: string | null;
}): Promise<{ ok: boolean; error?: string }> {
  const smtpHost = process.env.SMTP_HOST?.trim() || "smtp.gmail.com";
  const smtpPort = Number(process.env.SMTP_PORT || 465);
  const smtpSecure =
    process.env.SMTP_SECURE !== undefined
      ? process.env.SMTP_SECURE === "true"
      : smtpPort === 465;
  const smtpUser = process.env.SMTP_USER?.trim();
  const smtpPass = process.env.SMTP_PASS?.replace(/\s+/g, "");
  const from =
    process.env.EMAIL_FROM?.trim() ||
    (smtpUser ? `LavePOS <${smtpUser}>` : "");

  if (!smtpUser || !smtpPass || smtpPass === "ISI_APP_PASSWORD_GMAIL_DISINI") {
    return {
      ok: false,
      error:
        "Konfigurasi SMTP Nodemailer belum lengkap. Isi SMTP_USER dan SMTP_PASS di .env.local lalu restart server.",
    };
  }

  const roleLabel = params.role === "admin" ? "Admin" : "Kasir";
  const greetingName = params.displayName?.trim()
    ? `Halo ${params.displayName.trim()},`
    : "Halo,";

  const text = [
    `Undangan Tim — ${params.businessName}`,
    "",
    `${greetingName}`,
    `Anda diundang untuk bergabung ke tim "${params.businessName}" di LavePOS sebagai ${roleLabel}.`,
    "",
    "Klik tautan berikut untuk menerima undangan (berlaku 7 hari):",
    params.inviteUrl,
    "",
    "Abaikan email ini jika Anda tidak mengenal pengirim undangan ini.",
  ].join("\n");

  const html = `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Undangan Tim — ${params.businessName}</title>
</head>
<body style="margin:0;padding:0;background-color:#F4F6FA;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#0B1730;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#F4F6FA;padding:40px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:520px;background-color:#FFFFFF;border-radius:24px;overflow:hidden;border:1px solid #E2E8F0;">
          <tr>
            <td align="center" style="background-color:#0B1730;padding:34px 32px 28px 32px;">
              <div style="font-size:24px;font-weight:800;color:#FFFFFF;letter-spacing:-0.4px;">
                Lave<span style="color:#FB923C;">POS</span>
              </div>
              <p style="margin:8px 0 0 0;font-size:11px;font-weight:600;letter-spacing:0.6px;text-transform:uppercase;color:#BCCCE5;">
                Undangan Tim Usaha
              </p>
            </td>
          </tr>
          <tr><td style="height:4px;background-color:#F97316;font-size:0;line-height:0;">&nbsp;</td></tr>
          <tr>
            <td style="padding:34px 32px 28px 32px;">
              <span style="display:inline-block;padding:5px 12px;border-radius:999px;background-color:#FFF7ED;border:1px solid #FED7AA;color:#C2410C;font-size:11px;font-weight:700;">
                ROLE: ${roleLabel.toUpperCase()}
              </span>
              <h1 style="margin:16px 0 10px 0;font-size:22px;font-weight:800;color:#0B1730;">
                Bergabung ke ${params.businessName}
              </h1>
              <p style="margin:0 0 16px 0;font-size:14px;line-height:1.65;color:#475569;">
                ${greetingName} Anda diundang untuk bergabung ke tim <strong style="color:#0B1730;">${params.businessName}</strong>
                di LavePOS sebagai <strong style="color:#0B1730;">${roleLabel}</strong>.
                Tautan undangan berlaku selama <strong>7 hari</strong>.
              </p>
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:24px 0;">
                <tr>
                  <td align="center">
                    <a href="${params.inviteUrl}" target="_blank" style="display:inline-block;width:100%;box-sizing:border-box;text-align:center;background-color:#F97316;color:#FFFFFF;text-decoration:none;font-size:15px;font-weight:700;padding:14px 24px;border-radius:14px;">
                      Terima Undangan &amp; Masuk
                    </a>
                  </td>
                </tr>
              </table>
              <p style="margin:20px 0 6px 0;font-size:12px;color:#64748B;">
                Jika tombol tidak bekerja, salin link berikut ke browser Anda:
              </p>
              <p style="margin:0;word-break:break-all;font-size:11px;color:#1E3A6D;">
                <a href="${params.inviteUrl}" style="color:#1E3A6D;text-decoration:underline;">${params.inviteUrl}</a>
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding:18px 32px 24px 32px;border-top:1px solid #F1F5F9;background-color:#FAFBFE;text-align:center;">
              <p style="margin:0;font-size:11px;color:#94A3B8;">
                Abaikan email ini jika Anda tidak mengenal pengirim undangan tersebut.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  try {
    const transporter = nodemailer.createTransport({
      host: smtpHost,
      port: smtpPort,
      secure: smtpSecure,
      auth: {
        user: smtpUser,
        pass: smtpPass,
      },
    });

    const info = await transporter.sendMail({
      from,
      to: params.to,
      subject: `Undangan bergabung ke tim ${params.businessName} di LavePOS`,
      text,
      html,
    });

    console.log("[Nodemailer] invite sent OK:", info.messageId, "to:", params.to);
    return { ok: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[Nodemailer] invite failed:", msg);
    return {
      ok: false,
      error: `Gagal mengirim email undangan via Nodemailer: ${msg}`,
    };
  }
}

export async function sendPasswordResetEmail(
  to: string,
  resetUrl: string,
  expiresMinutes = 30
): Promise<{ ok: boolean; error?: string }> {
  const smtpHost = process.env.SMTP_HOST?.trim() || "smtp.gmail.com";
  const smtpPort = Number(process.env.SMTP_PORT || 465);
  const smtpSecure =
    process.env.SMTP_SECURE !== undefined
      ? process.env.SMTP_SECURE === "true"
      : smtpPort === 465;
  const smtpUser = process.env.SMTP_USER?.trim();
  const smtpPass = process.env.SMTP_PASS?.replace(/\s+/g, "");
  const from =
    process.env.EMAIL_FROM?.trim() ||
    (smtpUser ? `LavePOS <${smtpUser}>` : "");

  if (!smtpUser || !smtpPass || smtpPass === "ISI_APP_PASSWORD_GMAIL_DISINI") {
    return {
      ok: false,
      error:
        "Konfigurasi SMTP Nodemailer belum lengkap. Isi SMTP_USER dan SMTP_PASS di .env.local lalu restart server.",
    };
  }

  const text = [
    "Reset Kata Sandi LavePOS",
    "",
    `Halo! Kami menerima permintaan reset kata sandi untuk akun ${to}.`,
    "Klik tautan berikut untuk membuat kata sandi baru:",
    resetUrl,
    "",
    `Tautan ini berlaku selama ${expiresMinutes} menit dan hanya dapat digunakan satu kali.`,
    "Abaikan email ini jika Anda tidak merasa meminta pengaturan ulang kata sandi.",
  ].join("\n");

  const html = `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Reset Kata Sandi — LavePOS</title>
</head>
<body style="margin:0;padding:0;background-color:#F4F6FA;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#0B1730;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#F4F6FA;padding:40px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:520px;background-color:#FFFFFF;border-radius:24px;overflow:hidden;border:1px solid #E2E8F0;">
          <tr>
            <td align="center" style="background-color:#0B1730;padding:34px 32px 28px 32px;">
              <div style="font-size:24px;font-weight:800;color:#FFFFFF;letter-spacing:-0.4px;">
                Lave<span style="color:#FB923C;">POS</span>
              </div>
              <p style="margin:8px 0 0 0;font-size:11px;font-weight:600;letter-spacing:0.6px;text-transform:uppercase;color:#BCCCE5;">
                Keamanan Akun
              </p>
            </td>
          </tr>
          <tr><td style="height:4px;background-color:#F97316;font-size:0;line-height:0;">&nbsp;</td></tr>
          <tr>
            <td style="padding:34px 32px 28px 32px;">
              <span style="display:inline-block;padding:5px 12px;border-radius:999px;background-color:#FFF7ED;border:1px solid #FED7AA;color:#C2410C;font-size:11px;font-weight:700;">
                RESET KATA SANDI
              </span>
              <h1 style="margin:16px 0 10px 0;font-size:22px;font-weight:800;color:#0B1730;">
                Buat kata sandi baru Anda
              </h1>
              <p style="margin:0 0 16px 0;font-size:14px;line-height:1.65;color:#475569;">
                Kami menerima permintaan reset kata sandi untuk akun <strong style="color:#0B1730;">${to}</strong>.
                Klik tombol di bawah ini untuk mengatur kata sandi baru. Tautan berlaku selama <strong>${expiresMinutes} menit</strong>.
              </p>
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:24px 0;">
                <tr>
                  <td align="center">
                    <a href="${resetUrl}" target="_blank" style="display:inline-block;width:100%;box-sizing:border-box;text-align:center;background-color:#F97316;color:#FFFFFF;text-decoration:none;font-size:15px;font-weight:700;padding:14px 24px;border-radius:14px;">
                      Atur Kata Sandi Baru
                    </a>
                  </td>
                </tr>
              </table>
              <p style="margin:20px 0 6px 0;font-size:12px;color:#64748B;">
                Jika tombol tidak bekerja, salin link berikut ke browser Anda:
              </p>
              <p style="margin:0;word-break:break-all;font-size:11px;color:#1E3A6D;">
                <a href="${resetUrl}" style="color:#1E3A6D;text-decoration:underline;">${resetUrl}</a>
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding:18px 32px 24px 32px;border-top:1px solid #F1F5F9;background-color:#FAFBFE;text-align:center;">
              <p style="margin:0;font-size:11px;color:#94A3B8;">
                Jika Anda tidak meminta reset kata sandi, abaikan email ini — kata sandi lama Anda tetap aman.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  try {
    const transporter = nodemailer.createTransport({
      host: smtpHost,
      port: smtpPort,
      secure: smtpSecure,
      auth: {
        user: smtpUser,
        pass: smtpPass,
      },
    });

    const info = await transporter.sendMail({
      from,
      to,
      subject: "Reset kata sandi akun LavePOS Anda",
      text,
      html,
    });

    console.log("[Nodemailer] reset password sent OK:", info.messageId, "to:", to);
    return { ok: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[Nodemailer] reset password failed:", msg);
    return {
      ok: false,
      error: `Gagal mengirim email reset kata sandi via Nodemailer: ${msg}`,
    };
  }
}
