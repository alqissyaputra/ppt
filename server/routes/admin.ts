import fs from 'fs';
import path from 'path';
import { Router } from 'express';
import { db, PATHS, slugify } from '../db.ts';
import { AuthenticatedRequest, requireAdmin } from '../middleware/auth.ts';

const router = Router();
router.use(requireAdmin);

function isValidHexColor(val: string): boolean {
  return /^#[0-9a-fA-F]{6}$/.test(val);
}

function sanitizeMenuHref(href: string, isExternal: boolean): string | null {
  const trimmed = href.trim();
  if (!trimmed) return null;
  if (/^(javascript|data|vbscript):/i.test(trimmed)) return null;
  if (isExternal) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return parsed.toString();
      }
      return null;
    } catch {
      return null;
    }
  }
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) {
    return null;
  }
  return trimmed;
}

// 1. Dashboard Statistik & Grafik 7 Hari Terakhir
router.get('/dashboard', (_req, res) => {
  const summary = db
    .prepare(
      `SELECT
        (SELECT COUNT(*) FROM presentations) as totalPresentations,
        (SELECT COUNT(*) FROM users WHERE email != 'kurator@galerippt.id') as totalUsers,
        (SELECT COALESCE(SUM(download_count), 0) FROM presentations) as totalDownloads,
        (SELECT COUNT(*) FROM presentations WHERE moderation_status = 'pending') as pendingModeration,
        (SELECT COUNT(*) FROM presentations WHERE is_featured = 1) as featuredCount`
    )
    .get();

  const recentUploads = db
    .prepare(
      `SELECT p.id, p.title, p.slug, p.visibility, p.moderation_status, p.download_count, p.view_count, p.created_at,
              u.name as author_name, c.name as category_name
       FROM presentations p
       JOIN users u ON u.id = p.user_id
       JOIN categories c ON c.id = p.category_id
       ORDER BY p.created_at DESC
       LIMIT 6`
    )
    .all();

  const categoryBreakdown = db
    .prepare(
      `SELECT c.name, COUNT(p.id) as count
       FROM categories c
       LEFT JOIN presentations p ON p.category_id = c.id
       GROUP BY c.id
       ORDER BY count DESC, c.sort_order ASC`
    )
    .all();

  // Agregasi aktivitas 7 hari terakhir (upload & unduhan)
  const dailyActivity: Array<{ date: string; label: string; uploads: number; downloads: number }> = [];
  const uploadsByDay = new Map<string, number>();
  const downloadsByDay = new Map<string, number>();

  const uploadRows = db
    .prepare(
      `SELECT substr(created_at, 1, 10) as day, COUNT(*) as count
       FROM presentations
       WHERE created_at >= date('now', '-6 days')
       GROUP BY day`
    )
    .all() as Array<{ day: string; count: number }>;

  const downloadRows = db
    .prepare(
      `SELECT substr(downloaded_at, 1, 10) as day, COUNT(*) as count
       FROM download_logs
       WHERE downloaded_at >= date('now', '-6 days')
       GROUP BY day`
    )
    .all() as Array<{ day: string; count: number }>;

  for (const r of uploadRows) uploadsByDay.set(r.day, r.count);
  for (const r of downloadRows) downloadsByDay.set(r.day, r.count);

  const dayFormatter = new Intl.DateTimeFormat('id-ID', { weekday: 'short' });
  for (let offset = 6; offset >= 0; offset--) {
    const d = new Date();
    d.setDate(d.getDate() - offset);
    const iso = d.toISOString().slice(0, 10);
    dailyActivity.push({
      date: iso,
      label: dayFormatter.format(d),
      uploads: uploadsByDay.get(iso) || 0,
      downloads: downloadsByDay.get(iso) || 0,
    });
  }

  res.json({
    summary,
    recentUploads,
    categoryBreakdown,
    dailyActivity,
  });
});

// 2. Kelola Pengguna
router.get('/users', (req, res) => {
  const q = String(req.query.q || '').trim();
  const where = q ? "WHERE email != 'kurator@galerippt.id' AND (name LIKE ? OR email LIKE ?)" : "WHERE email != 'kurator@galerippt.id'";
  const params = q ? [`%${q}%`, `%${q}%`] : [];

  const users = db
    .prepare(
      `SELECT u.id, u.name, u.email, u.role, u.is_active, u.email_verified, u.created_at,
              (SELECT COUNT(*) FROM presentations p WHERE p.user_id = u.id) as presentation_count
       FROM users u
       ${where}
       ORDER BY u.created_at DESC`
    )
    .all(...params);

  res.json({ users });
});

router.put('/users/:id', (req: AuthenticatedRequest, res) => {
  const targetId = Number(req.params.id);
  const existing = db.prepare('SELECT id, role, is_active, email_verified FROM users WHERE id = ?').get(targetId) as
    | { id: number; role: 'admin' | 'user'; is_active: number; email_verified: number }
    | undefined;

  if (!existing) {
    res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
    return;
  }

  if (targetId === req.user!.id && req.body?.is_active === false) {
    res.status(400).json({ error: 'Anda tidak dapat memblokir akun Anda sendiri.' });
    return;
  }
  if (targetId === req.user!.id && req.body?.role && req.body.role !== 'admin') {
    res.status(400).json({ error: 'Anda tidak dapat menurunkan peran akun Anda sendiri.' });
    return;
  }

  const nextRole = req.body?.role === 'admin' ? 'admin' : req.body?.role === 'user' ? 'user' : existing.role;
  const nextActive =
    typeof req.body?.is_active === 'boolean' ? (req.body.is_active ? 1 : 0) : existing.is_active;
  const nextVerified =
    typeof req.body?.email_verified === 'boolean'
      ? req.body.email_verified
        ? 1
        : 0
      : existing.email_verified;

  db.prepare(
    `UPDATE users
     SET role = ?,
         is_active = ?,
         email_verified = ?,
         email_verified_at = CASE WHEN ? = 1 AND email_verified_at IS NULL THEN datetime('now') ELSE email_verified_at END
     WHERE id = ?`
  ).run(nextRole, nextActive, nextVerified, nextVerified, targetId);
  res.json({ message: 'Data pengguna berhasil diperbarui.' });
});

router.delete('/users/:id', (req: AuthenticatedRequest, res) => {
  const targetId = Number(req.params.id);
  if (targetId === req.user!.id) {
    res.status(400).json({ error: 'Anda tidak dapat menghapus akun yang sedang aktif digunakan.' });
    return;
  }
  const existing = db.prepare('SELECT id FROM users WHERE id = ?').get(targetId);
  if (!existing) {
    res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
    return;
  }
  db.prepare('DELETE FROM users WHERE id = ?').run(targetId);
  res.json({ message: 'Pengguna dan seluruh presentasinya berhasil dihapus.' });
});

// 3. Kelola PPT (lihat semua, moderasi, tandai unggulan, edit, hapus)
router.get('/presentations', (req, res) => {
  const q = String(req.query.q || '').trim();
  const status = String(req.query.status || '').trim();

  const clauses: string[] = [];
  const params: string[] = [];
  if (q) {
    clauses.push('(p.title LIKE ? OR u.name LIKE ?)');
    params.push(`%${q}%`, `%${q}%`);
  }
  if (status && ['approved', 'pending', 'rejected'].includes(status)) {
    clauses.push('p.moderation_status = ?');
    params.push(status);
  }
  const whereSql = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';

  const presentations = db
    .prepare(
      `SELECT p.id, p.title, p.slug, p.description, p.category_id, p.file_name, p.file_size,
              p.thumbnail_path, p.slide_count, p.visibility, p.moderation_status, p.is_featured,
              p.view_count, p.download_count, p.created_at,
              u.name as author_name, c.name as category_name
       FROM presentations p
       JOIN users u ON u.id = p.user_id
       JOIN categories c ON c.id = p.category_id
       ${whereSql}
       ORDER BY p.created_at DESC`
    )
    .all(...params);

  res.json({ presentations });
});

router.put('/presentations/:id', (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM presentations WHERE id = ?').get(id) as
    | Record<string, unknown>
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Presentasi tidak ditemukan.' });
    return;
  }

  const title = typeof req.body?.title === 'string' ? req.body.title.trim() : String(existing.title);
  const description =
    typeof req.body?.description === 'string' ? req.body.description.trim() : String(existing.description);
  const categoryId = req.body?.category_id ? Number(req.body.category_id) : Number(existing.category_id);
  const visibility =
    req.body?.visibility === 'private' || req.body?.visibility === 'public'
      ? req.body.visibility
      : String(existing.visibility);
  const moderationStatus =
    ['approved', 'pending', 'rejected'].includes(String(req.body?.moderation_status))
      ? String(req.body.moderation_status)
      : String(existing.moderation_status);
  const isFeatured =
    typeof req.body?.is_featured === 'boolean'
      ? req.body.is_featured
        ? 1
        : 0
      : Number(existing.is_featured);

  db.prepare(
    `UPDATE presentations
     SET title = ?, description = ?, category_id = ?, visibility = ?,
         moderation_status = ?, is_featured = ?, updated_at = datetime('now')
     WHERE id = ?`
  ).run(title, description, categoryId, visibility, moderationStatus, isFeatured, id);

  res.json({ message: 'Status dan detail presentasi diperbarui.' });
});

router.delete('/presentations/:id', (req, res) => {
  const id = Number(req.params.id);
  const existing = db
    .prepare('SELECT id, file_path, thumbnail_path, pdf_preview_path FROM presentations WHERE id = ?')
    .get(id) as
    | { id: number; file_path: string; thumbnail_path: string | null; pdf_preview_path: string | null }
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Presentasi tidak ditemukan.' });
    return;
  }
  db.prepare('DELETE FROM presentations WHERE id = ?').run(id);

  const diskFile = path.resolve(PATHS.UPLOADS_DIR, path.basename(existing.file_path));
  if (diskFile.startsWith(PATHS.UPLOADS_DIR + path.sep) && fs.existsSync(diskFile)) {
    fs.unlinkSync(diskFile);
  }
  if (existing.thumbnail_path?.startsWith('/api/media/thumbnails/')) {
    const thumbFile = path.resolve(PATHS.THUMBNAILS_DIR, path.basename(existing.thumbnail_path));
    if (thumbFile.startsWith(PATHS.THUMBNAILS_DIR + path.sep) && fs.existsSync(thumbFile)) {
      fs.unlinkSync(thumbFile);
    }
  }
  res.json({ message: 'Presentasi berhasil dihapus permanen.' });
});

// 4. Kelola Kategori
router.get('/categories', (_req, res) => {
  const categories = db
    .prepare(
      `SELECT c.*, COUNT(p.id) as presentation_count
       FROM categories c
       LEFT JOIN presentations p ON p.category_id = c.id
       GROUP BY c.id
       ORDER BY c.sort_order ASC, c.name ASC`
    )
    .all();
  res.json({ categories });
});

router.post('/categories', (req, res) => {
  const name = String(req.body?.name || '').trim();
  const description = String(req.body?.description || '').trim();
  if (name.length < 2 || name.length > 60) {
    res.status(400).json({ error: 'Nama kategori harus antara 2 hingga 60 karakter.' });
    return;
  }
  const slug = slugify(name);
  const dup = db.prepare('SELECT id FROM categories WHERE slug = ? OR LOWER(name) = LOWER(?)').get(slug, name);
  if (dup) {
    res.status(409).json({ error: 'Kategori dengan nama tersebut sudah ada.' });
    return;
  }
  const maxOrder = db.prepare('SELECT COALESCE(MAX(sort_order), 0) as maxOrder FROM categories').get() as {
    maxOrder: number;
  };
  const info = db
    .prepare('INSERT INTO categories (name, slug, description, sort_order) VALUES (?, ?, ?, ?)')
    .run(name, slug, description || null, maxOrder.maxOrder + 1);
  res.status(201).json({ id: Number(info.lastInsertRowid), message: 'Kategori baru ditambahkan.' });
});

router.put('/categories/reorder', (req, res) => {
  const orderedIds = Array.isArray(req.body?.orderedIds) ? req.body.orderedIds.map(Number) : [];
  const stmt = db.prepare('UPDATE categories SET sort_order = ? WHERE id = ?');
  orderedIds.forEach((catId: number, index: number) => {
    stmt.run(index + 1, catId);
  });
  res.json({ message: 'Urutan kategori berhasil disimpan.' });
});

router.put('/categories/:id', (req, res) => {
  const id = Number(req.params.id);
  const name = String(req.body?.name || '').trim();
  const description = String(req.body?.description || '').trim();
  if (name.length < 2) {
    res.status(400).json({ error: 'Nama kategori minimal 2 karakter.' });
    return;
  }
  const slug = slugify(name);
  db.prepare('UPDATE categories SET name = ?, slug = ?, description = ? WHERE id = ?').run(
    name,
    slug,
    description || null,
    id
  );
  res.json({ message: 'Kategori berhasil diperbarui.' });
});

router.delete('/categories/:id', (req, res) => {
  const id = Number(req.params.id);
  const used = db.prepare('SELECT COUNT(*) as count FROM presentations WHERE category_id = ?').get(id) as {
    count: number;
  };
  if (used.count > 0) {
    res.status(400).json({
      error: `Kategori tidak dapat dihapus karena masih digunakan oleh ${used.count} presentasi.`,
    });
    return;
  }
  db.prepare('DELETE FROM categories WHERE id = ?').run(id);
  res.json({ message: 'Kategori berhasil dihapus.' });
});

// 5. Pengaturan Menu Pengguna (Dinamis)
router.get('/menus', (_req, res) => {
  const menus = db.prepare('SELECT * FROM menus ORDER BY sort_order ASC, id ASC').all();
  res.json({ menus });
});

router.post('/menus', (req, res) => {
  const label = String(req.body?.label || '').trim();
  const icon = String(req.body?.icon || 'Link').trim();
  const isExternal = Boolean(req.body?.is_external);
  const rawHref = String(req.body?.href || '');
  const visibilityRole = ['guest', 'user', 'both'].includes(String(req.body?.visibility_role))
    ? String(req.body.visibility_role)
    : 'both';
  const isActive = req.body?.is_active === false ? 0 : 1;

  if (label.length < 2 || label.length > 40) {
    res.status(400).json({ error: 'Label menu harus antara 2 hingga 40 karakter.' });
    return;
  }

  const safeHref = sanitizeMenuHref(rawHref, isExternal);
  if (!safeHref) {
    res.status(400).json({
      error: isExternal
        ? 'URL eksternal harus diawali https:// atau http://'
        : 'Tautan internal harus diawali / (misal: /panduan)',
    });
    return;
  }

  const key = `${slugify(label)}-${Date.now().toString(36).slice(-4)}`;
  const maxOrder = db.prepare('SELECT COALESCE(MAX(sort_order), 0) as maxOrder FROM menus').get() as {
    maxOrder: number;
  };

  db.prepare(
    `INSERT INTO menus (key, label, href, icon, sort_order, is_active, visibility_role, is_external, is_system)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)`
  ).run(key, label, safeHref, icon, maxOrder.maxOrder + 1, isActive, visibilityRole, isExternal ? 1 : 0);

  res.status(201).json({ message: 'Menu baru berhasil ditambahkan.' });
});

router.put('/menus/reorder', (req, res) => {
  const orderedIds = Array.isArray(req.body?.orderedIds) ? req.body.orderedIds.map(Number) : [];
  const stmt = db.prepare('UPDATE menus SET sort_order = ? WHERE id = ?');
  orderedIds.forEach((menuId: number, idx: number) => {
    stmt.run(idx + 1, menuId);
  });
  res.json({ message: 'Urutan menu berhasil diperbarui.' });
});

router.put('/menus/:id', (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM menus WHERE id = ?').get(id) as
    | {
        id: number;
        key: string;
        label: string;
        href: string;
        icon: string;
        is_active: number;
        visibility_role: string;
        is_external: number;
        is_system: number;
      }
    | undefined;

  if (!existing) {
    res.status(404).json({ error: 'Menu tidak ditemukan.' });
    return;
  }

  const label = typeof req.body?.label === 'string' ? req.body.label.trim() : existing.label;
  const icon = typeof req.body?.icon === 'string' ? req.body.icon.trim() : existing.icon;
  const isActive =
    typeof req.body?.is_active === 'boolean' ? (req.body.is_active ? 1 : 0) : existing.is_active;
  const visibilityRole = ['guest', 'user', 'both'].includes(String(req.body?.visibility_role))
    ? String(req.body.visibility_role)
    : existing.visibility_role;
  const isExternal =
    typeof req.body?.is_external === 'boolean' ? req.body.is_external : existing.is_external === 1;

  let nextHref = existing.href;
  if (typeof req.body?.href === 'string' && existing.is_system === 0) {
    const safeHref = sanitizeMenuHref(req.body.href, isExternal);
    if (!safeHref) {
      res.status(400).json({ error: 'Format tautan menu tidak valid.' });
      return;
    }
    nextHref = safeHref;
  }

  if (label.length < 2 || label.length > 40) {
    res.status(400).json({ error: 'Label menu harus antara 2 hingga 40 karakter.' });
    return;
  }

  db.prepare(
    `UPDATE menus
     SET label = ?, icon = ?, href = ?, is_active = ?, visibility_role = ?, is_external = ?
     WHERE id = ?`
  ).run(label, icon, nextHref, isActive, visibilityRole, isExternal ? 1 : 0, id);

  res.json({ message: 'Pengaturan menu berhasil disimpan.' });
});

router.delete('/menus/:id', (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT is_system FROM menus WHERE id = ?').get(id) as
    | { is_system: number }
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Menu tidak ditemukan.' });
    return;
  }
  if (existing.is_system === 1) {
    res.status(400).json({ error: 'Menu bawaan sistem tidak dapat dihapus; gunakan tombol nonaktifkan.' });
    return;
  }
  db.prepare('DELETE FROM menus WHERE id = ?').run(id);
  res.json({ message: 'Menu kustom berhasil dihapus.' });
});

// 6. Pengaturan Umum & Pengaturan Tampilan / Tema
router.get('/settings', (_req, res) => {
  const settings = db.prepare('SELECT * FROM site_settings WHERE id = 1').get();
  res.json({ settings });
});

router.put('/settings', (req, res) => {
  const current = db.prepare('SELECT * FROM site_settings WHERE id = 1').get() as Record<string, unknown>;

  const siteName =
    typeof req.body?.site_name === 'string' ? req.body.site_name.trim().slice(0, 60) : String(current.site_name);
  const siteLogo =
    typeof req.body?.site_logo === 'string' ? req.body.site_logo.trim().slice(0, 500) : (current.site_logo as string | null);
  const siteDescription =
    typeof req.body?.site_description === 'string'
      ? req.body.site_description.trim().slice(0, 300)
      : String(current.site_description);
  const maxUploadMb =
    req.body?.max_upload_mb !== undefined
      ? Math.min(100, Math.max(1, Number(req.body.max_upload_mb) || 25))
      : Number(current.max_upload_mb);
  const allowedFormats =
    typeof req.body?.allowed_formats === 'string'
      ? req.body.allowed_formats
          .split(',')
          .map((f: string) => f.trim().toLowerCase())
          .filter((f: string) => f === '.ppt' || f === '.pptx')
          .join(',') || '.ppt,.pptx'
      : String(current.allowed_formats);
  const requireModeration =
    typeof req.body?.require_moderation === 'boolean'
      ? req.body.require_moderation
        ? 1
        : 0
      : Number(current.require_moderation);

  const themePreset =
    typeof req.body?.theme_preset === 'string' ? req.body.theme_preset.trim() : String(current.theme_preset);
  const themeMode =
    req.body?.theme_mode === 'dark' || req.body?.theme_mode === 'light'
      ? req.body.theme_mode
      : String(current.theme_mode);

  const colorPrimary = isValidHexColor(String(req.body?.color_primary || ''))
    ? String(req.body.color_primary)
    : String(current.color_primary);
  const colorSecondary = isValidHexColor(String(req.body?.color_secondary || ''))
    ? String(req.body.color_secondary)
    : String(current.color_secondary);
  const colorAccent = isValidHexColor(String(req.body?.color_accent || ''))
    ? String(req.body.color_accent)
    : String(current.color_accent);
  const colorBackground = isValidHexColor(String(req.body?.color_background || ''))
    ? String(req.body.color_background)
    : String(current.color_background);
  const colorText = isValidHexColor(String(req.body?.color_text || ''))
    ? String(req.body.color_text)
    : String(current.color_text);

  if (siteLogo && !/^(https?:\/\/|\/)/.test(siteLogo)) {
    res.status(400).json({ error: 'URL logo harus diawali / atau https://' });
    return;
  }

  db.prepare(
    `UPDATE site_settings
     SET site_name = ?, site_logo = ?, site_description = ?,
         max_upload_mb = ?, allowed_formats = ?, require_moderation = ?,
         theme_preset = ?, theme_mode = ?,
         color_primary = ?, color_secondary = ?, color_accent = ?,
         color_background = ?, color_text = ?, updated_at = datetime('now')
     WHERE id = 1`
  ).run(
    siteName || 'Galeri PPT',
    siteLogo || null,
    siteDescription,
    maxUploadMb,
    allowedFormats,
    requireModeration,
    themePreset,
    themeMode,
    colorPrimary,
    colorSecondary,
    colorAccent,
    colorBackground,
    colorText
  );

  const updated = db.prepare('SELECT * FROM site_settings WHERE id = 1').get();
  res.json({ settings: updated, message: 'Pengaturan situs berhasil disimpan dan diterapkan.' });
});

router.post('/settings/reset-theme', (_req, res) => {
  db.prepare(
    `UPDATE site_settings
     SET theme_preset = 'Biru Profesional',
         theme_mode = 'light',
         color_primary = '#1d4ed8',
         color_secondary = '#334155',
         color_accent = '#0284c7',
         color_background = '#f8fafc',
         color_text = '#0f172a',
         updated_at = datetime('now')
     WHERE id = 1`
  ).run();
  const updated = db.prepare('SELECT * FROM site_settings WHERE id = 1').get();
  res.json({ settings: updated, message: 'Tema dikembalikan ke pengaturan default.' });
});

export default router;
