import nodemailer from 'nodemailer';

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function isSmtpConfigured(): boolean {
  return Boolean(process.env.SMTP_HOST?.trim());
}

export async function sendVerificationEmail(params: {
  to: string;
  name: string;
  code: string;
  verifyUrl: string;
}): Promise<{ sentViaSmtp: boolean }> {
  const host = process.env.SMTP_HOST?.trim();
  if (!host) {
    return { sentViaSmtp: false };
  }

  const port = Number(process.env.SMTP_PORT || 587);
  const user = process.env.SMTP_USER?.trim();
  const pass = process.env.SMTP_PASS?.trim();
  const from = process.env.SMTP_FROM?.trim() || user || 'no-reply@galerippt.id';

  const transporter = nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    ...(user && pass ? { auth: { user, pass } } : {}),
  });

  const safeName = escapeHtml(params.name);
  const safeCode = escapeHtml(params.code);
  const safeUrl = escapeHtml(params.verifyUrl);

  await transporter.sendMail({
    from,
    to: params.to,
    subject: 'Verifikasi Email Akun Galeri PPT Anda',
    text: [
      `Halo ${params.name},`,
      '',
      'Terima kasih telah mendaftar di Galeri PPT.',
      'Sebelum login pertama kali, masukkan kode verifikasi berikut (berlaku 30 menit):',
      '',
      `Kode Verifikasi: ${params.code}`,
      '',
      `Atau buka tautan verifikasi berikut: ${params.verifyUrl}`,
      '',
      'Jika Anda tidak merasa mendaftar, abaikan email ini.',
    ].join('\n'),
    html: `
      <div style="font-family: sans-serif; max-width: 520px; margin: 0 auto; color: #0f172a;">
        <h2 style="margin-bottom: 8px;">Verifikasi Email Akun Anda</h2>
        <p>Halo <strong>${safeName}</strong>,</p>
        <p>Terima kasih telah mendaftar di Galeri PPT. Sebelum masuk untuk pertama kali, masukkan kode verifikasi berikut (berlaku selama 30 menit):</p>
        <div style="margin: 20px 0; padding: 16px; background: #f1f5f9; border-radius: 10px; text-align: center; font-size: 28px; font-weight: bold; letter-spacing: 6px; font-family: monospace;">
          ${safeCode}
        </div>
        <p>Atau klik tombol di bawah ini untuk memverifikasi secara langsung:</p>
        <p style="margin: 20px 0;">
          <a href="${safeUrl}" style="display: inline-block; padding: 12px 20px; background: #1d4ed8; color: #ffffff; text-decoration: none; border-radius: 8px; font-weight: 600;">
            Verifikasi Email Sekarang
          </a>
        </p>
        <p style="font-size: 12px; color: #64748b;">Jika Anda tidak merasa membuat akun ini, silakan abaikan email ini.</p>
      </div>
    `,
  });

  return { sentViaSmtp: true };
}
