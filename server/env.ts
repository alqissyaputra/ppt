import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

function isPlaceholder(value?: string): boolean {
  if (!value) return true;
  const trimmed = value.trim();
  return (
    !trimmed ||
    trimmed === 'MY_APP_URL' ||
    trimmed === 'MY_GEMINI_API_KEY' ||
    trimmed === 'MY_ADMIN_PASSWORD'
  );
}

/**
 * Mengisi environment variable bawaan secara otomatis apabila belum diset di .env atau sistem,
 * termasuk menghasilkan & menyimpan JWT_SECRET persisten agar sesi login tidak putus saat restart.
 */
export function bootstrapServerEnv(): void {
  const port = (process.env.PORT || '3000').trim() || '3000';
  process.env.PORT = port;

  if (isPlaceholder(process.env.APP_URL)) {
    process.env.APP_URL = `http://localhost:${port}`;
  } else {
    process.env.APP_URL = process.env.APP_URL!.trim().replace(/\/+$/, '');
  }

  if (!process.env.DATABASE_URL?.trim()) {
    process.env.DATABASE_URL = 'file:./data/galeri_ppt.db';
  }

  if (!process.env.UPLOAD_DRIVER?.trim()) {
    process.env.UPLOAD_DRIVER = 'local';
  }

  if (!process.env.LIBREOFFICE_BIN?.trim()) {
    process.env.LIBREOFFICE_BIN = 'soffice';
  }

  // Pastikan JWT_SECRET selalu tersedia (>= 16 karakter) & persisten di disk
  const currentJwt = process.env.JWT_SECRET?.trim() || '';
  if (currentJwt.length < 16) {
    const dataDir = path.resolve(process.cwd(), 'data');
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    const secretFile = path.resolve(dataDir, '.jwt_secret');
    let persisted = '';
    if (fs.existsSync(secretFile)) {
      persisted = fs.readFileSync(secretFile, 'utf8').trim();
    }
    if (persisted.length < 32) {
      persisted = crypto.randomBytes(32).toString('hex');
      fs.writeFileSync(secretFile, persisted, { mode: 0o600 });
    }
    process.env.JWT_SECRET = persisted;
  }
}

bootstrapServerEnv();
