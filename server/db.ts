import fs from 'fs';
import path from 'path';
import { DatabaseSync } from 'node:sqlite';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const UPLOADS_DIR = path.resolve(process.cwd(), 'uploads');
const THUMBNAILS_DIR = path.resolve(UPLOADS_DIR, 'thumbnails');
const PREVIEWS_DIR = path.resolve(UPLOADS_DIR, 'previews');

for (const dir of [DATA_DIR, UPLOADS_DIR, THUMBNAILS_DIR, PREVIEWS_DIR]) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

export const PATHS = {
  DATA_DIR,
  UPLOADS_DIR,
  THUMBNAILS_DIR,
  PREVIEWS_DIR,
  DB_FILE: path.resolve(DATA_DIR, 'galeri_ppt.db'),
};

export const db = new DatabaseSync(PATHS.DB_FILE);

// Aktifkan WAL mode dan foreign key constraint untuk integritas relasional
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

export function initSchema(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      username TEXT,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('admin', 'user')),
      is_active INTEGER NOT NULL DEFAULT 1,
      email_verified INTEGER NOT NULL DEFAULT 0,
      email_verified_at TEXT,
      verification_token_hash TEXT,
      verification_token_expires_at TEXT,
      verification_attempts INTEGER NOT NULL DEFAULT 0,
      avatar_url TEXT,
      bio TEXT,
      reset_token_hash TEXT,
      reset_token_expires_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      slug TEXT NOT NULL UNIQUE,
      description TEXT,
      parent_id INTEGER REFERENCES categories(id) ON DELETE RESTRICT,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS presentations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      category_id INTEGER NOT NULL,
      title TEXT NOT NULL,
      slug TEXT NOT NULL UNIQUE,
      description TEXT NOT NULL,
      source_type TEXT NOT NULL DEFAULT 'upload' CHECK (source_type IN ('upload', 'google_slides')),
      external_url TEXT,
      embed_url TEXT,
      file_name TEXT NOT NULL,
      file_path TEXT NOT NULL,
      file_size INTEGER NOT NULL,
      mime_type TEXT NOT NULL,
      thumbnail_path TEXT,
      pdf_preview_path TEXT,
      slides_json TEXT,
      slide_count INTEGER NOT NULL DEFAULT 1,
      visibility TEXT NOT NULL DEFAULT 'public' CHECK (visibility IN ('public', 'private')),
      moderation_status TEXT NOT NULL DEFAULT 'approved' CHECK (moderation_status IN ('approved', 'pending', 'rejected')),
      is_featured INTEGER NOT NULL DEFAULT 0,
      view_count INTEGER NOT NULL DEFAULT 0,
      download_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE RESTRICT
    );

    CREATE TABLE IF NOT EXISTS tags (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      slug TEXT NOT NULL UNIQUE
    );

    CREATE TABLE IF NOT EXISTS presentation_tags (
      presentation_id INTEGER NOT NULL,
      tag_id INTEGER NOT NULL,
      PRIMARY KEY (presentation_id, tag_id),
      FOREIGN KEY (presentation_id) REFERENCES presentations(id) ON DELETE CASCADE,
      FOREIGN KEY (tag_id) REFERENCES tags(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS favorites (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      presentation_id INTEGER NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (user_id, presentation_id),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (presentation_id) REFERENCES presentations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS menus (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      key TEXT NOT NULL UNIQUE,
      label TEXT NOT NULL,
      href TEXT NOT NULL,
      icon TEXT NOT NULL DEFAULT 'FileText',
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      visibility_role TEXT NOT NULL DEFAULT 'both' CHECK (visibility_role IN ('guest', 'user', 'both')),
      is_external INTEGER NOT NULL DEFAULT 0,
      is_system INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS site_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      site_name TEXT NOT NULL DEFAULT 'Galeri PPT',
      site_logo TEXT,
      site_description TEXT NOT NULL DEFAULT 'Platform kurasi dan berbagi slide presentasi PowerPoint profesional.',
      max_upload_mb INTEGER NOT NULL DEFAULT 25,
      allowed_formats TEXT NOT NULL DEFAULT '.ppt,.pptx',
      require_moderation INTEGER NOT NULL DEFAULT 0,
      theme_preset TEXT NOT NULL DEFAULT 'Biru Profesional',
      theme_mode TEXT NOT NULL DEFAULT 'light' CHECK (theme_mode IN ('light', 'dark')),
      color_primary TEXT NOT NULL DEFAULT '#1d4ed8',
      color_secondary TEXT NOT NULL DEFAULT '#334155',
      color_accent TEXT NOT NULL DEFAULT '#0284c7',
      color_background TEXT NOT NULL DEFAULT '#f8fafc',
      color_text TEXT NOT NULL DEFAULT '#0f172a',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS download_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      presentation_id INTEGER NOT NULL,
      user_id INTEGER,
      ip_hash TEXT NOT NULL,
      downloaded_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (presentation_id) REFERENCES presentations(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE INDEX IF NOT EXISTS idx_presentations_category ON presentations(category_id);
    CREATE INDEX IF NOT EXISTS idx_presentations_user ON presentations(user_id);
    CREATE INDEX IF NOT EXISTS idx_presentations_created ON presentations(created_at);
    CREATE INDEX IF NOT EXISTS idx_download_logs_pres ON download_logs(presentation_id);
    CREATE INDEX IF NOT EXISTS idx_download_logs_date ON download_logs(downloaded_at);
  `);

  // Migrasi aman kolom Google Slides untuk database yang sudah ada
  const cols = db.prepare('PRAGMA table_info(presentations)').all() as Array<{ name: string }>;
  const colNames = new Set(cols.map((c) => c.name));
  if (!colNames.has('source_type')) {
    db.exec("ALTER TABLE presentations ADD COLUMN source_type TEXT NOT NULL DEFAULT 'upload'");
  }
  if (!colNames.has('external_url')) {
    db.exec('ALTER TABLE presentations ADD COLUMN external_url TEXT');
  }
  if (!colNames.has('embed_url')) {
    db.exec('ALTER TABLE presentations ADD COLUMN embed_url TEXT');
  }

  // Migrasi aman kolom sub-kategori (parent_id) pada tabel categories
  const catCols = db.prepare('PRAGMA table_info(categories)').all() as Array<{ name: string }>;
  const catColNames = new Set(catCols.map((c) => c.name));
  if (!catColNames.has('parent_id')) {
    db.exec('ALTER TABLE categories ADD COLUMN parent_id INTEGER REFERENCES categories(id) ON DELETE RESTRICT');
  }
  db.exec('CREATE INDEX IF NOT EXISTS idx_categories_parent ON categories(parent_id);');

  // Migrasi aman kolom verifikasi email untuk pengguna yang sudah ada
  const userCols = db.prepare('PRAGMA table_info(users)').all() as Array<{ name: string }>;
  const userColNames = new Set(userCols.map((c) => c.name));
  if (!userColNames.has('email_verified')) {
    db.exec('ALTER TABLE users ADD COLUMN email_verified INTEGER NOT NULL DEFAULT 1');
  }
  if (!userColNames.has('email_verified_at')) {
    db.exec('ALTER TABLE users ADD COLUMN email_verified_at TEXT');
  }
  if (!userColNames.has('verification_token_hash')) {
    db.exec('ALTER TABLE users ADD COLUMN verification_token_hash TEXT');
  }
  if (!userColNames.has('verification_token_expires_at')) {
    db.exec('ALTER TABLE users ADD COLUMN verification_token_expires_at TEXT');
  }
  if (!userColNames.has('verification_attempts')) {
    db.exec('ALTER TABLE users ADD COLUMN verification_attempts INTEGER NOT NULL DEFAULT 0');
  }
  if (!userColNames.has('username')) {
    db.exec('ALTER TABLE users ADD COLUMN username TEXT');
  }
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username ON users(LOWER(username)) WHERE username IS NOT NULL;');
}

export function slugify(text: string): string {
  return text
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/[\s_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
}
