import { Router } from 'express';
import { db } from '../db.ts';
import { AuthenticatedRequest, requireActiveMenu } from '../middleware/auth.ts';

const router = Router();

interface CategoryRow {
  id: number;
  name: string;
  slug: string;
  description: string | null;
  parent_id: number | null;
  parent_name: string | null;
  parent_slug: string | null;
  sort_order: number;
  presentation_count: number;
}

function fetchEnrichedCategories() {
  const rows = db
    .prepare(
      `SELECT c.id, c.name, c.slug, c.description, c.parent_id, c.sort_order,
              pc.name as parent_name, pc.slug as parent_slug,
              COUNT(CASE WHEN p.visibility = 'public' AND p.moderation_status = 'approved' THEN 1 END) as presentation_count
       FROM categories c
       LEFT JOIN categories pc ON pc.id = c.parent_id
       LEFT JOIN presentations p ON p.category_id = c.id
       GROUP BY c.id
       ORDER BY c.sort_order ASC, c.name ASC`
    )
    .all() as unknown as CategoryRow[];

  const childCounts = new Map<number, number>();
  const childPresSum = new Map<number, number>();
  for (const r of rows) {
    if (r.parent_id) {
      childCounts.set(r.parent_id, (childCounts.get(r.parent_id) || 0) + 1);
      childPresSum.set(
        r.parent_id,
        (childPresSum.get(r.parent_id) || 0) + Number(r.presentation_count || 0)
      );
    }
  }

  return rows.map((r) => {
    const direct = Number(r.presentation_count || 0);
    const subPres = childPresSum.get(r.id) || 0;
    return {
      ...r,
      presentation_count: direct,
      total_presentation_count: direct + subPres,
      subcategory_count: childCounts.get(r.id) || 0,
    };
  });
}

// Bootstrap publik: pengaturan situs + tema + daftar menu sesuai status & peran saat ini
router.get('/bootstrap', (req: AuthenticatedRequest, res) => {
  const settings = db.prepare('SELECT * FROM site_settings WHERE id = 1').get();
  const isLoggedIn = Boolean(req.user);
  const isAdmin = req.user?.role === 'admin';

  // Ambil semua menu aktif untuk konfigurasi rute frontend + filter menu yang terlihat oleh peran saat ini
  const allMenus = db
    .prepare('SELECT * FROM menus ORDER BY sort_order ASC, id ASC')
    .all() as Array<{
    id: number;
    key: string;
    label: string;
    href: string;
    icon: string;
    sort_order: number;
    is_active: number;
    visibility_role: 'guest' | 'user' | 'both';
    is_external: number;
    is_system: number;
  }>;

  const visibleMenus = allMenus.filter((m) => {
    if (m.is_active !== 1) return false;
    if (isAdmin) return true;
    if (m.visibility_role === 'both') return true;
    if (m.visibility_role === 'user') return isLoggedIn;
    if (m.visibility_role === 'guest') return !isLoggedIn;
    return false;
  });

  // Peta status aktif per menu key agar SPA tahu jika halaman dinonaktifkan admin
  const menuAccessMap: Record<string, { isActive: boolean; visibilityRole: string; label: string }> = {};
  for (const m of allMenus) {
    menuAccessMap[m.key] = {
      isActive: m.is_active === 1,
      visibilityRole: m.visibility_role,
      label: m.label,
    };
  }

  const stats = db
    .prepare(
      `SELECT
        (SELECT COUNT(*) FROM presentations WHERE visibility = 'public' AND moderation_status = 'approved') as totalPresentations,
        (SELECT COALESCE(SUM(download_count), 0) FROM presentations WHERE visibility = 'public' AND moderation_status = 'approved') as totalDownloads,
        (SELECT COUNT(*) FROM categories WHERE parent_id IS NULL) as totalCategories`
    )
    .get();

  res.json({
    settings,
    menus: visibleMenus,
    menuAccessMap,
    stats,
  });
});

// Daftar kategori publik beserta sub-kategori dan jumlah presentasi yang disetujui
router.get('/categories', (_req, res) => {
  res.json({ categories: fetchEnrichedCategories() });
});

// Endpoint kategori khusus halaman Kategori (terikat status menu 'kategori')
router.get('/categories/page', requireActiveMenu('kategori'), (_req, res) => {
  res.json({ categories: fetchEnrichedCategories() });
});

// Halaman Tentang (terikat status menu 'tentang')
router.get('/about', requireActiveMenu('tentang'), (_req, res) => {
  const settings = db
    .prepare('SELECT site_name, site_description, max_upload_mb, allowed_formats FROM site_settings WHERE id = 1')
    .get();
  res.json({ settings });
});

// Tag populer
router.get('/tags', (_req, res) => {
  const tags = db
    .prepare(
      `SELECT t.id, t.name, t.slug, COUNT(pt.presentation_id) as usage_count
       FROM tags t
       JOIN presentation_tags pt ON pt.tag_id = t.id
       JOIN presentations p ON p.id = pt.presentation_id
       WHERE p.visibility = 'public' AND p.moderation_status = 'approved'
       GROUP BY t.id
       ORDER BY usage_count DESC, t.name ASC
       LIMIT 20`
    )
    .all();
  res.json({ tags });
});

export default router;
