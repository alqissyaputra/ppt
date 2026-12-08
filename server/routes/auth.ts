import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { Request, Router } from 'express';
import bcrypt from 'bcryptjs';
import rateLimit from 'express-rate-limit';
import { db } from '../db.ts';
import { sendVerificationEmail } from '../mailer.ts';
import {
  AuthenticatedRequest,
  clearAuthCookie,
  requireActiveMenu,
  requireAuth,
  setAuthCookie,
  signAuthToken,
} from '../middleware/auth.ts';

function readFirebaseApiKey(): string {
  try {
    const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as { apiKey?: string };
      return String(parsed.apiKey || '').trim();
    }
  } catch {
    // Abaikan jika config tidak tersedia
  }
  return '';
}

const router = Router();

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 25,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Terlalu banyak percobaan autentikasi. Silakan tunggu 15 menit.' },
});

function hasConfiguredAdmin(): boolean {
  const row = db
    .prepare("SELECT COUNT(*) as count FROM users WHERE role = 'admin' AND is_active = 1")
    .get() as { count: number };
  return row.count > 0;
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function isValidUsername(username: string): boolean {
  return /^[a-zA-Z0-9._-]{3,32}$/.test(username);
}

function findUserByIdentifier<T>(columns: string, identifier: string): T | undefined {
  const clean = identifier.trim().toLowerCase();
  if (!clean) return undefined;
  return db
    .prepare(`SELECT ${columns} FROM users WHERE LOWER(email) = ? OR LOWER(username) = ?`)
    .get(clean, clean) as T | undefined;
}

function hashVerificationCode(email: string, code: string): string {
  return crypto.createHash('sha256').update(`${email.toLowerCase()}:${code}`).digest('hex');
}

function resolveAppOrigin(req: Request): string {
  const envUrl = process.env.APP_URL?.trim();
  if (envUrl && envUrl !== 'MY_APP_URL' && /^https?:\/\//i.test(envUrl)) {
    return envUrl.replace(/\/+$/, '');
  }
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim();
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || 'localhost:3000').split(',')[0].trim();
  return `${proto}://${host}`;
}

async function issueEmailVerification(
  userId: number,
  name: string,
  email: string,
  req: Request
): Promise<{ sentViaSmtp: boolean; demoVerificationCode?: string }> {
  const code = String(crypto.randomInt(100000, 1000000));
  const codeHash = hashVerificationCode(email, code);
  const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();

  db.prepare(
    `UPDATE users
     SET verification_token_hash = ?, verification_token_expires_at = ?, verification_attempts = 0
     WHERE id = ?`
  ).run(codeHash, expiresAt, userId);

  const verifyUrl = `${resolveAppOrigin(req)}/?verify_email=${encodeURIComponent(email)}&code=${encodeURIComponent(code)}`;

  let sentViaSmtp = false;
  try {
    const mailResult = await sendVerificationEmail({
      to: email,
      name,
      code,
      verifyUrl,
    });
    sentViaSmtp = mailResult.sentViaSmtp;
  } catch (err) {
    console.error('Gagal mengirim email verifikasi SMTP:', err);
    sentViaSmtp = false;
  }

  return sentViaSmtp ? { sentViaSmtp: true } : { sentViaSmtp: false, demoVerificationCode: code };
}

// Cek sesi aktif saat ini & status setup admin pertama
router.get('/me', (req: AuthenticatedRequest, res) => {
  const adminClaimed = hasConfiguredAdmin();
  if (!req.user) {
    res.json({ user: null, token: null, adminClaimed });
    return;
  }
  const freshToken = signAuthToken({ id: req.user.id, role: req.user.role });
  res.json({ user: req.user, token: freshToken, adminClaimed });
});

// Status aktivasi admin pertama (untuk halaman /admin sebelum .env diset)
router.get('/admin/status', (_req, res) => {
  res.json({
    adminClaimed: hasConfiguredAdmin(),
    envConfigured: Boolean(process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD),
  });
});

// Aktivasi Akun Admin Pertama (terkunci otomatis selamanya begitu 1 admin terdaftar)
router.post('/admin/claim', authLimiter, (req, res) => {
  if (hasConfiguredAdmin()) {
    res.status(403).json({
      error: 'Akun administrator pertama sudah diaktivasi. Silakan masuk melalui form login admin.',
    });
    return;
  }

  const name = String(req.body?.name || '').trim();
  const rawIdentifier = String(req.body?.identifier || req.body?.email || '').trim().toLowerCase();
  const rawUsername = String(req.body?.username || '').trim().toLowerCase();
  const password = String(req.body?.password || '');

  const isEmail = isValidEmail(rawIdentifier);
  const derivedUsername = rawUsername || (!isEmail ? rawIdentifier : rawIdentifier.split('@')[0].replace(/[^a-z0-9._-]/g, '').slice(0, 32));
  const resolvedEmail = isEmail ? rawIdentifier : `${derivedUsername}@akun.lokal`;

  if (name.length < 2 || (!isEmail && !isValidUsername(rawIdentifier)) || password.length < 8) {
    res.status(400).json({
      error: 'Masukkan nama lengkap, username atau email valid, dan kata sandi minimal 8 karakter.',
    });
    return;
  }

  const existing = db
    .prepare('SELECT id FROM users WHERE LOWER(email) = ? OR (username IS NOT NULL AND LOWER(username) = ?)')
    .get(resolvedEmail, derivedUsername);
  if (existing) {
    res.status(409).json({ error: 'Username atau email tersebut sudah digunakan oleh pengguna lain.' });
    return;
  }

  const hash = bcrypt.hashSync(password, 12);
  const result = db
    .prepare(
      `INSERT INTO users (name, username, email, password_hash, role, is_active, email_verified, email_verified_at, bio)
       VALUES (?, ?, ?, ?, 'admin', 1, 1, datetime('now'), 'Administrator utama platform Galeri PPT.')`
    )
    .run(name, isValidUsername(derivedUsername) ? derivedUsername : null, resolvedEmail, hash);

  const user = db
    .prepare(
      'SELECT id, name, username, email, role, is_active, email_verified, avatar_url, bio FROM users WHERE id = ?'
    )
    .get(Number(result.lastInsertRowid)) as {
    id: number;
    name: string;
    username: string | null;
    email: string;
    role: 'admin' | 'user';
    is_active: number;
    email_verified: number;
    avatar_url: string | null;
    bio: string | null;
  };

  const token = signAuthToken({ id: user.id, role: user.role });
  setAuthCookie(res, token);
  res.status(201).json({ user: { ...user, has_password: true }, token });
});

// Daftar akun pengguna baru (bebas menggunakan username atau email apa saja, tidak harus Gmail)
router.post('/register', authLimiter, async (req, res) => {
  const name = String(req.body?.name || '').trim();
  const rawUsername = String(req.body?.username || '').trim().toLowerCase();
  const rawEmail = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');

  if (name.length < 2 || name.length > 80) {
    res.status(400).json({ error: 'Nama lengkap harus antara 2 hingga 80 karakter.' });
    return;
  }
  if (!rawUsername && !rawEmail) {
    res.status(400).json({ error: 'Isi minimal username atau alamat email untuk mendaftar.' });
    return;
  }
  if (rawUsername && !isValidUsername(rawUsername)) {
    res.status(400).json({
      error: 'Username harus 3–32 karakter dan hanya boleh berisi huruf, angka, titik (.), garis bawah (_), atau strip (-).',
    });
    return;
  }
  if (rawEmail && !isValidEmail(rawEmail)) {
    res.status(400).json({ error: 'Format alamat email tidak valid.' });
    return;
  }
  if (password.length < 8) {
    res.status(400).json({ error: 'Kata sandi minimal 8 karakter.' });
    return;
  }

  const finalUsername = rawUsername || null;
  const finalEmail = rawEmail || `${rawUsername}@akun.lokal`;

  if (finalUsername) {
    const dupUsername = db
      .prepare('SELECT id FROM users WHERE LOWER(username) = ? OR LOWER(email) = ?')
      .get(finalUsername, finalUsername);
    if (dupUsername) {
      res.status(409).json({ error: 'Username sudah dipakai. Silakan pilih username lain.' });
      return;
    }
  }

  const existingEmail = db
    .prepare('SELECT id, email_verified, is_active FROM users WHERE LOWER(email) = ?')
    .get(finalEmail) as { id: number; email_verified: number; is_active: number } | undefined;

  if (existingEmail) {
    if (existingEmail.email_verified !== 1 && existingEmail.is_active === 1 && rawEmail) {
      res.status(409).json({
        error:
          'Email sudah terdaftar namun belum diverifikasi. Masukkan kode verifikasi atau minta kirim ulang kode.',
        requiresVerification: true,
        email: finalEmail,
      });
      return;
    }
    res.status(409).json({ error: 'Email atau akun tersebut sudah terdaftar. Silakan masuk atau reset kata sandi.' });
    return;
  }

  const smtpConfigured = Boolean(process.env.SMTP_HOST && process.env.SMTP_USER);
  const shouldRequireSmtpVerify = Boolean(rawEmail && smtpConfigured);
  const passwordHash = bcrypt.hashSync(password, 12);

  const result = db
    .prepare(
      `INSERT INTO users (name, username, email, password_hash, role, is_active, email_verified, email_verified_at)
       VALUES (?, ?, ?, ?, 'user', 1, ?, ${shouldRequireSmtpVerify ? 'NULL' : "datetime('now')"})`
    )
    .run(name, finalUsername, finalEmail, passwordHash, shouldRequireSmtpVerify ? 0 : 1);

  const userId = Number(result.lastInsertRowid);

  if (!shouldRequireSmtpVerify) {
    const newUser = db
      .prepare(
        'SELECT id, name, username, email, role, is_active, email_verified, avatar_url, bio FROM users WHERE id = ?'
      )
      .get(userId) as Record<string, unknown>;
    const token = signAuthToken({ id: userId, role: 'user' });
    setAuthCookie(res, token);
    res.status(201).json({
      requiresVerification: false,
      user: { ...newUser, has_password: true },
      token,
      message: 'Pendaftaran berhasil! Anda sudah langsung masuk ke akun.',
    });
    return;
  }

  const verification = await issueEmailVerification(userId, name, finalEmail, req);
  res.status(201).json({
    requiresVerification: true,
    email: finalEmail,
    sentViaSmtp: verification.sentViaSmtp,
    ...(verification.demoVerificationCode
      ? { demoVerificationCode: verification.demoVerificationCode }
      : {}),
    message: verification.sentViaSmtp
      ? 'Pendaftaran berhasil! Kode verifikasi telah dikirim ke email Anda. Verifikasi email terlebih dahulu sebelum login pertama kali.'
      : 'Pendaftaran berhasil! Verifikasi email Anda menggunakan kode verifikasi sebelum login pertama kali.',
  });
});

// Verifikasi email menggunakan kode 6 digit
router.post('/verify-email', authLimiter, (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const code = String(req.body?.code || '').trim();

  if (!isValidEmail(email) || !/^\d{6}$/.test(code)) {
    res.status(400).json({ error: 'Masukkan alamat email dan kode verifikasi 6 digit yang valid.' });
    return;
  }

  const user = db
    .prepare(
      `SELECT id, is_active, email_verified, verification_token_hash, verification_token_expires_at, verification_attempts
       FROM users WHERE email = ?`
    )
    .get(email) as
    | {
        id: number;
        is_active: number;
        email_verified: number;
        verification_token_hash: string | null;
        verification_token_expires_at: string | null;
        verification_attempts: number;
      }
    | undefined;

  if (!user) {
    res.status(400).json({ error: 'Kode verifikasi tidak valid atau email tidak terdaftar.' });
    return;
  }

  if (user.is_active !== 1) {
    res.status(403).json({ error: 'Akun Anda telah dinonaktifkan oleh administrator.' });
    return;
  }

  if (user.email_verified === 1) {
    res.json({
      verified: true,
      email,
      message: 'Email sudah terverifikasi sebelumnya. Silakan masuk dengan email dan kata sandi Anda.',
    });
    return;
  }

  if (!user.verification_token_hash || !user.verification_token_expires_at) {
    res.status(400).json({ error: 'Belum ada kode verifikasi aktif. Silakan minta kirim ulang kode.' });
    return;
  }

  if (user.verification_attempts >= 5) {
    res.status(429).json({
      error: 'Terlalu banyak percobaan kode yang salah. Silakan minta kode verifikasi baru.',
    });
    return;
  }

  if (new Date(user.verification_token_expires_at).getTime() < Date.now()) {
    res.status(400).json({
      error: 'Kode verifikasi sudah kedaluwarsa. Silakan minta kode verifikasi baru.',
    });
    return;
  }

  const expectedBuf = Buffer.from(user.verification_token_hash, 'hex');
  const providedBuf = Buffer.from(hashVerificationCode(email, code), 'hex');
  const validCode =
    expectedBuf.length === providedBuf.length && crypto.timingSafeEqual(expectedBuf, providedBuf);

  if (!validCode) {
    db.prepare('UPDATE users SET verification_attempts = verification_attempts + 1 WHERE id = ?').run(
      user.id
    );
    res.status(400).json({ error: 'Kode verifikasi salah. Periksa kembali kode Anda.' });
    return;
  }

  db.prepare(
    `UPDATE users
     SET email_verified = 1,
         email_verified_at = datetime('now'),
         verification_token_hash = NULL,
         verification_token_expires_at = NULL,
         verification_attempts = 0
     WHERE id = ?`
  ).run(user.id);

  res.json({
    verified: true,
    email,
    message: 'Email berhasil diverifikasi! Sekarang Anda dapat login untuk pertama kali.',
  });
});

// Kirim ulang kode verifikasi email
router.post('/resend-verification', authLimiter, async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  if (!isValidEmail(email)) {
    res.status(400).json({ error: 'Masukkan alamat email yang valid.' });
    return;
  }

  const user = db
    .prepare('SELECT id, name, email, is_active, email_verified FROM users WHERE email = ?')
    .get(email) as
    | { id: number; name: string; email: string; is_active: number; email_verified: number }
    | undefined;

  if (!user || user.is_active !== 1) {
    res.json({
      message:
        'Jika alamat email terdaftar dan belum diverifikasi, kode verifikasi baru telah diproses.',
    });
    return;
  }

  if (user.email_verified === 1) {
    res.json({
      alreadyVerified: true,
      message: 'Email ini sudah terverifikasi. Silakan langsung masuk ke akun Anda.',
    });
    return;
  }

  const verification = await issueEmailVerification(user.id, user.name, user.email, req);
  res.json({
    sentViaSmtp: verification.sentViaSmtp,
    ...(verification.demoVerificationCode
      ? { demoVerificationCode: verification.demoVerificationCode }
      : {}),
    message: verification.sentViaSmtp
      ? 'Kode verifikasi baru telah dikirim ke alamat email Anda.'
      : 'Kode verifikasi baru telah dibuat (berlaku 30 menit).',
  });
});

// Masuk (Login Pengguna maupun Admin menggunakan Username atau Email apa saja)
router.post('/login', authLimiter, (req, res) => {
  const identifier = String(req.body?.identifier || req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  const requireAdminPortal = Boolean(req.body?.adminPortal);

  if (!identifier || !password) {
    res.status(400).json({ error: 'Username/email dan kata sandi wajib diisi.' });
    return;
  }

  const row = findUserByIdentifier<{
    id: number;
    name: string;
    username: string | null;
    email: string;
    password_hash: string;
    role: 'admin' | 'user';
    is_active: number;
    email_verified: number;
    avatar_url: string | null;
    bio: string | null;
  }>(
    'id, name, username, email, password_hash, role, is_active, email_verified, avatar_url, bio',
    identifier
  );

  const envAdminEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const envAdminPassword = process.env.ADMIN_PASSWORD?.trim();
  const matchesEnvAdmin =
    Boolean(row && envAdminEmail && envAdminPassword && envAdminPassword !== 'MY_ADMIN_PASSWORD') &&
    row!.email.toLowerCase() === envAdminEmail &&
    password === envAdminPassword;

  const matchesDbHash =
    Boolean(row && row.password_hash.startsWith('$2') && bcrypt.compareSync(password, row.password_hash));

  if (!row || (!matchesDbHash && !matchesEnvAdmin)) {
    res.status(401).json({ error: 'Username/email atau kata sandi salah.' });
    return;
  }

  // Sinkronkan hash sandi DB jika login berhasil lewat ADMIN_PASSWORD di environment
  if (matchesEnvAdmin && !matchesDbHash) {
    const syncedHash = bcrypt.hashSync(password, 12);
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(syncedHash, row.id);
  }

  if (row.is_active !== 1) {
    res.status(403).json({ error: 'Akun Anda telah diblokir atau belum aktif.' });
    return;
  }

  if (requireAdminPortal && row.role !== 'admin') {
    res.status(403).json({ error: 'Akun ini tidak memiliki hak akses administrator.' });
    return;
  }

  if (row.email_verified !== 1) {
    res.status(403).json({
      error:
        'Email Anda belum diverifikasi. Silakan verifikasi email terlebih dahulu sebelum login pertama kali.',
      requiresVerification: true,
      email: row.email,
    });
    return;
  }

  const user = {
    id: row.id,
    name: row.name,
    username: row.username,
    email: row.email,
    role: row.role,
    is_active: row.is_active,
    email_verified: row.email_verified,
    avatar_url: row.avatar_url,
    bio: row.bio,
    has_password: true,
  };

  const token = signAuthToken({ id: user.id, role: user.role });
  setAuthCookie(res, token);
  res.json({ user, token });
});

// Tukar Firebase ID Token (Google Sign-In) menjadi sesi Galeri PPT yang terverifikasi di server
router.post('/firebase-session', authLimiter, async (req, res) => {
  const idToken = String(req.body?.idToken || '').trim();
  if (!idToken || idToken.length > 4096) {
    res.status(400).json({ error: 'Token Google tidak valid.' });
    return;
  }

  const firebaseApiKey = readFirebaseApiKey();
  if (!firebaseApiKey) {
    res.status(503).json({ error: 'Konfigurasi Firebase belum tersedia di server.' });
    return;
  }

  try {
    const verifyRes = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseApiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      }
    );

    if (!verifyRes.ok) {
      res.status(401).json({ error: 'Verifikasi akun Google gagal atau kedaluwarsa.' });
      return;
    }

    const verifyJson = (await verifyRes.json()) as {
      users?: Array<{
        localId?: string;
        email?: string;
        emailVerified?: boolean;
        displayName?: string;
        photoUrl?: string;
      }>;
    };

    const fbAccount = verifyJson.users?.[0];
    const email = String(fbAccount?.email || '').trim().toLowerCase();
    if (!fbAccount?.localId || !isValidEmail(email) || fbAccount.emailVerified !== true) {
      res.status(403).json({ error: 'Akun Google harus memiliki email terverifikasi.' });
      return;
    }

    const displayName = String(fbAccount.displayName || email.split('@')[0] || 'Pengguna Google')
      .trim()
      .slice(0, 80);
    const avatarUrl = fbAccount.photoUrl ? String(fbAccount.photoUrl).slice(0, 500) : null;

    const envAdminEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
    const isBootstrappedAdmin =
      email === 'alqissyaputra@gmail.com' || (Boolean(envAdminEmail) && email === envAdminEmail);

    let userRow = db
      .prepare(
        "SELECT id, name, email, role, is_active, email_verified, avatar_url, bio, (password_hash LIKE '$2%') as has_password_int FROM users WHERE email = ?"
      )
      .get(email) as
      | {
          id: number;
          name: string;
          email: string;
          role: 'admin' | 'user';
          is_active: number;
          email_verified: number;
          avatar_url: string | null;
          bio: string | null;
          has_password_int: number;
        }
      | undefined;

    if (!userRow) {
      const insert = db
        .prepare(
          `INSERT INTO users (name, email, password_hash, role, is_active, email_verified, email_verified_at, avatar_url)
           VALUES (?, ?, '!GOOGLE_OAUTH_USER', ?, 1, 1, datetime('now'), ?)`
        )
        .run(displayName, email, isBootstrappedAdmin ? 'admin' : 'user', avatarUrl);

      userRow = db
        .prepare(
          "SELECT id, name, email, role, is_active, email_verified, avatar_url, bio, (password_hash LIKE '$2%') as has_password_int FROM users WHERE id = ?"
        )
        .get(Number(insert.lastInsertRowid)) as typeof userRow;
    } else {
      if (userRow.is_active !== 1) {
        res.status(403).json({ error: 'Akun Anda dinonaktifkan oleh administrator.' });
        return;
      }
      const nextRole = isBootstrappedAdmin ? 'admin' : userRow.role;
      if (
        userRow.email_verified !== 1 ||
        (!userRow.avatar_url && avatarUrl) ||
        userRow.role !== nextRole
      ) {
        db.prepare(
          `UPDATE users
           SET role = ?,
               email_verified = 1,
               email_verified_at = COALESCE(email_verified_at, datetime('now')),
               avatar_url = COALESCE(avatar_url, ?)
           WHERE id = ?`
        ).run(nextRole, avatarUrl, userRow.id);
        userRow = db
          .prepare(
            "SELECT id, name, email, role, is_active, email_verified, avatar_url, bio, (password_hash LIKE '$2%') as has_password_int FROM users WHERE id = ?"
          )
          .get(userRow.id) as typeof userRow;
      }
    }

    if (!userRow) {
      res.status(500).json({ error: 'Gagal menyiapkan sesi pengguna.' });
      return;
    }

    const { has_password_int, ...safeUserFields } = userRow;
    const sanitizedUser = {
      ...safeUserFields,
      has_password: Boolean(has_password_int),
    };

    const token = signAuthToken({ id: sanitizedUser.id, role: sanitizedUser.role });
    setAuthCookie(res, token);
    res.json({ user: sanitizedUser, token });
  } catch (err) {
    console.error('Firebase session exchange failed:', err);
    res.status(502).json({ error: 'Gagal menghubungi layanan verifikasi Google.' });
  }
});

// Keluar (Logout)
router.post('/logout', (_req, res) => {
  clearAuthCookie(res);
  res.json({ message: 'Berhasil keluar dari akun.' });
});

// Permintaan token reset password (berlaku untuk akun username, email non-Gmail, maupun Google)
router.post('/forgot-password', authLimiter, (req, res) => {
  const identifier = String(req.body?.identifier || req.body?.email || '').trim().toLowerCase();
  if (!identifier) {
    res.status(400).json({ error: 'Masukkan username atau email yang terdaftar.' });
    return;
  }

  const user = findUserByIdentifier<{
    id: number;
    password_hash: string;
    is_active: number;
    email_verified: number;
  }>('id, password_hash, is_active, email_verified', identifier);

  if (!user || user.is_active !== 1 || user.password_hash === '!LOCKED_CURATOR_PROFILE') {
    res.json({
      message:
        'Jika akun terdaftar dan aktif, instruksi reset kata sandi telah diproses.',
    });
    return;
  }

  const rawToken = crypto.randomBytes(16).toString('hex');
  const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
  const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();

  db.prepare(
    'UPDATE users SET reset_token_hash = ?, reset_token_expires_at = ? WHERE id = ?'
  ).run(tokenHash, expiresAt, user.id);

  const isLocalPreview = !process.env.SMTP_HOST;
  res.json({
    message:
      'Token pemulihan kata sandi telah dibuat (berlaku 30 menit).',
    ...(isLocalPreview ? { demoResetToken: rawToken } : {}),
  });
});

// Eksekusi reset password dengan token
router.post('/reset-password', authLimiter, (req, res) => {
  const identifier = String(req.body?.identifier || req.body?.email || '').trim().toLowerCase();
  const token = String(req.body?.token || '').trim();
  const newPassword = String(req.body?.newPassword || '');

  if (!identifier || !token || newPassword.length < 8) {
    res.status(400).json({
      error: 'Username/email, token pemulihan, dan kata sandi baru (min. 8 karakter) wajib diisi.',
    });
    return;
  }

  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  const user = findUserByIdentifier<{
    id: number;
    reset_token_hash: string | null;
    reset_token_expires_at: string | null;
  }>('id, reset_token_hash, reset_token_expires_at', identifier);

  if (
    !user ||
    !user.reset_token_hash ||
    user.reset_token_hash !== tokenHash ||
    !user.reset_token_expires_at ||
    new Date(user.reset_token_expires_at).getTime() < Date.now()
  ) {
    res.status(400).json({ error: 'Token pemulihan tidak valid atau sudah kedaluwarsa.' });
    return;
  }

  const newHash = bcrypt.hashSync(newPassword, 12);
  db.prepare(
    `UPDATE users
     SET password_hash = ?, reset_token_hash = NULL, reset_token_expires_at = NULL
     WHERE id = ?`
  ).run(newHash, user.id);

  res.json({ message: 'Kata sandi berhasil diperbarui. Silakan masuk kembali.' });
});

// Perbarui profil pengguna (memerlukan menu 'profil' aktif)
router.put('/profile', requireAuth, requireActiveMenu('profil'), (req: AuthenticatedRequest, res) => {
  const name = String(req.body?.name || '').trim();
  const bio = String(req.body?.bio || '').trim().slice(0, 400);
  const hasUsernameField = req.body && Object.prototype.hasOwnProperty.call(req.body, 'username');
  const rawUsername = String(req.body?.username || '').trim().toLowerCase();
  const currentPassword = String(req.body?.currentPassword || '');
  const newPassword = String(req.body?.newPassword || '');

  if (name.length < 2 || name.length > 80) {
    res.status(400).json({ error: 'Nama harus antara 2 hingga 80 karakter.' });
    return;
  }

  const userId = req.user!.id;

  if (hasUsernameField) {
    if (rawUsername && !isValidUsername(rawUsername)) {
      res.status(400).json({
        error: 'Username harus 3–32 karakter (huruf, angka, titik, garis bawah, atau strip).',
      });
      return;
    }
    if (rawUsername) {
      const dupUsername = db
        .prepare('SELECT id FROM users WHERE (LOWER(username) = ? OR LOWER(email) = ?) AND id != ?')
        .get(rawUsername, rawUsername, userId);
      if (dupUsername) {
        res.status(409).json({ error: 'Username sudah digunakan pengguna lain.' });
        return;
      }
    }
  }

  if (newPassword) {
    if (newPassword.length < 8) {
      res.status(400).json({ error: 'Kata sandi baru minimal 8 karakter.' });
      return;
    }
    const currentRow = db
      .prepare('SELECT email, password_hash FROM users WHERE id = ?')
      .get(userId) as { email: string; password_hash: string };
    const hasLocalPassword = currentRow.password_hash.startsWith('$2');
    const envAdminEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
    const envAdminPassword = process.env.ADMIN_PASSWORD?.trim();
    const matchesEnvAdmin =
      Boolean(envAdminEmail && envAdminPassword && envAdminPassword !== 'MY_ADMIN_PASSWORD') &&
      currentRow.email.toLowerCase() === envAdminEmail &&
      currentPassword === envAdminPassword;

    if (hasLocalPassword && !matchesEnvAdmin && !bcrypt.compareSync(currentPassword, currentRow.password_hash)) {
      res.status(400).json({ error: 'Kata sandi saat ini tidak cocok.' });
      return;
    }
    const newHash = bcrypt.hashSync(newPassword, 12);
    if (hasUsernameField) {
      db.prepare('UPDATE users SET name = ?, username = ?, bio = ?, password_hash = ? WHERE id = ?').run(
        name,
        rawUsername || null,
        bio || null,
        newHash,
        userId
      );
    } else {
      db.prepare('UPDATE users SET name = ?, bio = ?, password_hash = ? WHERE id = ?').run(
        name,
        bio || null,
        newHash,
        userId
      );
    }
  } else {
    if (hasUsernameField) {
      db.prepare('UPDATE users SET name = ?, username = ?, bio = ? WHERE id = ?').run(
        name,
        rawUsername || null,
        bio || null,
        userId
      );
    } else {
      db.prepare('UPDATE users SET name = ?, bio = ? WHERE id = ?').run(name, bio || null, userId);
    }
  }

  const updatedRow = db
    .prepare(
      "SELECT id, name, username, email, role, is_active, email_verified, avatar_url, bio, (password_hash LIKE '$2%') as has_password_int FROM users WHERE id = ?"
    )
    .get(userId) as Record<string, unknown>;
  const { has_password_int, ...rest } = updatedRow;
  res.json({
    user: { ...rest, has_password: Boolean(has_password_int) },
    message: newPassword ? 'Profil dan kata sandi berhasil diperbarui.' : 'Profil berhasil diperbarui.',
  });
});

export default router;
