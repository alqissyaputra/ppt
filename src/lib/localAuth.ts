import type { User } from '../types';

const DB_NAME = 'galeri_ppt_static_accounts';
const STORE_NAME = 'accounts';
const DB_VERSION = 1;

interface LocalAccountRecord {
  id: number;
  name: string;
  username: string | null;
  email: string;
  role: 'admin' | 'user';
  bio: string | null;
  passwordSalt: string;
  passwordHash: string;
  createdAt: string;
}

function normalizeIdentifier(raw: string): string {
  return raw.trim().toLowerCase();
}

function isValidUsername(val: string): boolean {
  return /^[a-zA-Z0-9._-]{3,32}$/.test(val);
}

function isValidEmail(val: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val);
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function hexToBytes(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

async function hashPassword(password: string, saltHex: string): Promise<string> {
  if (!window.crypto?.subtle) {
    throw new Error('Peramban tidak mendukung enkripsi Web Crypto pada konteks ini.');
  }
  const enc = new TextEncoder();
  const keyMaterial = await window.crypto.subtle.importKey(
    'raw',
    enc.encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const saltBytes = hexToBytes(saltHex);
  const bits = await window.crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBytes.buffer as ArrayBuffer,
      iterations: 100000,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  return bytesToHex(new Uint8Array(bits));
}

async function createSaltedHash(password: string): Promise<{ salt: string; hash: string }> {
  const saltBytes = new Uint8Array(16);
  window.crypto.getRandomValues(saltBytes);
  const salt = bytesToHex(saltBytes);
  const hash = await hashPassword(password, salt);
  return { salt, hash };
}

function openLocalDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !window.indexedDB) {
      reject(new Error('Penyimpanan lokal peramban tidak tersedia.'));
      return;
    }
    const req = window.indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Gagal membuka penyimpanan akun lokal.'));
  });
}

async function getAllAccounts(): Promise<LocalAccountRecord[]> {
  const db = await openLocalDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.getAll();
    req.onsuccess = () => resolve((req.result as LocalAccountRecord[]) || []);
    req.onerror = () => reject(req.error || new Error('Gagal membaca data akun lokal.'));
    tx.oncomplete = () => db.close();
  });
}

async function putAccount(record: LocalAccountRecord): Promise<void> {
  const db = await openLocalDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const req = store.put(record);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error || new Error('Gagal menyimpan akun lokal.'));
    tx.oncomplete = () => db.close();
  });
}

function toSafeUser(rec: LocalAccountRecord): User {
  return {
    id: rec.id,
    name: rec.name,
    username: rec.username,
    email: rec.email,
    role: rec.role,
    is_active: 1,
    email_verified: 1,
    avatar_url: null,
    bio: rec.bio,
    has_password: true,
  };
}

function findByIdentifier(
  accounts: LocalAccountRecord[],
  identifier: string
): LocalAccountRecord | undefined {
  const clean = normalizeIdentifier(identifier);
  return accounts.find(
    (a) =>
      a.email.toLowerCase() === clean ||
      (a.username ? a.username.toLowerCase() === clean : false)
  );
}

export async function registerLocalStaticAccount(opts: {
  name: string;
  username: string;
  email: string;
  password: string;
  role?: 'admin' | 'user';
}): Promise<User> {
  const cleanName = opts.name.trim();
  const cleanUsername = opts.username.trim().toLowerCase().replace(/\s+/g, '');
  const cleanEmail = opts.email.trim().toLowerCase();
  const password = opts.password;

  if (cleanName.length < 2 || cleanName.length > 80) {
    throw new Error('Nama lengkap harus antara 2 hingga 80 karakter.');
  }
  if (!cleanUsername && !cleanEmail) {
    throw new Error('Isi minimal username atau alamat email.');
  }
  if (cleanUsername && !isValidUsername(cleanUsername)) {
    throw new Error('Username harus 3–32 karakter (huruf, angka, titik, garis bawah, atau strip).');
  }
  if (cleanEmail && !isValidEmail(cleanEmail)) {
    throw new Error('Format alamat email tidak valid.');
  }
  if (password.length < 8) {
    throw new Error('Kata sandi minimal 8 karakter.');
  }

  const finalEmail = cleanEmail || `${cleanUsername}@akun.lokal`;
  const finalUsername = cleanUsername || null;

  const accounts = await getAllAccounts();
  const dup = accounts.find(
    (a) =>
      a.email.toLowerCase() === finalEmail ||
      (finalUsername && a.username && a.username.toLowerCase() === finalUsername)
  );
  if (dup) {
    throw new Error('Username atau alamat email tersebut sudah terdaftar.');
  }

  const { salt, hash } = await createSaltedHash(password);
  const nextId =
    accounts.reduce((maxId, item) => (item.id > maxId ? item.id : maxId), 1000) + 1;

  const record: LocalAccountRecord = {
    id: nextId,
    name: cleanName,
    username: finalUsername,
    email: finalEmail,
    role: opts.role === 'admin' ? 'admin' : 'user',
    bio: null,
    passwordSalt: salt,
    passwordHash: hash,
    createdAt: new Date().toISOString(),
  };

  await putAccount(record);
  return toSafeUser(record);
}

export async function loginLocalStaticAccount(
  identifier: string,
  password: string,
  requireAdmin = false
): Promise<User> {
  const clean = normalizeIdentifier(identifier);
  if (!clean || !password) {
    throw new Error('Masukkan username/email dan kata sandi.');
  }
  const accounts = await getAllAccounts();
  const found = findByIdentifier(accounts, clean);
  if (!found) {
    throw new Error('Username/email atau kata sandi salah.');
  }
  const computed = await hashPassword(password, found.passwordSalt);
  if (computed !== found.passwordHash) {
    throw new Error('Username/email atau kata sandi salah.');
  }
  if (requireAdmin && found.role !== 'admin') {
    throw new Error('Akun ini tidak memiliki hak akses administrator.');
  }
  return toSafeUser(found);
}

export async function hasLocalStaticAccount(identifier: string): Promise<boolean> {
  const accounts = await getAllAccounts();
  return Boolean(findByIdentifier(accounts, identifier));
}

export async function hasLocalStaticAdmin(): Promise<boolean> {
  const accounts = await getAllAccounts();
  return accounts.some((a) => a.role === 'admin');
}

export async function resetLocalStaticPassword(
  identifier: string,
  newPassword: string
): Promise<void> {
  if (newPassword.length < 8) {
    throw new Error('Kata sandi baru minimal 8 karakter.');
  }
  const accounts = await getAllAccounts();
  const found = findByIdentifier(accounts, identifier);
  if (!found) {
    throw new Error('Akun dengan username atau email tersebut tidak ditemukan.');
  }
  const { salt, hash } = await createSaltedHash(newPassword);
  await putAccount({
    ...found,
    passwordSalt: salt,
    passwordHash: hash,
  });
}

export async function updateLocalStaticProfile(opts: {
  userId: number;
  name: string;
  username?: string;
  bio?: string;
  currentPassword?: string;
  newPassword?: string;
}): Promise<User> {
  const cleanName = opts.name.trim();
  const cleanUsername = (opts.username || '').trim().toLowerCase().replace(/\s+/g, '');
  if (cleanName.length < 2 || cleanName.length > 80) {
    throw new Error('Nama lengkap harus antara 2 hingga 80 karakter.');
  }
  if (cleanUsername && !isValidUsername(cleanUsername)) {
    throw new Error('Username harus 3–32 karakter (huruf, angka, titik, garis bawah, atau strip).');
  }

  const accounts = await getAllAccounts();
  const found = accounts.find((a) => a.id === opts.userId);
  if (!found) {
    throw new Error('Akun lokal tidak ditemukan.');
  }

  if (
    cleanUsername &&
    accounts.some(
      (a) => a.id !== found.id && a.username && a.username.toLowerCase() === cleanUsername
    )
  ) {
    throw new Error('Username tersebut sudah digunakan akun lain.');
  }

  let nextSalt = found.passwordSalt;
  let nextHash = found.passwordHash;
  if (opts.newPassword) {
    if (opts.newPassword.length < 8) {
      throw new Error('Kata sandi baru minimal 8 karakter.');
    }
    if (!opts.currentPassword) {
      throw new Error('Masukkan kata sandi saat ini terlebih dahulu.');
    }
    const checkHash = await hashPassword(opts.currentPassword, found.passwordSalt);
    if (checkHash !== found.passwordHash) {
      throw new Error('Kata sandi saat ini salah.');
    }
    const updated = await createSaltedHash(opts.newPassword);
    nextSalt = updated.salt;
    nextHash = updated.hash;
  }

  const updatedRecord: LocalAccountRecord = {
    ...found,
    name: cleanName,
    username: cleanUsername || null,
    bio: opts.bio ? opts.bio.trim().slice(0, 400) : null,
    passwordSalt: nextSalt,
    passwordHash: nextHash,
  };

  await putAccount(updatedRecord);
  return toSafeUser(updatedRecord);
}
