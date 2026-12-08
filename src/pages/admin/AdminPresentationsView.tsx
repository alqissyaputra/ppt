import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  CloudUpload,
  Edit3,
  ExternalLink,
  Eye,
  FileText,
  Loader2,
  RotateCcw,
  Search,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { apiFetch, ApiError } from '../../lib/api';
import {
  deletePresentationFromFirestore,
  syncAllDataToFirestoreForAdmin,
  syncPresentationToFirestore,
} from '../../lib/firestoreSync';
import { parseGoogleSlidesUrl } from '../../lib/googleSlides';
import { formatBytes, formatDateId } from '../../lib/theme';
import { useApp } from '../../context/AppContext';
import { EditPresentationModal } from '../../components/EditPresentationModal';
import type { Category, Presentation, SlideItem } from '../../types';

export function AdminPresentationsView() {
  const { notify, refreshBootstrap, navigate } = useApp();
  const [items, setItems] = useState<Presentation[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);

  // Filter lengkap Kelola PPT
  const [q, setQ] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [categoryIdFilter, setCategoryIdFilter] = useState('');
  const [visibilityFilter, setVisibilityFilter] = useState('');
  const [sourceTypeFilter, setSourceTypeFilter] = useState('');
  const [featuredFilter, setFeaturedFilter] = useState('');
  const [dateRangeFilter, setDateRangeFilter] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [sortFilter, setSortFilter] = useState('newest');

  const [editing, setEditing] = useState<Presentation | null>(null);
  const [previewing, setPreviewing] = useState<Presentation | null>(null);
  const [previewSlideIdx, setPreviewSlideIdx] = useState(0);
  const [loading, setLoading] = useState(true);
  const [syncingCloud, setSyncingCloud] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (q.trim()) qs.set('q', q.trim());
      if (statusFilter) qs.set('status', statusFilter);
      if (categoryIdFilter) qs.set('category_id', categoryIdFilter);
      if (visibilityFilter) qs.set('visibility', visibilityFilter);
      if (sourceTypeFilter) qs.set('source_type', sourceTypeFilter);
      if (featuredFilter) qs.set('featured', featuredFilter);
      if (dateRangeFilter && dateRangeFilter !== 'custom') {
        qs.set('date_range', dateRangeFilter);
      } else if (dateRangeFilter === 'custom') {
        if (dateFrom) qs.set('from', dateFrom);
        if (dateTo) qs.set('to', dateTo);
      }
      if (sortFilter && sortFilter !== 'newest') qs.set('sort', sortFilter);

      const [presRes, catRes] = await Promise.all([
        apiFetch<{ presentations: Presentation[] }>(`/api/admin/presentations?${qs.toString()}`),
        apiFetch<{ categories: Category[] }>('/api/admin/categories'),
      ]);
      setItems(presRes.presentations);
      setCategories(catRes.categories);
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Gagal memuat daftar presentasi.', 'error');
    } finally {
      setLoading(false);
    }
  }, [
    q,
    statusFilter,
    categoryIdFilter,
    visibilityFilter,
    sourceTypeFilter,
    featuredFilter,
    dateRangeFilter,
    dateFrom,
    dateTo,
    sortFilter,
    notify,
  ]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadAll();
    }, 150);
    return () => window.clearTimeout(timer);
  }, [loadAll]);

  const orderedCategories = useMemo(() => {
    const parents = categories
      .filter((c) => !c.parent_id)
      .sort((a, b) => a.sort_order - b.sort_order || a.id - b.id);
    const result: Array<{ cat: Category; isSub: boolean }> = [];
    for (const parent of parents) {
      result.push({ cat: parent, isSub: false });
      const subs = categories
        .filter((c) => c.parent_id === parent.id)
        .sort((a, b) => a.sort_order - b.sort_order || a.id - b.id);
      for (const sub of subs) {
        result.push({ cat: sub, isSub: true });
      }
    }
    return result;
  }, [categories]);

  const hasActiveFilter = Boolean(
    q.trim() ||
      statusFilter ||
      categoryIdFilter ||
      visibilityFilter ||
      sourceTypeFilter ||
      featuredFilter ||
      dateRangeFilter ||
      dateFrom ||
      dateTo ||
      sortFilter !== 'newest'
  );

  const resetFilters = () => {
    setQ('');
    setStatusFilter('');
    setCategoryIdFilter('');
    setVisibilityFilter('');
    setSourceTypeFilter('');
    setFeaturedFilter('');
    setDateRangeFilter('');
    setDateFrom('');
    setDateTo('');
    setSortFilter('newest');
  };

  const openPreview = (item: Presentation) => {
    setPreviewSlideIdx(0);
    setPreviewing(item);
  };

  const updatePres = async (id: number, payload: Record<string, unknown>) => {
    try {
      const res = await apiFetch<{ presentation?: Presentation | null; message: string }>(
        `/api/admin/presentations/${id}`,
        {
          method: 'PUT',
          body: JSON.stringify(payload),
        }
      );
      if (res.presentation) {
        const catHint = categories.find((c) => c.id === res.presentation!.category_id);
        await syncPresentationToFirestore(res.presentation, catHint).catch((err) => {
          console.error('Sinkronisasi PPT ke Cloud gagal:', err);
        });
      }
      notify('Status presentasi diperbarui.', 'success');
      if (previewing && previewing.id === id) {
        setPreviewing((prev) =>
          prev
            ? {
                ...prev,
                ...(typeof payload.is_featured === 'boolean'
                  ? { is_featured: payload.is_featured ? 1 : 0 }
                  : {}),
                ...(typeof payload.moderation_status === 'string'
                  ? {
                      moderation_status: payload.moderation_status as Presentation['moderation_status'],
                    }
                  : {}),
              }
            : null
        );
      }
      await loadAll();
      await refreshBootstrap();
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Gagal memperbarui presentasi.', 'error');
    }
  };

  const deletePres = async (id: number) => {
    try {
      await apiFetch(`/api/admin/presentations/${id}`, { method: 'DELETE' });
      await deletePresentationFromFirestore(id).catch((err) => {
        console.error('Hapus PPT di Cloud gagal:', err);
      });
      notify('Presentasi dihapus permanen.', 'success');
      if (previewing?.id === id) {
        setPreviewing(null);
      }
      await loadAll();
      await refreshBootstrap();
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Gagal menghapus presentasi.', 'error');
    }
  };

  const handleSyncAllCloud = async () => {
    setSyncingCloud(true);
    try {
      const result = await syncAllDataToFirestoreForAdmin();
      notify(
        `Sinkronisasi selesai: ${result.categoriesCount} kategori, ${result.presentationsCount} PPT, dan ${result.menusCount} menu diperbarui di Cloud.`,
        'success'
      );
    } catch (err) {
      notify(
        err instanceof Error ? err.message : 'Gagal menyinkronkan seluruh data ke Cloud.',
        'error'
      );
    } finally {
      setSyncingCloud(false);
    }
  };

  const previewSlides: SlideItem[] = previewing?.slides?.length
    ? previewing.slides
    : previewing
      ? [
          {
            index: 1,
            title: previewing.title,
            body: [previewing.description || 'Pratinjau konten presentasi.'],
          },
        ]
      : [];
  const activePreviewSlide = previewSlides[previewSlideIdx] || previewSlides[0];
  const parsedPreviewGoogle = previewing?.source_type === 'google_slides'
    ? parseGoogleSlidesUrl(previewing.external_url || previewing.embed_url || '')
    : null;
  const safePreviewEmbedUrl =
    parsedPreviewGoogle?.embedUrl ||
    (previewing?.embed_url?.startsWith('https://docs.google.com/presentation/')
      ? previewing.embed_url
      : null);
  const safePreviewExternalUrl =
    parsedPreviewGoogle?.externalUrl ||
    (previewing?.external_url?.startsWith('https://docs.google.com/presentation/')
      ? previewing.external_url
      : null);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl font-bold text-[var(--color-text)]">Kelola PPT</h2>
          <p className="mt-1 text-sm text-[var(--color-text-muted)]">
            Pratinjau slide langsung, filter lengkap berdasarkan kategori atau waktu upload, moderasi, dan kelola berkas.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-xs font-mono tabular-nums text-[var(--color-text-muted)]">
            Menampilkan {items.length} presentasi
          </p>
          <button
            type="button"
            disabled={syncingCloud}
            onClick={() => void handleSyncAllCloud()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] px-3.5 py-2 text-xs font-semibold text-[var(--color-text)] hover:bg-[var(--color-surface-muted)] disabled:opacity-50 whitespace-nowrap"
          >
            {syncingCloud ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--color-primary)]" />
            ) : (
              <CloudUpload className="w-3.5 h-3.5 text-[var(--color-primary)]" />
            )}
            <span>{syncingCloud ? 'Menyinkronkan...' : 'Sinkronkan Cloud'}</span>
          </button>
        </div>
      </div>

      {/* Bar Filter Lengkap */}
      <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4 sm:p-5 space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="relative md:col-span-5">
            <Search className="w-4 h-4 text-[var(--color-text-muted)] absolute left-3.5 top-3" />
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Cari judul, deskripsi, pengunggah, email, atau kategori..."
              className="w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] pl-10 pr-4 py-2 text-sm text-[var(--color-text)]"
            />
          </div>

          <div className="md:col-span-4">
            <select
              aria-label="Filter kategori"
              value={categoryIdFilter}
              onChange={(e) => setCategoryIdFilter(e.target.value)}
              className="w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] px-3.5 py-2 text-sm text-[var(--color-text)]"
            >
              <option value="">Semua Kategori &amp; Sub Kategori</option>
              {orderedCategories.map(({ cat, isSub }) => (
                <option key={cat.id} value={cat.id}>
                  {isSub ? `  ↳ ${cat.name}` : cat.name}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-3">
            <select
              aria-label="Urutkan presentasi"
              value={sortFilter}
              onChange={(e) => setSortFilter(e.target.value)}
              className="w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] px-3.5 py-2 text-sm text-[var(--color-text)]"
            >
              <option value="newest">Urutkan: Terbaru</option>
              <option value="oldest">Urutkan: Terlama</option>
              <option value="downloaded">Urutkan: Terbanyak Diunduh</option>
              <option value="popular">Urutkan: Terbanyak Dilihat</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 items-center">
          <select
            aria-label="Filter status moderasi"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2 text-sm text-[var(--color-text)]"
          >
            <option value="">Semua Status</option>
            <option value="approved">Disetujui</option>
            <option value="pending">Menunggu Moderasi</option>
            <option value="rejected">Ditolak</option>
          </select>

          <select
            aria-label="Filter visibilitas"
            value={visibilityFilter}
            onChange={(e) => setVisibilityFilter(e.target.value)}
            className="rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2 text-sm text-[var(--color-text)]"
          >
            <option value="">Semua Visibilitas</option>
            <option value="public">Publik</option>
            <option value="private">Privat</option>
          </select>

          <select
            aria-label="Filter sumber slide"
            value={sourceTypeFilter}
            onChange={(e) => setSourceTypeFilter(e.target.value)}
            className="rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2 text-sm text-[var(--color-text)]"
          >
            <option value="">Semua Sumber</option>
            <option value="upload">File PPT (.ppt/.pptx)</option>
            <option value="google_slides">Google Slides</option>
          </select>

          <select
            aria-label="Filter unggulan"
            value={featuredFilter}
            onChange={(e) => setFeaturedFilter(e.target.value)}
            className="rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2 text-sm text-[var(--color-text)]"
          >
            <option value="">Semua Unggulan</option>
            <option value="1">Unggulan Saja</option>
            <option value="0">Non-Unggulan</option>
          </select>

          <select
            aria-label="Filter waktu upload"
            value={dateRangeFilter}
            onChange={(e) => setDateRangeFilter(e.target.value)}
            className="rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2 text-sm text-[var(--color-text)]"
          >
            <option value="">Semua Waktu</option>
            <option value="today">Hari Ini</option>
            <option value="7d">7 Hari Terakhir</option>
            <option value="30d">30 Hari Terakhir</option>
            <option value="custom">Rentang Tanggal</option>
          </select>

          <button
            type="button"
            disabled={!hasActiveFilter}
            onClick={resetFilters}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[var(--color-border)] px-3 py-2 text-sm font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-muted)] disabled:opacity-40 whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset Filter</span>
          </button>
        </div>

        {dateRangeFilter === 'custom' ? (
          <div className="flex flex-wrap items-center gap-3 pt-1 border-t border-[var(--color-border)]">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-[var(--color-text-muted)]">
              <span>Dari</span>
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                className="rounded-lg border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-1.5 text-sm text-[var(--color-text)]"
              />
            </label>
            <label className="inline-flex items-center gap-2 text-xs font-medium text-[var(--color-text-muted)]">
              <span>Sampai</span>
              <input
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                className="rounded-lg border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-1.5 text-sm text-[var(--color-text)]"
              />
            </label>
          </div>
        ) : null}
      </div>

      {/* Tabel Presentasi */}
      <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-[var(--color-border)] text-xs text-[var(--color-text-muted)]">
            <tr>
              <th className="px-5 py-3.5 font-semibold">Judul &amp; Info</th>
              <th className="px-5 py-3.5 font-semibold">Status</th>
              <th className="px-5 py-3.5 font-semibold text-center">Unggulan</th>
              <th className="px-5 py-3.5 font-semibold text-right">Statistik</th>
              <th className="px-5 py-3.5 font-semibold text-right">Aksi</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--color-border)]">
            {loading ? (
              <tr>
                <td colSpan={5} className="px-5 py-8 text-center text-[var(--color-text-muted)]">
                  Memuat daftar presentasi...
                </td>
              </tr>
            ) : items.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-5 py-8 text-center text-[var(--color-text-muted)]">
                  Tidak ada presentasi yang sesuai dengan filter.
                </td>
              </tr>
            ) : (
              items.map((item) => (
                <tr key={item.id} className="hover:bg-[var(--color-surface-muted)]/50">
                  <td className="px-5 py-4">
                    <button
                      type="button"
                      onClick={() => openPreview(item)}
                      className="font-semibold text-[var(--color-text)] hover:text-[var(--color-primary)] text-left"
                    >
                      {item.title}
                    </button>
                    <p className="text-xs text-[var(--color-text-muted)] mt-0.5">
                      {item.author_name} &middot;{' '}
                      {item.parent_category_name
                        ? `${item.parent_category_name} / ${item.category_name}`
                        : item.category_name}{' '}
                      &middot;{' '}
                      {item.source_type === 'google_slides'
                        ? 'Google Slides'
                        : `${formatBytes(item.file_size)} (${item.slide_count} slide)`}{' '}
                      &middot; {formatDateId(item.created_at)}
                    </p>
                  </td>
                  <td className="px-5 py-4 text-xs whitespace-nowrap">
                    <span className="text-[var(--color-text)]">
                      {item.visibility === 'public' ? 'Publik' : 'Privat'}
                    </span>
                    <span className="mx-1.5 text-[var(--color-text-muted)]">&middot;</span>
                    <span
                      className={
                        item.moderation_status === 'approved'
                          ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                          : item.moderation_status === 'pending'
                            ? 'text-amber-600 dark:text-amber-400 font-medium'
                            : 'text-rose-600 dark:text-rose-400 font-medium'
                      }
                    >
                      {item.moderation_status === 'approved'
                        ? 'Disetujui'
                        : item.moderation_status === 'pending'
                          ? 'Menunggu'
                          : 'Ditolak'}
                    </span>
                  </td>
                  <td className="px-5 py-4 text-center">
                    <button
                      type="button"
                      onClick={() =>
                        void updatePres(item.id, { is_featured: item.is_featured !== 1 })
                      }
                      className={`rounded-lg p-1.5 transition-colors ${
                        item.is_featured === 1
                          ? 'text-amber-500 bg-amber-500/10'
                          : 'text-[var(--color-text-muted)] hover:bg-[var(--color-surface-muted)]'
                      }`}
                      title="Tandai Unggulan"
                    >
                      <Star className={`w-4 h-4 ${item.is_featured === 1 ? 'fill-current' : ''}`} />
                    </button>
                  </td>
                  <td className="px-5 py-4 text-right font-mono text-xs tabular-nums text-[var(--color-text-muted)] whitespace-nowrap">
                    <span className="text-[var(--color-text)]">{item.view_count}</span> lihat
                    <span className="mx-1.5">&middot;</span>
                    <span className="text-[var(--color-text)]">{item.download_count}</span> unduh
                  </td>
                  <td className="px-5 py-4 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openPreview(item)}
                        title="Pratinjau Slide"
                        className="inline-flex items-center gap-1 rounded-lg border border-[var(--color-border)] px-2.5 py-1.5 text-xs font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-muted)] whitespace-nowrap"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>Pratinjau</span>
                      </button>
                      {item.moderation_status !== 'approved' ? (
                        <button
                          type="button"
                          onClick={() =>
                            void updatePres(item.id, { moderation_status: 'approved' })
                          }
                          title="Setujui"
                          className="rounded-lg border border-emerald-300 dark:border-emerald-800 p-1.5 text-emerald-600 dark:text-emerald-400"
                        >
                          <Check className="w-4 h-4" />
                        </button>
                      ) : null}
                      {item.moderation_status !== 'rejected' ? (
                        <button
                          type="button"
                          onClick={() =>
                            void updatePres(item.id, { moderation_status: 'rejected' })
                          }
                          title="Tolak"
                          className="rounded-lg border border-amber-300 dark:border-amber-800 p-1.5 text-amber-600 dark:text-amber-400"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => setEditing(item)}
                        title="Edit"
                        className="rounded-lg border border-[var(--color-border)] p-1.5 text-[var(--color-text)]"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void deletePres(item.id)}
                        title="Hapus"
                        className="rounded-lg border border-rose-300 dark:border-rose-800 p-1.5 text-rose-600 dark:text-rose-400"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Modal Pratinjau PPT di Admin */}
      {previewing ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-label={`Pratinjau ${previewing.title}`}
        >
          <div className="my-6 w-full max-w-4xl rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] overflow-hidden">
            {/* Header Modal */}
            <div className="flex items-start justify-between gap-4 border-b border-[var(--color-border)] px-6 py-4">
              <div className="min-w-0 space-y-1">
                <h3 className="font-display text-lg font-bold text-[var(--color-text)] truncate">
                  {previewing.title}
                </h3>
                <p className="text-xs text-[var(--color-text-muted)]">
                  <span>{previewing.author_name}</span>
                  {previewing.author_email ? <span> ({previewing.author_email})</span> : null}
                  <span className="mx-1.5">&middot;</span>
                  <span>
                    {previewing.parent_category_name
                      ? `${previewing.parent_category_name} / ${previewing.category_name}`
                      : previewing.category_name}
                  </span>
                  <span className="mx-1.5">&middot;</span>
                  <span>{formatDateId(previewing.created_at)}</span>
                  <span className="mx-1.5">&middot;</span>
                  <span>{previewing.visibility === 'public' ? 'Publik' : 'Privat'}</span>
                  <span className="mx-1.5">&middot;</span>
                  <span
                    className={
                      previewing.moderation_status === 'approved'
                        ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                        : previewing.moderation_status === 'pending'
                          ? 'text-amber-600 dark:text-amber-400 font-medium'
                          : 'text-rose-600 dark:text-rose-400 font-medium'
                    }
                  >
                    {previewing.moderation_status === 'approved'
                      ? 'Disetujui'
                      : previewing.moderation_status === 'pending'
                        ? 'Menunggu Moderasi'
                        : 'Ditolak'}
                  </span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewing(null)}
                className="rounded-lg p-1.5 text-[var(--color-text-muted)] hover:bg-[var(--color-surface-muted)] shrink-0"
                aria-label="Tutup pratinjau"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Area Slide Pratinjau */}
            <div className="p-6 space-y-5 max-h-[75vh] overflow-y-auto">
              {previewing.source_type === 'google_slides' && safePreviewEmbedUrl ? (
                <div className="space-y-3">
                  <div className="aspect-[16/9] w-full overflow-hidden rounded-xl border border-[var(--color-border)] bg-slate-950">
                    <iframe
                      src={safePreviewEmbedUrl}
                      title={previewing.title}
                      allowFullScreen
                      className="h-full w-full border-0"
                    />
                  </div>
                  {safePreviewExternalUrl ? (
                    <div className="flex justify-end">
                      <a
                        href={safePreviewExternalUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--color-border)] px-3 py-1.5 text-xs font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-muted)]"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>Buka di Google Slides</span>
                      </a>
                    </div>
                  ) : null}
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="relative flex flex-col justify-between overflow-hidden aspect-[16/9] w-full rounded-xl border border-[var(--color-border)] bg-gradient-to-br from-slate-900 via-slate-900 to-blue-950 p-6 sm:p-10 text-white">
                    {previewSlideIdx === 0 && previewing.thumbnail_path ? (
                      <img
                        src={previewing.thumbnail_path}
                        alt={previewing.title}
                        referrerPolicy="no-referrer"
                        className="absolute inset-0 h-full w-full object-cover opacity-20 pointer-events-none"
                      />
                    ) : null}

                    <div className="relative z-10 flex items-center justify-between text-xs font-mono text-sky-300/90">
                      <span>{previewing.category_name}</span>
                      <span className="tabular-nums">
                        SLIDE {String(previewSlideIdx + 1).padStart(2, '0')} /{' '}
                        {String(previewSlides.length || 1).padStart(2, '0')}
                      </span>
                    </div>

                    <div className="relative z-10 my-auto max-w-3xl space-y-3">
                      <h4 className="font-display text-xl sm:text-2xl font-bold leading-tight text-white">
                        {activePreviewSlide?.title || previewing.title}
                      </h4>
                      {activePreviewSlide?.body && activePreviewSlide.body.length > 0 ? (
                        <ul className="space-y-2 text-slate-200 text-sm leading-relaxed">
                          {activePreviewSlide.body.map((line, i) => (
                            <li key={i} className="flex items-start gap-2.5">
                              <span className="mt-2 h-1.5 w-1.5 rounded-full bg-sky-400 shrink-0" />
                              <span>{line}</span>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="text-slate-300 text-sm">{previewing.description}</p>
                      )}
                    </div>

                    <div className="relative z-10 flex items-center justify-between pt-3 border-t border-white/10 text-xs text-slate-300">
                      <span>{previewing.file_name}</span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={previewSlideIdx <= 0}
                          onClick={() => setPreviewSlideIdx((i) => Math.max(0, i - 1))}
                          className="rounded-lg bg-white/10 p-1.5 hover:bg-white/20 disabled:opacity-30"
                          aria-label="Slide sebelumnya"
                        >
                          <ChevronLeft className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          disabled={previewSlideIdx >= previewSlides.length - 1}
                          onClick={() =>
                            setPreviewSlideIdx((i) => Math.min(previewSlides.length - 1, i + 1))
                          }
                          className="rounded-lg bg-white/10 p-1.5 hover:bg-white/20 disabled:opacity-30"
                          aria-label="Slide berikutnya"
                        >
                          <ChevronRight className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </div>

                  {previewSlides.length > 1 ? (
                    <div className="flex items-center gap-2 overflow-x-auto pb-1">
                      {previewSlides.map((s, idx) => (
                        <button
                          key={s.index}
                          type="button"
                          onClick={() => setPreviewSlideIdx(idx)}
                          className={`shrink-0 rounded-lg border px-3 py-1.5 text-left transition-colors ${
                            idx === previewSlideIdx
                              ? 'border-[var(--color-primary)] bg-[var(--color-primary)] text-white'
                              : 'border-[var(--color-border)] bg-[var(--color-background)] text-[var(--color-text)] hover:bg-[var(--color-surface-muted)]'
                          }`}
                        >
                          <span className="block text-[10px] font-mono opacity-80">
                            Slide {String(idx + 1).padStart(2, '0')}
                          </span>
                          <span className="block text-xs font-medium max-w-[120px] truncate">
                            {s.title}
                          </span>
                        </button>
                      ))}
                    </div>
                  ) : null}

                  {activePreviewSlide?.notes ? (
                    <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] px-4 py-2.5 text-xs text-[var(--color-text-muted)]">
                      <span className="font-semibold text-[var(--color-text)]">
                        Catatan Pembicara:{' '}
                      </span>
                      {activePreviewSlide.notes}
                    </div>
                  ) : null}

                  {previewing.pdf_preview_path ? (
                    <div className="flex justify-end">
                      <a
                        href={previewing.pdf_preview_path}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--color-border)] px-3 py-1.5 text-xs font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-muted)]"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        <span>Buka Pratinjau PDF</span>
                      </a>
                    </div>
                  ) : null}
                </div>
              )}

              {/* Deskripsi, Tag, Statistik */}
              <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] p-4 space-y-2">
                <p className="text-sm text-[var(--color-text)] leading-relaxed">
                  {previewing.description || 'Tidak ada deskripsi tambahan.'}
                </p>
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--color-border)] text-xs text-[var(--color-text-muted)]">
                  <span>
                    {previewing.tags && previewing.tags.length > 0
                      ? previewing.tags.map((t) => `#${t.name}`).join(' · ')
                      : 'Tanpa tag'}
                  </span>
                  <span className="font-mono tabular-nums">
                    {previewing.source_type === 'google_slides'
                      ? 'Google Slides'
                      : formatBytes(previewing.file_size)}{' '}
                    &middot; {previewing.view_count} dilihat &middot; {previewing.download_count}{' '}
                    diunduh
                  </span>
                </div>
              </div>
            </div>

            {/* Footer Aksi Cepat Moderasi */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--color-border)] px-6 py-4 bg-[var(--color-surface-muted)]/30">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setPreviewing(null);
                    navigate(`/presentasi/${previewing.slug}`);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] px-3.5 py-2 text-xs font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-muted)]"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Halaman Detail</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const target = previewing;
                    setPreviewing(null);
                    setEditing(target);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] px-3.5 py-2 text-xs font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-muted)]"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  <span>Edit Detail</span>
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    void updatePres(previewing.id, {
                      is_featured: previewing.is_featured !== 1,
                    })
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] px-3.5 py-2 text-xs font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-muted)]"
                >
                  <Star
                    className={`w-3.5 h-3.5 ${
                      previewing.is_featured === 1 ? 'fill-amber-500 text-amber-500' : ''
                    }`}
                  />
                  <span>{previewing.is_featured === 1 ? 'Hapus Unggulan' : 'Jadikan Unggulan'}</span>
                </button>

                {previewing.moderation_status !== 'approved' ? (
                  <button
                    type="button"
                    onClick={() =>
                      void updatePres(previewing.id, { moderation_status: 'approved' })
                    }
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:opacity-90"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Setujui</span>
                  </button>
                ) : null}

                {previewing.moderation_status !== 'rejected' ? (
                  <button
                    type="button"
                    onClick={() =>
                      void updatePres(previewing.id, { moderation_status: 'rejected' })
                    }
                    className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 dark:border-amber-800 px-3.5 py-2 text-xs font-semibold text-amber-600 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/30"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>Tolak</span>
                  </button>
                ) : null}
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {editing ? (
        <EditPresentationModal
          presentation={editing}
          categories={categories}
          onClose={() => setEditing(null)}
          onSaved={() => void loadAll()}
        />
      ) : null}
    </div>
  );
}
