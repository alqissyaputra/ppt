import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import '../env.ts';
import { db } from '../db.ts';

const RUNTIME_JWT_SECRET =
  process.env.JWT_SECRET && process.env.JWT_SECRET.trim().length >= 16
    ? process.env.JWT_SECRET.trim()
    : crypto.randomBytes(32).toString('hex');

export interface AuthUser {
  id: number;
  name: string;
  username?: string | null;
  email: string;
  role: 'admin' | 'user';
  is_active: number;
  email_verified: number;
  avatar_url: string | null;
  bio: string | null;
  has_password?: boolean;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthUser;
  authSource?: 'bearer' | 'cookie';
}

export function signAuthToken(user: { id: number; role: 'admin' | 'user' }): string {
  return jwt.sign({ sub: user.id, role: user.role }, RUNTIME_JWT_SECRET, {
    expiresIn: '7d',
  });
}

function parseCookies(cookieHeader?: string): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) {
      const key = part.slice(0, idx).trim();
      const val = part.slice(idx + 1).trim();
      result[key] = decodeURIComponent(val);
    }
  }
  return result;
}

export function setAuthCookie(res: Response, token: string): void {
  const maxAge = 7 * 24 * 60 * 60;
  res.append(
    'Set-Cookie',
    `galeri_ppt_token=${encodeURIComponent(token)}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=None; Partitioned`
  );
}

export function clearAuthCookie(res: Response): void {
  res.append(
    'Set-Cookie',
    'galeri_ppt_token=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=None; Partitioned'
  );
}

export function extractToken(req: Request): { token: string | null; source: 'bearer' | 'cookie' | null } {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) return { token, source: 'bearer' };
  }
  const cookies = parseCookies(req.headers.cookie);
  if (cookies.galeri_ppt_token) {
    return { token: cookies.galeri_ppt_token, source: 'cookie' };
  }
  return { token: null, source: null };
}

function verifyCsrfForCookieMutation(req: Request): boolean {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return true;
  }
  if (req.headers['x-requested-with'] === 'XMLHttpRequest') {
    return true;
  }
  const origin = req.headers.origin;
  const host = (req.headers['x-forwarded-host'] || req.headers.host || '').toString().split(',')[0].trim();
  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      if (originHost === host) return true;
    } catch {
      return false;
    }
  }
  return false;
}

export function attachOptionalUser(req: AuthenticatedRequest, _res: Response, next: NextFunction): void {
  const { token, source } = extractToken(req);
  if (!token) {
    return next();
  }
  try {
    const payload = jwt.verify(token, RUNTIME_JWT_SECRET) as unknown as { sub: number; role: string };
    const row = db
      .prepare(
        "SELECT id, name, username, email, role, is_active, email_verified, avatar_url, bio, (password_hash LIKE '$2%') as has_password_int FROM users WHERE id = ?"
      )
      .get(payload.sub) as (AuthUser & { has_password_int: number }) | undefined;
    if (row && row.is_active === 1 && row.email_verified === 1) {
      const { has_password_int, ...rest } = row;
      req.user = { ...rest, has_password: Boolean(has_password_int) };
      req.authSource = source || undefined;
    }
  } catch {
    // Token kedaluwarsa atau tidak valid; perlakukan sebagai tamu
  }
  next();
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const { token, source } = extractToken(req);
  if (!token) {
    res.status(401).json({ error: 'Silakan masuk terlebih dahulu untuk mengakses fitur ini.' });
    return;
  }

  if (source === 'cookie' && !verifyCsrfForCookieMutation(req)) {
    res.status(403).json({ error: 'Validasi asal permintaan (CSRF) gagal.' });
    return;
  }

  try {
    const payload = jwt.verify(token, RUNTIME_JWT_SECRET) as unknown as { sub: number; role: string };
    const row = db
      .prepare(
        "SELECT id, name, username, email, role, is_active, email_verified, avatar_url, bio, (password_hash LIKE '$2%') as has_password_int FROM users WHERE id = ?"
      )
      .get(payload.sub) as (AuthUser & { has_password_int: number }) | undefined;
    if (!row) {
      res.status(401).json({ error: 'Sesi pengguna tidak ditemukan.' });
      return;
    }
    if (row.is_active !== 1) {
      res.status(403).json({ error: 'Akun Anda sedang dinonaktifkan oleh administrator.' });
      return;
    }
    if (row.email_verified !== 1) {
      res.status(403).json({ error: 'Email akun Anda belum terverifikasi.' });
      return;
    }
    const { has_password_int, ...rest } = row;
    req.user = { ...rest, has_password: Boolean(has_password_int) };
    req.authSource = source || undefined;
    next();
  } catch {
    res.status(401).json({ error: 'Sesi telah berakhir. Silakan masuk kembali.' });
  }
}

export function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  requireAuth(req, res, () => {
    if (req.user?.role !== 'admin') {
      res.status(403).json({ error: 'Akses ditolak. Hanya administrator yang diizinkan.' });
      return;
    }
    next();
  });
}

/**
 * Middleware Dinamis Menu: Memblokir endpoint apabila menu pengguna terkait dinonaktifkan oleh Admin
 * atau dibatasi hanya untuk peran tertentu.
 */
export function requireActiveMenu(menuKey: string) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    // Admin tetap bisa meninjau sumber daya dari panel admin
    if (req.user?.role === 'admin') {
      return next();
    }
    const menu = db
      .prepare('SELECT is_active, visibility_role, label FROM menus WHERE key = ?')
      .get(menuKey) as { is_active: number; visibility_role: 'guest' | 'user' | 'both'; label: string } | undefined;

    if (menu && menu.is_active === 0) {
      res.status(403).json({
        error: `Halaman "${menu.label}" sedang dinonaktifkan oleh administrator.`,
        code: 'MENU_DISABLED',
      });
      return;
    }

    if (menu) {
      const isLoggedIn = Boolean(req.user);
      if (menu.visibility_role === 'guest' && isLoggedIn) {
        res.status(403).json({
          error: `Halaman "${menu.label}" hanya tersedia untuk pengunjung tamu.`,
          code: 'MENU_ROLE_RESTRICTED',
        });
        return;
      }
      if (menu.visibility_role === 'user' && !isLoggedIn) {
        res.status(401).json({
          error: `Silakan masuk untuk mengakses "${menu.label}".`,
          code: 'AUTH_REQUIRED',
        });
        return;
      }
    }

    next();
  };
}
