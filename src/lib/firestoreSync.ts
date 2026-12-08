import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import type { User as FirebaseUser } from 'firebase/auth';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import { apiFetch, ApiError } from './api';
import type {
  Category,
  DynamicMenu,
  Presentation,
  PublicStats,
  SiteSettings,
  User,
} from '../types';

const BOOTSTRAP_ADMIN_EMAIL = 'alqissyaputra@gmail.com';

export function isBackendUnavailableError(err: unknown): boolean {
  if (err instanceof ApiError) {
    return (
      err.code === 'BACKEND_UNAVAILABLE' ||
      err.status === 0 ||
      err.status === 405 ||
      err.status >= 500
    );
  }
  if (err instanceof TypeError) {
    return true;
  }
  return false;
}

export async function isFirebaseAdminUser(fbUser: FirebaseUser | null): Promise<boolean> {
  if (!fbUser || !fbUser.emailVerified) return false;
  if ((fbUser.email || '').trim().toLowerCase() === BOOTSTRAP_ADMIN_EMAIL) {
    return true;
  }
  try {
    const adminSnap = await getDoc(doc(db, 'admins', fbUser.uid));
    return adminSnap.exists();
  } catch {
    return false;
  }
}

export async function buildUserFromFirebaseUser(fbUser: FirebaseUser): Promise<User> {
  const isAdmin = await isFirebaseAdminUser(fbUser);
  const rawEmail = (fbUser.email || '').trim().toLowerCase();
  const derivedUsername = rawEmail.endsWith('@akun.lokal')
    ? rawEmail.slice(0, -'@akun.lokal'.length)
    : null;

  return {
    id: numericIdFromDocId(fbUser.uid, ''),
    name:
      (fbUser.displayName || '').trim() ||
      derivedUsername ||
      rawEmail.split('@')[0] ||
      'Pengguna',
    username: derivedUsername,
    email: rawEmail,
    role: isAdmin ? 'admin' : 'user',
    is_active: 1,
    email_verified: fbUser.emailVerified ? 1 : 0,
    avatar_url: fbUser.photoURL || null,
    bio: null,
    has_password: true,
  };
}

function numericIdFromDocId(docId: string, prefix: string): number {
  const raw = docId.startsWith(prefix) ? docId.slice(prefix.length) : docId;
  const parsed = Number(raw);
  if (Number.isFinite(parsed) && parsed > 0) return parsed;
  let hash = 0;
  for (let i = 0; i < docId.length; i++) {
    hash = (hash * 31 + docId.charCodeAt(i)) >>> 0;
  }
  return hash || 1;
}

function sanitizeSlug(raw: string, fallback = 'item'): string {
  const clean = (raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  if (clean.length >= 2) return clean;
  return `${fallback}-01`.slice(0, 80);
}

function timestampToIso(val: unknown): string {
  if (val && typeof val === 'object' && 'toDate' in val && typeof (val as { toDate: () => Date }).toDate === 'function') {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof val === 'string' && val) return val;
  return new Date().toISOString();
}

export async function syncSiteSettingsToFirestore(settings: SiteSettings): Promise<boolean> {
  const fbUser = auth.currentUser;
  if (!(await isFirebaseAdminUser(fbUser))) return false;

  const path = 'siteSettings/main';
  const payload: Record<string, unknown> = {
    siteName: (settings.site_name || 'Galeri PPT').trim().slice(0, 60) || 'Galeri PPT',
    siteDescription: (settings.site_description || '').trim().slice(0, 300),
    maxUploadMb: Math.min(100, Math.max(1, Number(settings.max_upload_mb) || 25)),
    allowedFormats: (settings.allowed_formats || '.ppt,.pptx').trim().slice(0, 40) || '.ppt,.pptx',
    requireModeration: settings.require_moderation === 1,
    themePreset: (settings.theme_preset || 'Biru Profesional').trim().slice(0, 40),
    themeMode: settings.theme_mode === 'dark' ? 'dark' : 'light',
    colorPrimary: settings.color_primary || '#1d4ed8',
    colorSecondary: settings.color_secondary || '#334155',
    colorAccent: settings.color_accent || '#0284c7',
    colorBackground: settings.color_background || '#f8fafc',
    colorText: settings.color_text || '#0f172a',
    updatedAt: serverTimestamp(),
  };

  const trimmedLogo = (settings.site_logo || '').trim();
  if (trimmedLogo) {
    payload.siteLogo = trimmedLogo.slice(0, 500);
  }

  try {
    await setDoc(doc(db, 'siteSettings', 'main'), payload);
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function syncCategoryToFirestore(cat: Category): Promise<boolean> {
  const fbUser = auth.currentUser;
  if (!(await isFirebaseAdminUser(fbUser))) return false;

  const docId = `cat_${cat.id}`;
  const path = `categories/${docId}`;
  const ref = doc(db, 'categories', docId);
  const parentDocId = cat.parent_id ? `cat_${cat.parent_id}` : null;

  const baseData: Record<string, unknown> = {
    name: (cat.name || 'Kategori').trim().slice(0, 60),
    slug: sanitizeSlug(cat.slug || cat.name, `kat-${cat.id}`),
    description: (cat.description || '').trim().slice(0, 300),
    parentId: parentDocId,
    sortOrder: Math.min(10000, Math.max(0, Number(cat.sort_order) || 0)),
  };

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        ...baseData,
        createdAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, baseData);
    }
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteCategoryFromFirestore(catId: number): Promise<boolean> {
  const fbUser = auth.currentUser;
  if (!(await isFirebaseAdminUser(fbUser))) return false;

  const docId = `cat_${catId}`;
  const path = `categories/${docId}`;
  try {
    await deleteDoc(doc(db, 'categories', docId));
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function syncMenuToFirestore(menu: DynamicMenu): Promise<boolean> {
  const fbUser = auth.currentUser;
  if (!(await isFirebaseAdminUser(fbUser))) return false;

  const docId = `menu_${menu.id}`;
  const path = `menus/${docId}`;
  try {
    await setDoc(doc(db, 'menus', docId), {
      key: (menu.key || `menu-${menu.id}`).trim().slice(0, 60),
      label: (menu.label || 'Menu').trim().slice(0, 40),
      href: (menu.href || '/').trim().slice(0, 300),
      icon: (menu.icon || 'Link').trim().slice(0, 40),
      sortOrder: Math.min(1000, Math.max(0, Number(menu.sort_order) || 0)),
      isActive: menu.is_active === 1,
      visibilityRole: ['guest', 'user', 'both'].includes(menu.visibility_role)
        ? menu.visibility_role
        : 'both',
      isExternal: menu.is_external === 1,
      isSystem: menu.is_system === 1,
    });
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteMenuFromFirestore(menuId: number): Promise<boolean> {
  const fbUser = auth.currentUser;
  if (!(await isFirebaseAdminUser(fbUser))) return false;

  const docId = `menu_${menuId}`;
  const path = `menus/${docId}`;
  try {
    await deleteDoc(doc(db, 'menus', docId));
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function syncPresentationToFirestore(
  pres: Presentation,
  categoryHint?: Category
): Promise<boolean> {
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.emailVerified) return false;

  const isAdmin = await isFirebaseAdminUser(fbUser);
  const catDocId = `cat_${pres.category_id}`;
  const catRef = doc(db, 'categories', catDocId);

  try {
    const catSnap = await getDoc(catRef);
    if (!catSnap.exists()) {
      if (isAdmin) {
        await syncCategoryToFirestore(
          categoryHint || {
            id: pres.category_id,
            name: pres.category_name || 'Umum',
            slug: pres.category_slug || `kategori-${pres.category_id}`,
            description: null,
            parent_id: null,
            sort_order: pres.category_id,
          }
        );
      } else {
        // Kategori belum tersedia di Firestore; tunggu sinkronisasi admin
        return false;
      }
    }
  } catch {
    return false;
  }

  const docId = `ppt_${pres.id}`;
  const path = `presentations/${docId}`;
  const ref = doc(db, 'presentations', docId);

  const rawTitle = (pres.title || 'Presentasi').trim();
  const safeTitle = (rawTitle.length >= 3 ? rawTitle : `${rawTitle} PPT`).slice(0, 150);
  const rawSlug = (pres.slug || `ppt-${pres.id}`).trim();
  const safeSlug = (rawSlug.length >= 3 ? rawSlug : `ppt-${pres.id}`).slice(0, 180);
  const rawDesc = (pres.description || 'Ringkasan materi presentasi.').trim();
  const safeDesc = (rawDesc.length >= 10 ? rawDesc : rawDesc.padEnd(10, '.')).slice(0, 2000);
  const rawAuthor = (pres.author_name || fbUser.displayName || 'Pengguna').trim();
  const safeAuthor = (rawAuthor.length >= 2 ? rawAuthor : `${rawAuthor} User`).slice(0, 80);

  const safeTags = (pres.tags || [])
    .map((t) => (typeof t === 'string' ? t : t.name).trim().slice(0, 32))
    .filter((s) => s.length >= 1)
    .slice(0, 8);

  const optionalMedia: Record<string, string> = {};
  if (pres.external_url && pres.external_url.trim()) {
    optionalMedia.externalUrl = pres.external_url.trim().slice(0, 500);
  }
  if (pres.embed_url && pres.embed_url.trim()) {
    optionalMedia.embedUrl = pres.embed_url.trim().slice(0, 500);
  }
  if (pres.thumbnail_path && pres.thumbnail_path.trim()) {
    optionalMedia.thumbnailPath = pres.thumbnail_path.trim().slice(0, 500);
  }

  try {
    const existingSnap = await getDoc(ref);
    if (!existingSnap.exists()) {
      await setDoc(ref, {
        ownerId: fbUser.uid.slice(0, 128),
        authorName: safeAuthor,
        categoryId: catDocId,
        title: safeTitle,
        slug: safeSlug,
        description: safeDesc,
        sourceType: pres.source_type === 'google_slides' ? 'google_slides' : 'upload',
        ...optionalMedia,
        fileName: (pres.file_name || 'presentasi.pptx').trim().slice(0, 255) || 'presentasi.pptx',
        fileSize: Math.min(104857600, Math.max(0, Number(pres.file_size) || 0)),
        slideCount: Math.min(500, Math.max(1, Number(pres.slide_count) || 1)),
        tags: safeTags,
        visibility: pres.visibility === 'private' ? 'private' : 'public',
        moderationStatus: ['approved', 'pending', 'rejected'].includes(pres.moderation_status)
          ? pres.moderation_status
          : 'approved',
        isFeatured: isAdmin ? pres.is_featured === 1 : false,
        viewCount: Math.max(0, Number(pres.view_count) || 0),
        downloadCount: Math.max(0, Number(pres.download_count) || 0),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return true;
    }

    const existingOwner = String(existingSnap.data()?.ownerId || '');
    if (!isAdmin && existingOwner !== fbUser.uid) {
      return false;
    }

    if (isAdmin) {
      await updateDoc(ref, {
        authorName: safeAuthor,
        categoryId: catDocId,
        title: safeTitle,
        slug: safeSlug,
        description: safeDesc,
        sourceType: pres.source_type === 'google_slides' ? 'google_slides' : 'upload',
        ...optionalMedia,
        fileName: (pres.file_name || 'presentasi.pptx').trim().slice(0, 255) || 'presentasi.pptx',
        fileSize: Math.min(104857600, Math.max(0, Number(pres.file_size) || 0)),
        slideCount: Math.min(500, Math.max(1, Number(pres.slide_count) || 1)),
        tags: safeTags,
        visibility: pres.visibility === 'private' ? 'private' : 'public',
        moderationStatus: ['approved', 'pending', 'rejected'].includes(pres.moderation_status)
          ? pres.moderation_status
          : 'approved',
        isFeatured: pres.is_featured === 1,
        viewCount: Math.max(0, Number(pres.view_count) || 0),
        downloadCount: Math.max(0, Number(pres.download_count) || 0),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        title: safeTitle,
        description: safeDesc,
        categoryId: catDocId,
        tags: safeTags,
        visibility: pres.visibility === 'private' ? 'private' : 'public',
        ...optionalMedia,
        updatedAt: serverTimestamp(),
      });
    }
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deletePresentationFromFirestore(presId: number): Promise<boolean> {
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.emailVerified) return false;

  const docId = `ppt_${presId}`;
  const path = `presentations/${docId}`;
  const ref = doc(db, 'presentations', docId);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) return true;
    const isAdmin = await isFirebaseAdminUser(fbUser);
    if (!isAdmin && snap.data()?.ownerId !== fbUser.uid) {
      return false;
    }
    await deleteDoc(ref);
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function syncFavoriteToFirestore(
  pres: Pick<Presentation, 'id' | 'title'>,
  favorited: boolean
): Promise<boolean> {
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.emailVerified) return false;

  const uid = fbUser.uid.slice(0, 128);
  const presDocId = `ppt_${pres.id}`;
  const favPath = `users/${uid}/favorites/${presDocId}`;
  const favRef = doc(db, 'users', uid, 'favorites', presDocId);

  try {
    if (!favorited) {
      await deleteDoc(favRef);
      return true;
    }

    const presSnap = await getDoc(doc(db, 'presentations', presDocId));
    if (!presSnap.exists()) {
      return false;
    }

    await setDoc(favRef, {
      userId: uid,
      presentationId: presDocId,
      title: (pres.title || 'Presentasi').trim().slice(0, 150) || 'Presentasi',
      createdAt: serverTimestamp(),
    });
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, favPath);
  }
}

export async function syncAllDataToFirestoreForAdmin(): Promise<{
  categoriesCount: number;
  presentationsCount: number;
  menusCount: number;
}> {
  const fbUser = auth.currentUser;
  if (!(await isFirebaseAdminUser(fbUser))) {
    throw new Error('Masuk dengan akun Google Administrator terlebih dahulu untuk sinkronisasi ke Cloud Firestore.');
  }

  const [catRes, presRes, menuRes, setRes] = await Promise.all([
    apiFetch<{ categories: Category[] }>('/api/admin/categories'),
    apiFetch<{ presentations: Presentation[] }>('/api/admin/presentations'),
    apiFetch<{ menus: DynamicMenu[] }>('/api/admin/menus'),
    apiFetch<{ settings: SiteSettings }>('/api/admin/settings'),
  ]);

  if (setRes.settings) {
    await syncSiteSettingsToFirestore(setRes.settings);
  }

  let menusCount = 0;
  for (const menu of menuRes.menus) {
    if (await syncMenuToFirestore(menu)) menusCount++;
  }

  // Sinkronkan kategori induk terlebih dahulu agar referensi parentId lolos validasi aturan Firestore
  const sortedCategories = [...catRes.categories].sort((a, b) => {
    const aIsSub = a.parent_id ? 1 : 0;
    const bIsSub = b.parent_id ? 1 : 0;
    if (aIsSub !== bIsSub) return aIsSub - bIsSub;
    return a.sort_order - b.sort_order || a.id - b.id;
  });

  const catMap = new Map<number, Category>();
  let categoriesCount = 0;
  for (const cat of sortedCategories) {
    catMap.set(cat.id, cat);
    if (await syncCategoryToFirestore(cat)) categoriesCount++;
  }

  let presentationsCount = 0;
  for (const pres of presRes.presentations) {
    if (await syncPresentationToFirestore(pres, catMap.get(pres.category_id))) {
      presentationsCount++;
    }
  }

  return { categoriesCount, presentationsCount, menusCount };
}

// Pembacaan cadangan dari Firestore saat hosting statis (tanpa backend Express)
export async function fetchPublicCategoriesFromFirestore(): Promise<Category[]> {
  try {
    const snap = await getDocs(query(collection(db, 'categories'), limit(50)));
    const rawCats: Array<Category & { _docId: string; _parentDocId: string | null }> = snap.docs.map(
      (d) => {
        const data = d.data();
        return {
          _docId: d.id,
          _parentDocId: typeof data.parentId === 'string' && data.parentId ? data.parentId : null,
          id: numericIdFromDocId(d.id, 'cat_'),
          name: String(data.name || 'Kategori'),
          slug: String(data.slug || d.id),
          description: typeof data.description === 'string' && data.description ? data.description : null,
          parent_id:
            typeof data.parentId === 'string' && data.parentId
              ? numericIdFromDocId(data.parentId, 'cat_')
              : null,
          sort_order: Number(data.sortOrder) || 0,
          presentation_count: 0,
          total_presentation_count: 0,
          subcategory_count: 0,
        };
      }
    );

    const byId = new Map(rawCats.map((c) => [c.id, c]));
    return rawCats
      .map((c) => ({
        id: c.id,
        name: c.name,
        slug: c.slug,
        description: c.description,
        parent_id: c.parent_id,
        parent_name: c.parent_id ? byId.get(c.parent_id)?.name || null : null,
        parent_slug: c.parent_id ? byId.get(c.parent_id)?.slug || null : null,
        sort_order: c.sort_order,
        presentation_count: c.presentation_count,
        total_presentation_count: c.total_presentation_count,
        subcategory_count: rawCats.filter((sub) => sub.parent_id === c.id).length,
      }))
      .sort((a, b) => a.sort_order - b.sort_order || a.id - b.id);
  } catch {
    return [];
  }
}

export async function fetchPublicPresentationsFromFirestore(opts?: {
  q?: string;
  categorySlug?: string;
  tagSlug?: string;
  sort?: 'newest' | 'popular' | 'downloaded';
  limitCount?: number;
}): Promise<Presentation[]> {
  try {
    const [presSnap, categories] = await Promise.all([
      getDocs(
        query(
          collection(db, 'presentations'),
          where('visibility', '==', 'public'),
          where('moderationStatus', '==', 'approved'),
          limit(50)
        )
      ),
      fetchPublicCategoriesFromFirestore(),
    ]);

    const catByDocId = new Map(categories.map((c) => [`cat_${c.id}`, c]));
    let list: Presentation[] = presSnap.docs.map((d) => {
      const data = d.data();
      const catDocId = String(data.categoryId || '');
      const cat = catByDocId.get(catDocId);
      const rawTags = Array.isArray(data.tags) ? data.tags : [];
      return {
        id: numericIdFromDocId(d.id, 'ppt_'),
        user_id: 0,
        category_id: cat?.id || numericIdFromDocId(catDocId, 'cat_'),
        title: String(data.title || 'Presentasi'),
        slug: String(data.slug || d.id),
        description: String(data.description || ''),
        source_type: data.sourceType === 'google_slides' ? 'google_slides' : 'upload',
        external_url: typeof data.externalUrl === 'string' ? data.externalUrl : null,
        embed_url: typeof data.embedUrl === 'string' ? data.embedUrl : null,
        file_name: String(data.fileName || 'presentasi.pptx'),
        file_size: Number(data.fileSize) || 0,
        thumbnail_path: typeof data.thumbnailPath === 'string' ? data.thumbnailPath : null,
        slide_count: Number(data.slideCount) || 1,
        visibility: data.visibility === 'private' ? 'private' : 'public',
        moderation_status: 'approved',
        is_featured: data.isFeatured ? 1 : 0,
        view_count: Number(data.viewCount) || 0,
        download_count: Number(data.downloadCount) || 0,
        created_at: timestampToIso(data.createdAt),
        updated_at: timestampToIso(data.updatedAt),
        author_name: String(data.authorName || 'Pengguna'),
        category_name: cat?.name || 'Umum',
        category_slug: cat?.slug || 'umum',
        parent_category_name: cat?.parent_name || null,
        parent_category_slug: cat?.parent_slug || null,
        tags: rawTags.map((t, idx) => ({
          id: idx + 1,
          name: String(t),
          slug: sanitizeSlug(String(t), `tag-${idx + 1}`),
        })),
        is_favorited: false,
      };
    });

    if (opts?.q?.trim()) {
      const term = opts.q.trim().toLowerCase();
      list = list.filter(
        (p) =>
          p.title.toLowerCase().includes(term) ||
          p.description.toLowerCase().includes(term) ||
          p.author_name.toLowerCase().includes(term) ||
          p.tags.some((t) => t.name.toLowerCase().includes(term))
      );
    }

    if (opts?.categorySlug && opts.categorySlug !== 'semua') {
      const slug = opts.categorySlug;
      list = list.filter((p) => p.category_slug === slug || p.parent_category_slug === slug);
    }

    if (opts?.tagSlug) {
      const tSlug = opts.tagSlug.toLowerCase();
      list = list.filter((p) => p.tags.some((t) => t.slug === tSlug));
    }

    const sort = opts?.sort || 'newest';
    list.sort((a, b) => {
      if (sort === 'popular') return b.view_count - a.view_count;
      if (sort === 'downloaded') return b.download_count - a.download_count;
      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    });

    return opts?.limitCount ? list.slice(0, opts.limitCount) : list;
  } catch {
    return [];
  }
}

export async function fetchPresentationDetailFromFirestore(
  slugOrId: string
): Promise<Presentation | null> {
  const list = await fetchPublicPresentationsFromFirestore();
  const numeric = /^\d+$/.test(slugOrId) ? Number(slugOrId) : null;
  const found = list.find((p) => p.slug === slugOrId || (numeric !== null && p.id === numeric));
  return found || null;
}

export async function fetchPublicBootstrapFromFirestore(): Promise<{
  settings: SiteSettings | null;
  menus: DynamicMenu[];
  stats: PublicStats;
} | null> {
  try {
    const [settingsSnap, menusSnap, presentations, categories] = await Promise.all([
      getDoc(doc(db, 'siteSettings', 'main')),
      getDocs(query(collection(db, 'menus'), where('isActive', '==', true), limit(25))),
      fetchPublicPresentationsFromFirestore(),
      fetchPublicCategoriesFromFirestore(),
    ]);

    let settings: SiteSettings | null = null;
    if (settingsSnap.exists()) {
      const d = settingsSnap.data();
      settings = {
        id: 1,
        site_name: String(d.siteName || 'Galeri PPT'),
        site_logo: typeof d.siteLogo === 'string' && d.siteLogo ? d.siteLogo : null,
        site_description: String(d.siteDescription || ''),
        max_upload_mb: Number(d.maxUploadMb) || 25,
        allowed_formats: String(d.allowedFormats || '.ppt,.pptx'),
        require_moderation: d.requireModeration ? 1 : 0,
        theme_preset: String(d.themePreset || 'Biru Profesional'),
        theme_mode: d.themeMode === 'dark' ? 'dark' : 'light',
        color_primary: String(d.colorPrimary || '#1d4ed8'),
        color_secondary: String(d.colorSecondary || '#334155'),
        color_accent: String(d.colorAccent || '#0284c7'),
        color_background: String(d.colorBackground || '#f8fafc'),
        color_text: String(d.colorText || '#0f172a'),
        updated_at: timestampToIso(d.updatedAt),
      };
    }

    const menus: DynamicMenu[] = menusSnap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: numericIdFromDocId(d.id, 'menu_'),
          key: String(data.key || d.id),
          label: String(data.label || 'Menu'),
          href: String(data.href || '/'),
          icon: String(data.icon || 'Link'),
          sort_order: Number(data.sortOrder) || 0,
          is_active: data.isActive ? 1 : 0,
          visibility_role: ['guest', 'user', 'both'].includes(String(data.visibilityRole))
            ? (String(data.visibilityRole) as 'guest' | 'user' | 'both')
            : 'both',
          is_external: data.isExternal ? 1 : 0,
          is_system: data.isSystem ? 1 : 0,
        };
      })
      .sort((a, b) => a.sort_order - b.sort_order || a.id - b.id);

    const totalDownloads = presentations.reduce((sum, p) => sum + (p.download_count || 0), 0);

    return {
      settings,
      menus,
      stats: {
        totalPresentations: presentations.length,
        totalDownloads,
        totalCategories: categories.length,
      },
    };
  } catch {
    return null;
  }
}
