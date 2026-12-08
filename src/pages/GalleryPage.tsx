import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, FileX, Search, SlidersHorizontal, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { ApiError, apiFetch } from '../lib/api';
import {
  fetchPublicCategoriesFromFirestore,
  fetchPublicPresentationsFromFirestore,
  isBackendUnavailableError,
} from '../lib/firestoreSync';
import { PresentationCard } from '../components/PresentationCard';
import type { Category, Presentation } from '../types';

export function GalleryPage() {
  const { currentPath, navigate } = useApp();

  const urlParams = new URLSearchParams(currentPath.split('?')[1] || '');
  const initialCat = urlParams.get('category') || 'semua';
  const initialTag = urlParams.get('tag') || '';
  const initialQuery = urlParams.get('q') || '';

  const [query, setQuery] = useState(initialQuery);
  const [debouncedQuery, setDebouncedQuery] = useState(initialQuery);
  const [categorySlug, setCategorySlug] = useState(initialCat);
  const [tagSlug, setTagSlug] = useState(initialTag);
  const [sort, setSort] = useState<'newest' | 'popular' | 'downloaded'>('newest');
  const [page, setPage] = useState(1);

  const [categories, setCategories] = useState<Category[]>([]);
  const [items, setItems] = useState<Presentation[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(currentPath.split('?')[1] || '');
    setCategorySlug(params.get('category') || 'semua');
    setTagSlug(params.get('tag') || '');
    if (params.get('q') !== null) {
      setQuery(params.get('q') || '');
      setDebouncedQuery(params.get('q') || '');
    }
    setPage(1);
  }, [currentPath]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(query);
      setPage(1);
    }, 280);
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    void (async () => {
      try {
        const res = await apiFetch<{ categories: Category[] }>('/api/public/categories');
        setCategories(res.categories);
      } catch (err) {
        if (isBackendUnavailableError(err)) {
          const fbCats = await fetchPublicCategoriesFromFirestore();
          setCategories(fbCats);
        }
      }
    })();
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setErrorMsg(null);
    void (async () => {
      try {
        const qs = new URLSearchParams({
          page: String(page),
          limit: '9',
          sort,
        });
        if (debouncedQuery.trim()) qs.set('q', debouncedQuery.trim());
        if (categorySlug && categorySlug !== 'semua') qs.set('category', categorySlug);
        if (tagSlug) qs.set('tag', tagSlug);

        const res = await apiFetch<{
          items: Presentation[];
          pagination: { page: number; total: number; totalPages: number };
        }>(`/api/presentations?${qs.toString()}`);

        if (!active) return;
        setItems(res.items);
        setTotal(res.pagination.total);
        setTotalPages(res.pagination.totalPages);
      } catch (err) {
        if (!active) return;
        if (isBackendUnavailableError(err)) {
          const fbItems = await fetchPublicPresentationsFromFirestore({
            q: debouncedQuery,
            categorySlug,
            tagSlug,
            sort,
          });
          if (!active) return;
          const pageSize = 9;
          const paged = fbItems.slice((page - 1) * pageSize, page * pageSize);
          setItems(paged);
          setTotal(fbItems.length);
          setTotalPages(Math.max(1, Math.ceil(fbItems.length / pageSize)));
          return;
        }
        setErrorMsg(
          err instanceof ApiError ? err.message : 'Gagal memuat daftar presentasi.'
        );
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [debouncedQuery, categorySlug, tagSlug, sort, page]);

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-10 space-y-8">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-bold text-[var(--color-text)]">
            Galeri Presentasi
          </h1>
          <p className="mt-1 text-sm text-[var(--color-text-muted)]">
            Cari, saring berdasarkan kategori, tinjau isi slide, dan unduh file PowerPoint.
          </p>
        </div>
        <p className="text-sm text-[var(--color-text-muted)] tabular-nums">
          Menampilkan {items.length} dari {total} presentasi
        </p>
      </div>

      {/* Bar Pencarian & Pengurutan */}
      <div className="flex flex-col md:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[var(--color-text-muted)] absolute left-3.5 top-3.5" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Cari judul presentasi, topik, tag, atau nama pengunggah..."
            className="w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] pl-10 pr-4 py-2.5 text-sm text-[var(--color-text)] focus:border-[var(--color-primary)] focus:outline-none"
          />
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <SlidersHorizontal className="w-4 h-4 text-[var(--color-text-muted)] shrink-0" />
          <select
            aria-label="Urutkan presentasi"
            value={sort}
            onChange={(e) => {
              setSort(e.target.value as 'newest' | 'popular' | 'downloaded');
              setPage(1);
            }}
            className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] px-3.5 py-2.5 text-sm text-[var(--color-text)] focus:border-[var(--color-primary)] focus:outline-none"
          >
            <option value="newest">Terbaru</option>
            <option value="popular">Terpopuler (Dilihat)</option>
            <option value="downloaded">Paling Banyak Diunduh</option>
          </select>
        </div>
      </div>

      {/* Tab Filter Kategori Utama & Sub Kategori Interaktif */}
      {(() => {
        const topCategories = categories.filter((c) => !c.parent_id);
        const activeCat = categories.find((c) => c.slug === categorySlug);
        const activeParent = activeCat?.parent_id
          ? categories.find((c) => c.id === activeCat.parent_id)
          : activeCat;
        const activeSubs = activeParent
          ? categories.filter((c) => c.parent_id === activeParent.id)
          : [];

        return (
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setCategorySlug('semua');
                  setPage(1);
                }}
                className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                  categorySlug === 'semua'
                    ? 'bg-[var(--color-primary)] text-white'
                    : 'bg-[var(--color-surface)] border border-[var(--color-border)] text-[var(--color-text-muted)] hover:text-[var(--color-text)]'
                }`}
              >
                Semua Kategori
              </button>
              {topCategories.map((cat) => {
                const isSelected = activeParent?.id === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => {
                      setCategorySlug(cat.slug);
                      setPage(1);
                    }}
                    className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                      isSelected
                        ? 'bg-[var(--color-primary)] text-white'
                        : 'bg-[var(--color-surface)] border border-[var(--color-border)] text-[var(--color-text-muted)] hover:text-[var(--color-text)]'
                    }`}
                  >
                    {cat.name}
                  </button>
                );
              })}

              {tagSlug ? (
                <button
                  type="button"
                  onClick={() => {
                    setTagSlug('');
                    navigate('/galeri');
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--color-primary)] px-3 py-2 text-xs font-semibold text-[var(--color-primary)]"
                >
                  <span>Tag: {tagSlug}</span>
                  <X className="w-3.5 h-3.5" />
                </button>
              ) : null}
            </div>

            {activeParent && activeSubs.length > 0 ? (
              <div className="flex flex-wrap items-center gap-2 pl-1">
                <span className="text-xs font-medium text-[var(--color-text-muted)]">
                  Sub {activeParent.name}:
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setCategorySlug(activeParent.slug);
                    setPage(1);
                  }}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    categorySlug === activeParent.slug
                      ? 'bg-[var(--color-surface-muted)] border border-[var(--color-primary)] text-[var(--color-primary)]'
                      : 'bg-[var(--color-surface)] border border-[var(--color-border)] text-[var(--color-text-muted)] hover:text-[var(--color-text)]'
                  }`}
                >
                  Semua {activeParent.name}
                </button>
                {activeSubs.map((sub) => (
                  <button
                    key={sub.id}
                    type="button"
                    onClick={() => {
                      setCategorySlug(sub.slug);
                      setPage(1);
                    }}
                    className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      categorySlug === sub.slug
                        ? 'bg-[var(--color-surface-muted)] border border-[var(--color-primary)] text-[var(--color-primary)]'
                        : 'bg-[var(--color-surface)] border border-[var(--color-border)] text-[var(--color-text-muted)] hover:text-[var(--color-text)]'
                    }`}
                  >
                    {sub.name}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        );
      })()}

      {/* Status Error */}
      {errorMsg ? (
        <div className="rounded-2xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 p-6 text-center text-sm text-rose-700 dark:text-rose-300">
          {errorMsg}
        </div>
      ) : null}

      {/* Grid Presentasi */}
      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div
              key={idx}
              className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] overflow-hidden animate-pulse"
            >
              <div className="aspect-[4/3] bg-[var(--color-surface-muted)]" />
              <div className="p-5 space-y-3">
                <div className="h-3 w-1/3 rounded bg-[var(--color-surface-muted)]" />
                <div className="h-5 w-4/5 rounded bg-[var(--color-surface-muted)]" />
                <div className="h-4 w-full rounded bg-[var(--color-surface-muted)]" />
              </div>
            </div>
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] py-16 px-6 text-center space-y-3">
          <FileX className="w-10 h-10 mx-auto text-[var(--color-text-muted)]" />
          <h2 className="font-display text-lg font-bold text-[var(--color-text)]">
            Tidak ada presentasi yang sesuai
          </h2>
          <p className="text-sm text-[var(--color-text-muted)] max-w-md mx-auto">
            Coba ubah kata kunci pencarian atau pilih kategori lain untuk melihat materi yang tersedia.
          </p>
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setCategorySlug('semua');
              setTagSlug('');
              setPage(1);
            }}
            className="mt-2 rounded-xl border border-[var(--color-border)] px-4 py-2 text-sm font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-muted)]"
          >
            Atur Ulang Filter
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {items.map((item) => (
            <PresentationCard key={item.id} item={item} />
          ))}
        </div>
      )}

      {/* Paginasi */}
      {totalPages > 1 ? (
        <div className="flex items-center justify-center gap-2 pt-4">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="inline-flex items-center gap-1 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] px-3.5 py-2 text-sm font-medium text-[var(--color-text)] disabled:opacity-40 hover:bg-[var(--color-surface-muted)]"
          >
            <ChevronLeft className="w-4 h-4" />
            <span>Sebelumnya</span>
          </button>
          <span className="px-3 text-sm text-[var(--color-text-muted)] tabular-nums">
            Halaman {page} dari {totalPages}
          </span>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            className="inline-flex items-center gap-1 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] px-3.5 py-2 text-sm font-medium text-[var(--color-text)] disabled:opacity-40 hover:bg-[var(--color-surface-muted)]"
          >
            <span>Berikutnya</span>
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      ) : null}
    </div>
  );
}
