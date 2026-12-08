import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { Router } from 'express';
import multer from 'multer';
import rateLimit from 'express-rate-limit';
import { db, PATHS, slugify } from '../db.ts';
import { AuthenticatedRequest, requireActiveMenu, requireAuth } from '../middleware/auth.ts';
import { generateGoogleSlidesThumbnail, processPresentationFile } from '../pptxParser.ts';

function parseGoogleSlidesUrl(rawUrl: string): {
  isPublished: boolean;
  id: string;
  externalUrl: string;
  embedUrl: string;
  exportUrl: string | null;
} | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:' || parsed.hostname !== 'docs.google.com') {
      return null;
    }
    const pubMatch = parsed.pathname.match(/^\/presentation\/d\/e\/([a-zA-Z0-9_-]{10,160})/);
    if (pubMatch) {
      const pubId = pubMatch[1];
      return {
        isPublished: true,
        id: pubId,
        externalUrl: `https://docs.google.com/presentation/d/e/${pubId}/pub?start=false&loop=false&delayms=3000`,
        embedUrl: `https://docs.google.com/presentation/d/e/${pubId}/pubembed?start=false&loop=false&delayms=3000`,
        exportUrl: null,
      };
    }
    const stdMatch = parsed.pathname.match(/^\/presentation\/d\/([a-zA-Z0-9_-]{10,128})/);
    if (stdMatch) {
      const docId = stdMatch[1];
      return {
        isPublished: false,
        id: docId,
        externalUrl: `https://docs.google.com/presentation/d/${docId}/view`,
        embedUrl: `https://docs.google.com/presentation/d/${docId}/embed?start=false&loop=false&delayms=3000`,
        exportUrl: `https://docs.google.com/presentation/d/${docId}/export/pptx`,
      };
    }
    return null;
  } catch {
    return null;
  }
}

const router = Router();

const uploadLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Batas unggahan sementara tercapai. Coba lagi beberapa menit lagi.' },
});

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, PATHS.UPLOADS_DIR);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const safeExt = ext === '.ppt' || ext === '.pptx' ? ext : '.pptx';
    cb(null, `${crypto.randomUUID()}${safeExt}`);
  },
});

const uploadMiddleware = multer({
  storage,
  limits: { fileSize: 100 * 1024 * 1024 }, // batas keras 100MB, divalidasi ulang terhadap site_settings.max_upload_mb
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const allowedMimes = [
      'application/vnd.ms-powerpoint',
      'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      'application/octet-stream', // beberapa browser mengirim octet-stream untuk .ppt/.pptx
      'application/zip',
    ];
    if ((ext === '.ppt' || ext === '.pptx') && allowedMimes.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Format file tidak didukung. Unggah file .ppt atau .pptx yang valid.'));
    }
  },
});

/**
 * Validasi magic bytes untuk memastikan file benar-benar PPTX (ZIP PK) atau PPT (OLE2 D0 CF 11 E0)
 */
function hasValidOfficeSignature(filePath: string, ext: string): boolean {
  try {
    const fd = fs.openSync(filePath, 'r');
    const buf = Buffer.alloc(4);
    fs.readSync(fd, buf, 0, 4, 0);
    fs.closeSync(fd);
    if (ext === '.pptx') {
      return buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04;
    }
    if (ext === '.ppt') {
      return buf[0] === 0xd0 && buf[1] === 0xcf && buf[2] === 0x11 && buf[3] === 0xe0;
    }
    return false;
  } catch {
    return false;
  }
}

function attachPresentationExtras(rows: Array<Record<string, unknown>>, currentUserId?: number) {
  if (rows.length === 0) return [];
  const getTags = db.prepare(`
    SELECT t.id, t.name, t.slug
    FROM tags t
    JOIN presentation_tags pt ON pt.tag_id = t.id
    WHERE pt.presentation_id = ?
  `);
  const checkFav = db.prepare(
    'SELECT 1 FROM favorites WHERE user_id = ? AND presentation_id = ?'
  );

  return rows.map((row) => {
    const id = Number(row.id);
    const tags = getTags.all(id);
    const is_favorited = currentUserId ? Boolean(checkFav.get(currentUserId, id)) : false;
    return {
      ...row,
      tags,
      is_favorited,
    };
  });
}

function getPresentationDto(id: number, currentUserId?: number) {
  const row = db
    .prepare(
      `SELECT p.*, u.name as author_name, u.bio as author_bio,
              c.name as category_name, c.slug as category_slug,
              pc.name as parent_category_name, pc.slug as parent_category_slug
       FROM presentations p
       JOIN users u ON u.id = p.user_id
       JOIN categories c ON c.id = p.category_id
       LEFT JOIN categories pc ON pc.id = c.parent_id
       WHERE p.id = ?`
    )
    .get(id) as Record<string, unknown> | undefined;
  if (!row) return null;
  const [enriched] = attachPresentationExtras([row], currentUserId);
  let slides = [];
  try {
    slides = row.slides_json ? JSON.parse(String(row.slides_json)) : [];
  } catch {
    slides = [];
  }
  const { slides_json: _omitted, ...rest } = enriched as Record<string, unknown>;
  return {
    ...rest,
    slides,
  };
}

// Daftar presentasi publik untuk Galeri PPT (dengan pencarian, filter kategori/tag, urutan, paginasi)
router.get('/', requireActiveMenu('galeri'), (req: AuthenticatedRequest, res) => {
  const search = String(req.query.q || '').trim();
  const categorySlug = String(req.query.category || '').trim();
  const tagSlug = String(req.query.tag || '').trim();
  const sort = String(req.query.sort || 'newest');
  const featuredOnly = req.query.featured === '1';
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(24, Math.max(1, Number(req.query.limit) || 9));
  const offset = (page - 1) * limit;

  const whereClauses: string[] = [
    "p.visibility = 'public'",
    "p.moderation_status = 'approved'",
  ];
  const params: Array<string | number> = [];

  if (search) {
    whereClauses.push(
      '(p.title LIKE ? OR p.description LIKE ? OR u.name LIKE ? OR EXISTS (SELECT 1 FROM presentation_tags pt JOIN tags t ON t.id = pt.tag_id WHERE pt.presentation_id = p.id AND t.name LIKE ?))'
    );
    const like = `%${search}%`;
    params.push(like, like, like, like);
  }

  if (categorySlug && categorySlug !== 'semua') {
    whereClauses.push(
      '(c.slug = ? OR c.parent_id = (SELECT id FROM categories WHERE slug = ?))'
    );
    params.push(categorySlug, categorySlug);
  }

  if (tagSlug) {
    whereClauses.push(
      'EXISTS (SELECT 1 FROM presentation_tags pt JOIN tags t ON t.id = pt.tag_id WHERE pt.presentation_id = p.id AND t.slug = ?)'
    );
    params.push(tagSlug);
  }

  if (featuredOnly) {
    whereClauses.push('p.is_featured = 1');
  }

  const whereSql = whereClauses.join(' AND ');

  let orderBy = 'p.is_featured DESC, p.created_at DESC';
  if (sort === 'popular') {
    orderBy = 'p.view_count DESC, p.created_at DESC';
  } else if (sort === 'downloaded') {
    orderBy = 'p.download_count DESC, p.created_at DESC';
  } else if (sort === 'newest') {
    orderBy = 'p.created_at DESC';
  }

  const countRow = db
    .prepare(
      `SELECT COUNT(*) as total
       FROM presentations p
       JOIN users u ON u.id = p.user_id
       JOIN categories c ON c.id = p.category_id
       WHERE ${whereSql}`
    )
    .get(...params) as { total: number };

  const items = db
    .prepare(
      `SELECT p.id, p.user_id, p.category_id, p.title, p.slug, p.description,
              p.source_type, p.external_url, p.embed_url,
              p.file_name, p.file_size, p.thumbnail_path, p.slide_count,
              p.visibility, p.moderation_status, p.is_featured,
              p.view_count, p.download_count, p.created_at, p.updated_at,
              u.name as author_name, c.name as category_name, c.slug as category_slug,
              pc.name as parent_category_name, pc.slug as parent_category_slug
       FROM presentations p
       JOIN users u ON u.id = p.user_id
       JOIN categories c ON c.id = p.category_id
       LEFT JOIN categories pc ON pc.id = c.parent_id
       WHERE ${whereSql}
       ORDER BY ${orderBy}
       LIMIT ? OFFSET ?`
    )
    .all(...params, limit, offset) as Array<Record<string, unknown>>;

  res.json({
    items: attachPresentationExtras(items, req.user?.id),
    pagination: {
      page,
      limit,
      total: countRow.total,
      totalPages: Math.max(1, Math.ceil(countRow.total / limit)),
    },
  });
});

// Daftar presentasi milik pengguna yang sedang login ("PPT Saya")
router.get('/mine', requireAuth, requireActiveMenu('ppt-saya'), (req: AuthenticatedRequest, res) => {
  const items = db
    .prepare(
      `SELECT p.id, p.user_id, p.category_id, p.title, p.slug, p.description,
              p.source_type, p.external_url, p.embed_url,
              p.file_name, p.file_size, p.thumbnail_path, p.slide_count,
              p.visibility, p.moderation_status, p.is_featured,
              p.view_count, p.download_count, p.created_at, p.updated_at,
              u.name as author_name, c.name as category_name, c.slug as category_slug
       FROM presentations p
       JOIN users u ON u.id = p.user_id
       JOIN categories c ON c.id = p.category_id
       WHERE p.user_id = ?
       ORDER BY p.created_at DESC`
    )
    .all(req.user!.id) as Array<Record<string, unknown>>;

  res.json({ items: attachPresentationExtras(items, req.user!.id) });
});

// Daftar favorit pengguna ("Favorit")
router.get('/favorites/list', requireAuth, requireActiveMenu('favorit'), (req: AuthenticatedRequest, res) => {
  const items = db
    .prepare(
      `SELECT p.id, p.user_id, p.category_id, p.title, p.slug, p.description,
              p.source_type, p.external_url, p.embed_url,
              p.file_name, p.file_size, p.thumbnail_path, p.slide_count,
              p.visibility, p.moderation_status, p.is_featured,
              p.view_count, p.download_count, p.created_at, p.updated_at,
              u.name as author_name, c.name as category_name, c.slug as category_slug
       FROM favorites f
       JOIN presentations p ON p.id = f.presentation_id
       JOIN users u ON u.id = p.user_id
       JOIN categories c ON c.id = p.category_id
       WHERE f.user_id = ?
         AND ((p.visibility = 'public' AND p.moderation_status = 'approved') OR p.user_id = ?)
       ORDER BY f.created_at DESC`
    )
    .all(req.user!.id, req.user!.id) as Array<Record<string, unknown>>;

  res.json({ items: attachPresentationExtras(items, req.user!.id) });
});

// Detail presentasi tunggal + slide JSON + hitung view
router.get('/:idOrSlug', (req: AuthenticatedRequest, res) => {
  const param = String(req.params.idOrSlug || '');
  const isNumeric = /^\d+$/.test(param);

  const item = db
    .prepare(
      `SELECT p.*, u.name as author_name, u.bio as author_bio,
              c.name as category_name, c.slug as category_slug
       FROM presentations p
       JOIN users u ON u.id = p.user_id
       JOIN categories c ON c.id = p.category_id
       WHERE ${isNumeric ? 'p.id = ?' : 'p.slug = ?'}`
    )
    .get(isNumeric ? Number(param) : param) as Record<string, unknown> | undefined;

  if (!item) {
    res.status(404).json({ error: 'Presentasi tidak ditemukan.' });
    return;
  }

  const isOwner = req.user?.id === Number(item.user_id);
  const isAdmin = req.user?.role === 'admin';
  const isPublicApproved =
    item.visibility === 'public' && item.moderation_status === 'approved';

  if (!isPublicApproved && !isOwner && !isAdmin) {
    res.status(403).json({ error: 'Anda tidak memiliki izin untuk melihat presentasi ini.' });
    return;
  }

  db.prepare('UPDATE presentations SET view_count = view_count + 1 WHERE id = ?').run(Number(item.id));
  item.view_count = Number(item.view_count) + 1;

  const [enriched] = attachPresentationExtras([item], req.user?.id);
  let slides = [];
  try {
    slides = item.slides_json ? JSON.parse(String(item.slides_json)) : [];
  } catch {
    slides = [];
  }

  res.json({
    presentation: {
      ...enriched,
      slides,
    },
  });
});

// Tambah presentasi baru (upload .ppt/.pptx atau tautan Google Slides)
router.post(
  '/',
  uploadLimiter,
  requireAuth,
  requireActiveMenu('upload'),
  (req: AuthenticatedRequest, res) => {
    const contentType = req.headers['content-type'] || '';

    // Jalur 1: Pengajuan tautan Google Slides (application/json)
    if (contentType.includes('application/json')) {
      const rawUrl = String(req.body?.google_slides_url || '').trim();
      const parsedSlides = parseGoogleSlidesUrl(rawUrl);
      if (!parsedSlides) {
        res.status(400).json({
          error:
            'Tautan Google Slides tidak valid. Gunakan link dari https://docs.google.com/presentation/d/...',
        });
        return;
      }

      const title = String(req.body?.title || '').trim();
      const description = String(req.body?.description || '').trim();
      const categoryId = Number(req.body?.category_id);
      const visibility = req.body?.visibility === 'private' ? 'private' : 'public';
      const rawTags = String(req.body?.tags || '');

      if (title.length < 3 || title.length > 150) {
        res.status(400).json({ error: 'Judul presentasi harus antara 3 hingga 150 karakter.' });
        return;
      }
      if (description.length < 10) {
        res.status(400).json({ error: 'Deskripsi minimal 10 karakter.' });
        return;
      }
      if (!db.prepare('SELECT id FROM categories WHERE id = ?').get(categoryId)) {
        res.status(400).json({ error: 'Kategori yang dipilih tidak valid.' });
        return;
      }

      const settings = db
        .prepare('SELECT require_moderation FROM site_settings WHERE id = 1')
        .get() as { require_moderation: number };

      const baseSlug = slugify(title) || 'google-slides';
      const uniqueSlug = `${baseSlug}-${crypto.randomBytes(3).toString('hex')}`;
      const moderationStatus =
        settings.require_moderation === 1 && req.user!.role !== 'admin' ? 'pending' : 'approved';
      const thumbPath = generateGoogleSlidesThumbnail(uniqueSlug, title);

      const rawSlides = Array.isArray(req.body?.slides) ? req.body.slides : [];
      const safeSlides = rawSlides
        .slice(0, 150)
        .map((s: Record<string, unknown>, idx: number) => ({
          index: idx + 1,
          title: String(s?.title || `Slide ${idx + 1}`).trim().slice(0, 140),
          body: Array.isArray(s?.body)
            ? s.body
                .slice(0, 10)
                .map((b: unknown) => String(b || '').trim().slice(0, 300))
                .filter(Boolean)
            : [],
        }));
      const slideCount = Math.max(1, safeSlides.length || Number(req.body?.slide_count) || 1);

      const insertRes = db
        .prepare(
          `INSERT INTO presentations (
            user_id, category_id, title, slug, description,
            source_type, external_url, embed_url,
            file_name, file_path, file_size, mime_type,
            thumbnail_path, slides_json, slide_count,
            visibility, moderation_status
          ) VALUES (?, ?, ?, ?, ?, 'google_slides', ?, ?, 'Google Slides', '', 0, 'application/vnd.google-apps.presentation', ?, ?, ?, ?, ?)`
        )
        .run(
          req.user!.id,
          categoryId,
          title,
          uniqueSlug,
          description,
          parsedSlides.externalUrl,
          parsedSlides.embedUrl,
          thumbPath,
          JSON.stringify(safeSlides),
          slideCount,
          visibility,
          moderationStatus
        );

      const presId = Number(insertRes.lastInsertRowid);
      const tagList = rawTags
        .split(',')
        .map((t: string) => t.trim())
        .filter((t: string) => t.length >= 2 && t.length <= 32)
        .slice(0, 8);

      const insertTag = db.prepare('INSERT OR IGNORE INTO tags (name, slug) VALUES (?, ?)');
      const getTag = db.prepare('SELECT id FROM tags WHERE slug = ?');
      const linkTag = db.prepare(
        'INSERT OR IGNORE INTO presentation_tags (presentation_id, tag_id) VALUES (?, ?)'
      );
      for (const tagName of tagList) {
        const tSlug = slugify(tagName);
        if (!tSlug) continue;
        insertTag.run(tagName, tSlug);
        const tagRow = getTag.get(tSlug) as { id: number };
        linkTag.run(presId, tagRow.id);
      }

      const createdDto = getPresentationDto(presId, req.user!.id);
      res.status(201).json({
        id: presId,
        slug: uniqueSlug,
        moderation_status: moderationStatus,
        presentation: createdDto,
        message:
          moderationStatus === 'pending'
            ? 'Tautan Google Slides berhasil ditambahkan dan menunggu persetujuan admin.'
            : 'Pratinjau Google Slides berhasil ditambahkan ke Galeri PPT.',
      });
      return;
    }

    // Jalur 2: Unggah berkas .ppt / .pptx (multipart/form-data)
    uploadMiddleware.single('file')(req, res, async (uploadErr) => {
      if (uploadErr) {
        res.status(400).json({ error: uploadErr.message || 'Gagal mengunggah file.' });
        return;
      }

      const file = req.file;
      if (!file) {
        res.status(400).json({ error: 'File presentasi (.ppt atau .pptx) wajib dilampirkan.' });
        return;
      }

      const cleanupFile = () => {
        if (fs.existsSync(file.path)) {
          fs.unlinkSync(file.path);
        }
      };

      try {
        const settings = db
          .prepare('SELECT max_upload_mb, allowed_formats, require_moderation FROM site_settings WHERE id = 1')
          .get() as { max_upload_mb: number; allowed_formats: string; require_moderation: number };

        const ext = path.extname(file.originalname).toLowerCase();
        const allowedExts = settings.allowed_formats
          .split(',')
          .map((s) => s.trim().toLowerCase())
          .filter(Boolean);

        if (!allowedExts.includes(ext)) {
          cleanupFile();
          res.status(400).json({
            error: `Format ${ext} tidak diizinkan. Format yang didukung: ${settings.allowed_formats}`,
          });
          return;
        }

        const maxBytes = settings.max_upload_mb * 1024 * 1024;
        if (file.size > maxBytes) {
          cleanupFile();
          res.status(400).json({
            error: `Ukuran file melebihi batas maksimum ${settings.max_upload_mb} MB.`,
          });
          return;
        }

        if (!hasValidOfficeSignature(file.path, ext)) {
          cleanupFile();
          res.status(400).json({
            error: 'File gagal validasi tanda tangan biner PowerPoint yang valid.',
          });
          return;
        }

        const title = String(req.body?.title || '').trim();
        const description = String(req.body?.description || '').trim();
        const categoryId = Number(req.body?.category_id);
        const visibility = req.body?.visibility === 'private' ? 'private' : 'public';
        const rawTags = String(req.body?.tags || '');

        if (title.length < 3 || title.length > 150) {
          cleanupFile();
          res.status(400).json({ error: 'Judul presentasi harus antara 3 hingga 150 karakter.' });
          return;
        }
        if (description.length < 10) {
          cleanupFile();
          res.status(400).json({ error: 'Deskripsi minimal 10 karakter.' });
          return;
        }

        const catExists = db.prepare('SELECT id FROM categories WHERE id = ?').get(categoryId);
        if (!catExists) {
          cleanupFile();
          res.status(400).json({ error: 'Kategori yang dipilih tidak valid.' });
          return;
        }

        const baseName = path.basename(file.filename, ext);
        const extracted = await processPresentationFile(file.path, title, baseName);

        const baseSlug = slugify(title) || 'presentasi';
        const uniqueSlug = `${baseSlug}-${crypto.randomBytes(3).toString('hex')}`;
        const moderationStatus =
          settings.require_moderation === 1 && req.user!.role !== 'admin' ? 'pending' : 'approved';

        const insertRes = db
          .prepare(
            `INSERT INTO presentations (
              user_id, category_id, title, slug, description,
              file_name, file_path, file_size, mime_type,
              thumbnail_path, pdf_preview_path, slides_json, slide_count,
              visibility, moderation_status
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            req.user!.id,
            categoryId,
            title,
            uniqueSlug,
            description,
            file.originalname,
            file.filename,
            file.size,
            file.mimetype,
            extracted.thumbnailPath,
            extracted.pdfPreviewPath,
            JSON.stringify(extracted.slides),
            extracted.slideCount,
            visibility,
            moderationStatus
          );

        const presId = Number(insertRes.lastInsertRowid);

        // Simpan tag terkait
        const tagList = rawTags
          .split(',')
          .map((t) => t.trim())
          .filter((t) => t.length >= 2 && t.length <= 32)
          .slice(0, 8);

        const insertTag = db.prepare('INSERT OR IGNORE INTO tags (name, slug) VALUES (?, ?)');
        const getTag = db.prepare('SELECT id FROM tags WHERE slug = ?');
        const linkTag = db.prepare(
          'INSERT OR IGNORE INTO presentation_tags (presentation_id, tag_id) VALUES (?, ?)'
        );

        for (const tagName of tagList) {
          const tSlug = slugify(tagName);
          if (!tSlug) continue;
          insertTag.run(tagName, tSlug);
          const tagRow = getTag.get(tSlug) as { id: number };
          linkTag.run(presId, tagRow.id);
        }

        const createdDto = getPresentationDto(presId, req.user!.id);
        res.status(201).json({
          id: presId,
          slug: uniqueSlug,
          moderation_status: moderationStatus,
          presentation: createdDto,
          message:
            moderationStatus === 'pending'
              ? 'Presentasi berhasil diunggah dan sedang menunggu persetujuan admin.'
              : 'Presentasi berhasil diunggah ke Galeri PPT.',
        });
      } catch (err) {
        cleanupFile();
        console.error('Upload error:', err);
        res.status(500).json({ error: 'Terjadi kesalahan saat memproses file presentasi.' });
      }
    });
  }
);

// Edit metadata presentasi milik sendiri (atau oleh admin)
router.put('/:id', requireAuth, (req: AuthenticatedRequest, res) => {
  const id = Number(req.params.id);
  const existing = db
    .prepare('SELECT id, user_id, source_type FROM presentations WHERE id = ?')
    .get(id) as { id: number; user_id: number; source_type: 'upload' | 'google_slides' } | undefined;

  if (!existing) {
    res.status(404).json({ error: 'Presentasi tidak ditemukan.' });
    return;
  }

  if (existing.user_id !== req.user!.id && req.user!.role !== 'admin') {
    res.status(403).json({ error: 'Anda hanya dapat mengubah presentasi milik sendiri.' });
    return;
  }

  const title = String(req.body?.title || '').trim();
  const description = String(req.body?.description || '').trim();
  const categoryId = Number(req.body?.category_id);
  const visibility = req.body?.visibility === 'private' ? 'private' : 'public';
  const rawTags: string | null = typeof req.body?.tags === 'string' ? String(req.body.tags) : null;
  const rawGoogleUrl = typeof req.body?.google_slides_url === 'string' ? req.body.google_slides_url.trim() : '';

  if (title.length < 3 || description.length < 10 || !db.prepare('SELECT id FROM categories WHERE id = ?').get(categoryId)) {
    res.status(400).json({ error: 'Judul, deskripsi, dan kategori harus valid.' });
    return;
  }

  if (existing.source_type === 'google_slides' && rawGoogleUrl) {
    const parsedSlides = parseGoogleSlidesUrl(rawGoogleUrl);
    if (!parsedSlides) {
      res.status(400).json({ error: 'Tautan Google Slides tidak valid.' });
      return;
    }
    db.prepare(
      `UPDATE presentations
       SET title = ?, description = ?, category_id = ?, visibility = ?, external_url = ?, embed_url = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(title, description, categoryId, visibility, parsedSlides.externalUrl, parsedSlides.embedUrl, id);
  } else {
    db.prepare(
      `UPDATE presentations
       SET title = ?, description = ?, category_id = ?, visibility = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(title, description, categoryId, visibility, id);
  }

  if (rawTags !== null) {
    db.prepare('DELETE FROM presentation_tags WHERE presentation_id = ?').run(id);
    const tagList = rawTags
      .split(',')
      .map((t: string) => t.trim())
      .filter((t: string) => t.length >= 2 && t.length <= 32)
      .slice(0, 8);
    const insertTag = db.prepare('INSERT OR IGNORE INTO tags (name, slug) VALUES (?, ?)');
    const getTag = db.prepare('SELECT id FROM tags WHERE slug = ?');
    const linkTag = db.prepare(
      'INSERT OR IGNORE INTO presentation_tags (presentation_id, tag_id) VALUES (?, ?)'
    );
    for (const tagName of tagList) {
      const tSlug = slugify(tagName);
      if (!tSlug) continue;
      insertTag.run(tagName, tSlug);
      const tagRow = getTag.get(tSlug) as { id: number };
      linkTag.run(id, tagRow.id);
    }
  }

  const updatedDto = getPresentationDto(id, req.user!.id);
  res.json({
    presentation: updatedDto,
    message: 'Presentasi berhasil diperbarui.',
  });
});

// Hapus presentasi milik sendiri (atau oleh admin)
router.delete('/:id', requireAuth, (req: AuthenticatedRequest, res) => {
  const id = Number(req.params.id);
  const existing = db
    .prepare('SELECT id, user_id, file_path, thumbnail_path, pdf_preview_path FROM presentations WHERE id = ?')
    .get(id) as
    | {
        id: number;
        user_id: number;
        file_path: string;
        thumbnail_path: string | null;
        pdf_preview_path: string | null;
      }
    | undefined;

  if (!existing) {
    res.status(404).json({ error: 'Presentasi tidak ditemukan.' });
    return;
  }

  if (existing.user_id !== req.user!.id && req.user!.role !== 'admin') {
    res.status(403).json({ error: 'Anda hanya dapat menghapus presentasi milik sendiri.' });
    return;
  }

  db.prepare('DELETE FROM presentations WHERE id = ?').run(id);

  // Hapus file fisik secara aman dengan boundary path check
  const diskFile = path.resolve(PATHS.UPLOADS_DIR, path.basename(existing.file_path));
  if (diskFile.startsWith(PATHS.UPLOADS_DIR + path.sep) && fs.existsSync(diskFile)) {
    fs.unlinkSync(diskFile);
  }
  if (existing.thumbnail_path?.startsWith('/api/media/thumbnails/')) {
    const thumbFile = path.resolve(
      PATHS.THUMBNAILS_DIR,
      path.basename(existing.thumbnail_path)
    );
    if (thumbFile.startsWith(PATHS.THUMBNAILS_DIR + path.sep) && fs.existsSync(thumbFile)) {
      fs.unlinkSync(thumbFile);
    }
  }
  if (existing.pdf_preview_path?.startsWith('/api/media/previews/')) {
    const pdfFile = path.resolve(
      PATHS.PREVIEWS_DIR,
      path.basename(existing.pdf_preview_path)
    );
    if (pdfFile.startsWith(PATHS.PREVIEWS_DIR + path.sep) && fs.existsSync(pdfFile)) {
      fs.unlinkSync(pdfFile);
    }
  }

  res.json({ message: 'Presentasi berhasil dihapus.' });
});

// Toggle favorit
router.post('/:id/favorite', requireAuth, requireActiveMenu('favorit'), (req: AuthenticatedRequest, res) => {
  const presId = Number(req.params.id);
  const pres = db.prepare('SELECT id FROM presentations WHERE id = ?').get(presId);
  if (!pres) {
    res.status(404).json({ error: 'Presentasi tidak ditemukan.' });
    return;
  }

  const existing = db
    .prepare('SELECT id FROM favorites WHERE user_id = ? AND presentation_id = ?')
    .get(req.user!.id, presId) as { id: number } | undefined;

  if (existing) {
    db.prepare('DELETE FROM favorites WHERE id = ?').run(existing.id);
    res.json({ favorited: false, message: 'Dihapus dari daftar favorit.' });
  } else {
    db.prepare('INSERT INTO favorites (user_id, presentation_id) VALUES (?, ?)').run(
      req.user!.id,
      presId
    );
    res.json({ favorited: true, message: 'Ditambahkan ke daftar favorit.' });
  }
});

// Unduh file PPT/PPTX (atau ekspor Google Slides ke PPTX) + catat log unduhan
router.get('/:id/download', (req: AuthenticatedRequest, res) => {
  const presId = Number(req.params.id);
  const item = db
    .prepare(
      'SELECT id, user_id, source_type, external_url, file_name, file_path, mime_type, visibility, moderation_status FROM presentations WHERE id = ?'
    )
    .get(presId) as
    | {
        id: number;
        user_id: number;
        source_type: 'upload' | 'google_slides';
        external_url: string | null;
        file_name: string;
        file_path: string;
        mime_type: string;
        visibility: string;
        moderation_status: string;
      }
    | undefined;

  if (!item) {
    res.status(404).json({ error: 'File presentasi tidak ditemukan.' });
    return;
  }

  const isOwner = req.user?.id === item.user_id;
  const isAdmin = req.user?.role === 'admin';
  const isPublicApproved =
    item.visibility === 'public' && item.moderation_status === 'approved';

  if (!isPublicApproved && !isOwner && !isAdmin) {
    res.status(403).json({ error: 'Anda tidak memiliki akses untuk mengunduh file ini.' });
    return;
  }

  const ipRaw = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'unknown');
  const ipHash = crypto.createHash('sha256').update(ipRaw).digest('hex').slice(0, 16);

  if (item.source_type === 'google_slides' && item.external_url) {
    const parsed = parseGoogleSlidesUrl(item.external_url);
    if (!parsed) {
      res.status(400).json({ error: 'Tautan Google Slides tidak valid.' });
      return;
    }
    db.prepare('UPDATE presentations SET download_count = download_count + 1 WHERE id = ?').run(
      item.id
    );
    db.prepare(
      'INSERT INTO download_logs (presentation_id, user_id, ip_hash) VALUES (?, ?, ?)'
    ).run(item.id, req.user?.id || null, ipHash);

    res.redirect(parsed.exportUrl || parsed.externalUrl);
    return;
  }

  const resolvedFile = path.resolve(PATHS.UPLOADS_DIR, path.basename(item.file_path));
  if (!resolvedFile.startsWith(PATHS.UPLOADS_DIR + path.sep) || !fs.existsSync(resolvedFile)) {
    res.status(404).json({ error: 'Berkas fisik tidak ditemukan di penyimpanan server.' });
    return;
  }

  db.prepare('UPDATE presentations SET download_count = download_count + 1 WHERE id = ?').run(
    item.id
  );
  db.prepare(
    'INSERT INTO download_logs (presentation_id, user_id, ip_hash) VALUES (?, ?, ?)'
  ).run(item.id, req.user?.id || null, ipHash);

  res.download(resolvedFile, item.file_name);
});

export default router;
