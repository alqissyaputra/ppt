import fs from 'fs';
import path from 'path';
import bcrypt from 'bcryptjs';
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
  const where = q
    ? "WHERE email != 'kurator@galerippt.id' AND (name LIKE ? OR email LIKE ? OR COALESCE(username, '') LIKE ?)"
    : "WHERE email != 'kurator@galerippt.id'";
  const params = q ? [`%${q}%`, `%${q}%`, `%${q}%`] : [];

  const users = db
    .prepare(
      `SELECT u.id, u.name, u.username, u.email, u.role, u.is_active, u.email_verified, u.created_at,
              (SELECT COUNT(*) FROM presentations p WHERE p.user_id = u.id) as presentation_count
       FROM users u
       ${where}
       ORDER BY u.created_at DESC`
    )
    .all(...params);

  res.json({ users });
});

router.post('/users', (req, res) => {
  const name = String(req.body?.name || '').trim();
  const rawUsername = String(req.body?.username || '').trim().toLowerCase();
  const rawEmail = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  const role = req.body?.role === 'admin' ? 'admin' : 'user';

  if (name.length < 2 || name.length > 80) {
    res.status(400).json({ error: 'Nama lengkap harus antara 2 hingga 80 karakter.' });
    return;
  }
  if (!rawUsername && !rawEmail) {
    res.status(400).json({ error: 'Isi minimal username atau alamat email.' });
    return;
  }
  if (rawUsername && !/^[a-zA-Z0-9._-]{3,32}$/.test(rawUsername)) {
    res.status(400).json({
      error: 'Username harus 3–32 karakter (huruf, angka, titik, garis bawah, atau strip).',
    });
    return;
  }
  if (rawEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)) {
    res.status(400).json({ error: 'Format alamat email tidak valid.' });
    return;
  }
  if (password.length < 8) {
    res.status(400).json({ error: 'Kata sandi minimal 8 karakter.' });
    return;
  }

  const finalEmail = rawEmail || `${rawUsername}@akun.lokal`;
  const finalUsername = rawUsername || null;

  const dup = db
    .prepare(
      'SELECT id FROM users WHERE LOWER(email) = ? OR (username IS NOT NULL AND ? IS NOT NULL AND LOWER(username) = ?)'
    )
    .get(finalEmail, finalUsername, finalUsername || '');
  if (dup) {
    res.status(409).json({ error: 'Username atau email tersebut sudah terdaftar.' });
    return;
  }

  const hash = bcrypt.hashSync(password, 12);
  db.prepare(
    `INSERT INTO users (name, username, email, password_hash, role, is_active, email_verified, email_verified_at)
     VALUES (?, ?, ?, ?, ?, 1, 1, datetime('now'))`
  ).run(name, finalUsername, finalEmail, hash, role);

  res.status(201).json({ message: 'Akun pengguna baru berhasil dibuat dan langsung aktif.' });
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

  const newPassword = typeof req.body?.new_password === 'string' ? req.body.new_password : '';
  if (newPassword) {
    if (newPassword.length < 8) {
      res.status(400).json({ error: 'Kata sandi baru minimal 8 karakter.' });
      return;
    }
    const nextHash = bcrypt.hashSync(newPassword, 12);
    db.prepare(
      `UPDATE users
       SET role = ?,
           is_active = ?,
           email_verified = ?,
           email_verified_at = CASE WHEN ? = 1 AND email_verified_at IS NULL THEN datetime('now') ELSE email_verified_at END,
           password_hash = ?,
           reset_token_hash = NULL,
           reset_token_expires_at = NULL
       WHERE id = ?`
    ).run(nextRole, nextActive, nextVerified, nextVerified, nextHash, targetId);
    res.json({ message: 'Kata sandi dan data pengguna berhasil disinkronkan.' });
    return;
  }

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

// 3. Kelola PPT (lihat semua dengan filter lengkap + data pratinjau, moderasi, tandai unggulan, edit, hapus)
router.get('/presentations', (req, res) => {
  const q = String(req.query.q || '').trim();
  const status = String(req.query.status || '').trim();
  const visibility = String(req.query.visibility || '').trim();
  const sourceType = String(req.query.source_type || '').trim();
  const featured = String(req.query.featured || '').trim();
  const categoryId = Number(req.query.category_id) || 0;
  const dateRange = String(req.query.date_range || '').trim();
  const dateFrom = String(req.query.from || '').trim();
  const dateTo = String(req.query.to || '').trim();
  const sort = String(req.query.sort || 'newest').trim();

  const clauses: string[] = [];
  const params: Array<string | number> = [];

  if (q) {
    clauses.push('(p.title LIKE ? OR p.description LIKE ? OR u.name LIKE ? OR u.email LIKE ? OR c.name LIKE ?)');
    const like = `%${q}%`;
    params.push(like, like, like, like, like);
  }
  if (status && ['approved', 'pending', 'rejected'].includes(status)) {
    clauses.push('p.moderation_status = ?');
    params.push(status);
  }
  if (visibility && ['public', 'private'].includes(visibility)) {
    clauses.push('p.visibility = ?');
    params.push(visibility);
  }
  if (sourceType && ['upload', 'google_slides'].includes(sourceType)) {
    clauses.push('p.source_type = ?');
    params.push(sourceType);
  }
  if (featured === '1') {
    clauses.push('p.is_featured = 1');
  } else if (featured === '0') {
    clauses.push('p.is_featured = 0');
  }
  if (categoryId > 0) {
    clauses.push('(p.category_id = ? OR c.parent_id = ?)');
    params.push(categoryId, categoryId);
  }

  if (dateRange === 'today') {
    clauses.push("date(p.created_at) = date('now')");
  } else if (dateRange === '7d') {
    clauses.push("p.created_at >= datetime('now', '-7 days')");
  } else if (dateRange === '30d') {
    clauses.push("p.created_at >= datetime('now', '-30 days')");
  } else {
    if (/^\d{4}-\d{2}-\d{2}$/.test(dateFrom)) {
      clauses.push('date(p.created_at) >= date(?)');
      params.push(dateFrom);
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(dateTo)) {
      clauses.push('date(p.created_at) <= date(?)');
      params.push(dateTo);
    }
  }

  let orderBy = 'p.created_at DESC';
  if (sort === 'oldest') {
    orderBy = 'p.created_at ASC';
  } else if (sort === 'downloaded') {
    orderBy = 'p.download_count DESC, p.created_at DESC';
  } else if (sort === 'popular') {
    orderBy = 'p.view_count DESC, p.created_at DESC';
  }

  const whereSql = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';

  const rows = db
    .prepare(
      `SELECT p.id, p.user_id, p.title, p.slug, p.description, p.category_id,
              p.source_type, p.external_url, p.embed_url,
              p.file_name, p.file_size, p.thumbnail_path, p.pdf_preview_path,
              p.slides_json, p.slide_count, p.visibility, p.moderation_status, p.is_featured,
              p.view_count, p.download_count, p.created_at, p.updated_at,
              u.name as author_name, u.email as author_email,
              c.name as category_name, c.slug as category_slug,
              pc.name as parent_category_name
       FROM presentations p
       JOIN users u ON u.id = p.user_id
       JOIN categories c ON c.id = p.category_id
       LEFT JOIN categories pc ON pc.id = c.parent_id
       ${whereSql}
       ORDER BY ${orderBy}`
    )
    .all(...params) as Array<Record<string, unknown>>;

  const getTags = db.prepare(`
    SELECT t.id, t.name, t.slug
    FROM tags t
    JOIN presentation_tags pt ON pt.tag_id = t.id
    WHERE pt.presentation_id = ?
  `);

  const presentations = rows.map((row) => {
    let slides = [];
    try {
      slides = row.slides_json ? JSON.parse(String(row.slides_json)) : [];
    } catch {
      slides = [];
    }
    const { slides_json: _omitted, ...rest } = row;
    return {
      ...rest,
      slides,
      tags: getTags.all(Number(row.id)),
    };
  });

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

  const updatedRow = db
    .prepare(
      `SELECT p.id, p.user_id, p.title, p.slug, p.description, p.category_id,
              p.source_type, p.external_url, p.embed_url,
              p.file_name, p.file_size, p.thumbnail_path, p.pdf_preview_path,
              p.slide_count, p.visibility, p.moderation_status, p.is_featured,
              p.view_count, p.download_count, p.created_at, p.updated_at,
              u.name as author_name, u.email as author_email,
              c.name as category_name, c.slug as category_slug,
              pc.name as parent_category_name
       FROM presentations p
       JOIN users u ON u.id = p.user_id
       JOIN categories c ON c.id = p.category_id
       LEFT JOIN categories pc ON pc.id = c.parent_id
       WHERE p.id = ?`
    )
    .get(id) as Record<string, unknown> | undefined;
  const tags = db
    .prepare(
      `SELECT t.id, t.name, t.slug FROM tags t JOIN presentation_tags pt ON pt.tag_id = t.id WHERE pt.presentation_id = ?`
    )
    .all(id);

  res.json({
    presentation: updatedRow ? { ...updatedRow, tags } : null,
    message: 'Status dan detail presentasi diperbarui.',
  });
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

  if (existing.file_path) {
    const diskFile = path.resolve(PATHS.UPLOADS_DIR, path.basename(existing.file_path));
    if (diskFile.startsWith(PATHS.UPLOADS_DIR + path.sep) && fs.existsSync(diskFile)) {
      fs.unlinkSync(diskFile);
    }
  }
  if (existing.thumbnail_path?.startsWith('/api/media/thumbnails/')) {
    const thumbFile = path.resolve(PATHS.THUMBNAILS_DIR, path.basename(existing.thumbnail_path));
    if (thumbFile.startsWith(PATHS.THUMBNAILS_DIR + path.sep) && fs.existsSync(thumbFile)) {
      fs.unlinkSync(thumbFile);
    }
  }
  if (existing.pdf_preview_path?.startsWith('/api/media/previews/')) {
    const pdfFile = path.resolve(PATHS.PREVIEWS_DIR, path.basename(existing.pdf_preview_path));
    if (pdfFile.startsWith(PATHS.PREVIEWS_DIR + path.sep) && fs.existsSync(pdfFile)) {
      fs.unlinkSync(pdfFile);
    }
  }
  res.json({ message: 'Presentasi berhasil dihapus permanen.' });
});

// 4. Kelola Kategori & Sub Kategori
router.get('/categories', (_req, res) => {
  const categories = db
    .prepare(
      `SELECT c.*, pc.name as parent_name,
              COUNT(DISTINCT p.id) as presentation_count,
              (SELECT COUNT(*) FROM categories sub WHERE sub.parent_id = c.id) as subcategory_count
       FROM categories c
       LEFT JOIN categories pc ON pc.id = c.parent_id
       LEFT JOIN presentations p ON p.category_id = c.id
       GROUP BY c.id
       ORDER BY COALESCE(c.parent_id, c.id) ASC, CASE WHEN c.parent_id IS NULL THEN 0 ELSE 1 END ASC, c.sort_order ASC, c.name ASC`
    )
    .all();
  res.json({ categories });
});

router.post('/categories', (req, res) => {
  const name = String(req.body?.name || '').trim();
  const description = String(req.body?.description || '').trim();
  const rawParentId = req.body?.parent_id;
  const parentId =
    rawParentId === null || rawParentId === undefined || rawParentId === '' || Number(rawParentId) <= 0
      ? null
      : Number(rawParentId);

  if (name.length < 2 || name.length > 60) {
    res.status(400).json({ error: 'Nama kategori harus antara 2 hingga 60 karakter.' });
    return;
  }

  if (parentId !== null) {
    const parentRow = db
      .prepare('SELECT id, parent_id FROM categories WHERE id = ?')
      .get(parentId) as { id: number; parent_id: number | null } | undefined;
    if (!parentRow) {
      res.status(400).json({ error: 'Kategori induk yang dipilih tidak ditemukan.' });
      return;
    }
    if (parentRow.parent_id !== null) {
      res.status(400).json({ error: 'Sub kategori hanya dapat dibuat di bawah kategori utama.' });
      return;
    }
  }

  const slug = slugify(name);
  if (!slug) {
    res.status(400).json({ error: 'Nama kategori tidak valid.' });
    return;
  }
  const dup = db
    .prepare('SELECT id FROM categories WHERE slug = ? OR LOWER(name) = LOWER(?)')
    .get(slug, name);
  if (dup) {
    res.status(409).json({ error: 'Kategori atau sub kategori dengan nama tersebut sudah ada.' });
    return;
  }

  const maxOrder = db.prepare('SELECT COALESCE(MAX(sort_order), 0) as maxOrder FROM categories').get() as {
    maxOrder: number;
  };
  const info = db
    .prepare(
      'INSERT INTO categories (name, slug, description, parent_id, sort_order) VALUES (?, ?, ?, ?, ?)'
    )
    .run(name, slug, description || null, parentId, maxOrder.maxOrder + 1);
  const catId = Number(info.lastInsertRowid);
  const createdCategory = db.prepare('SELECT * FROM categories WHERE id = ?').get(catId);
  res.status(201).json({
    id: catId,
    category: createdCategory,
    message: parentId ? 'Sub kategori baru ditambahkan.' : 'Kategori utama baru ditambahkan.',
  });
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
  const existing = db.prepare('SELECT id FROM categories WHERE id = ?').get(id);
  if (!existing) {
    res.status(404).json({ error: 'Kategori tidak ditemukan.' });
    return;
  }

  const name = String(req.body?.name || '').trim();
  const description = String(req.body?.description || '').trim();
  const hasParentField = req.body && Object.prototype.hasOwnProperty.call(req.body, 'parent_id');
  const rawParentId = req.body?.parent_id;
  const parentId =
    !hasParentField || rawParentId === null || rawParentId === undefined || rawParentId === '' || Number(rawParentId) <= 0
      ? null
      : Number(rawParentId);

  if (name.length < 2 || name.length > 60) {
    res.status(400).json({ error: 'Nama kategori harus antara 2 hingga 60 karakter.' });
    return;
  }

  if (parentId !== null) {
    if (parentId === id) {
      res.status(400).json({ error: 'Kategori tidak dapat menjadi induk bagi dirinya sendiri.' });
      return;
    }
    const parentRow = db
      .prepare('SELECT id, parent_id FROM categories WHERE id = ?')
      .get(parentId) as { id: number; parent_id: number | null } | undefined;
    if (!parentRow || parentRow.parent_id !== null) {
      res.status(400).json({ error: 'Kategori induk harus berupa kategori utama yang valid.' });
      return;
    }
    const hasChildren = db
      .prepare('SELECT COUNT(*) as count FROM categories WHERE parent_id = ?')
      .get(id) as { count: number };
    if (hasChildren.count > 0) {
      res.status(400).json({
        error: 'Kategori yang sudah memiliki sub kategori tidak dapat dijadikan sub kategori.',
      });
      return;
    }
  }

  const slug = slugify(name);
  const dup = db
    .prepare('SELECT id FROM categories WHERE (slug = ? OR LOWER(name) = LOWER(?)) AND id != ?')
    .get(slug, name, id);
  if (dup) {
    res.status(409).json({ error: 'Kategori atau sub kategori dengan nama tersebut sudah ada.' });
    return;
  }

  if (hasParentField) {
    db.prepare('UPDATE categories SET name = ?, slug = ?, description = ?, parent_id = ? WHERE id = ?').run(
      name,
      slug,
      description || null,
      parentId,
      id
    );
  } else {
    db.prepare('UPDATE categories SET name = ?, slug = ?, description = ? WHERE id = ?').run(
      name,
      slug,
      description || null,
      id
    );
  }
  const updatedCategory = db.prepare('SELECT * FROM categories WHERE id = ?').get(id);
  res.json({ category: updatedCategory, message: 'Kategori berhasil diperbarui.' });
});

router.delete('/categories/:id', (req, res) => {
  const id = Number(req.params.id);
  const subCount = db
    .prepare('SELECT COUNT(*) as count FROM categories WHERE parent_id = ?')
    .get(id) as { count: number };
  if (subCount.count > 0) {
    res.status(400).json({
      error: `Kategori tidak dapat dihapus karena masih memiliki ${subCount.count} sub kategori di bawahnya.`,
    });
    return;
  }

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

  const menuInsert = db.prepare(
    `INSERT INTO menus (key, label, href, icon, sort_order, is_active, visibility_role, is_external, is_system)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)`
  ).run(key, label, safeHref, icon, maxOrder.maxOrder + 1, isActive, visibilityRole, isExternal ? 1 : 0);

  const createdMenu = db.prepare('SELECT * FROM menus WHERE id = ?').get(Number(menuInsert.lastInsertRowid));
  res.status(201).json({ menu: createdMenu, message: 'Menu baru berhasil ditambahkan.' });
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

  const updatedMenu = db.prepare('SELECT * FROM menus WHERE id = ?').get(id);
  res.json({ menu: updatedMenu, message: 'Pengaturan menu berhasil disimpan.' });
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
