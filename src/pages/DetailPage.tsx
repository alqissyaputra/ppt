import { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  FileText,
  Heart,
  Maximize2,
  Share2,
  Trash2,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { ApiError, apiFetch } from '../lib/api';
import {
  deletePresentationFromFirestore,
  fetchPresentationDetailFromFirestore,
  fetchPublicCategoriesFromFirestore,
  isBackendUnavailableError,
  syncFavoriteToFirestore,
} from '../lib/firestoreSync';
import { parseGoogleSlidesUrl } from '../lib/googleSlides';
import { formatBytes, formatDateId } from '../lib/theme';
import { EditPresentationModal } from '../components/EditPresentationModal';
import type { Category, Presentation } from '../types';

export function DetailPage({ slugOrId }: { slugOrId: string }) {
  const { user, navigate, openAuthModal, notify } = useApp();
  const [item, setItem] = useState<Presentation | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [activeSlideIdx, setActiveSlideIdx] = useState(0);
  const [fullscreen, setFullscreen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadDetail = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [detailRes, catRes] = await Promise.all([
        apiFetch<{ presentation: Presentation }>(`/api/presentations/${encodeURIComponent(slugOrId)}`),
        apiFetch<{ categories: Category[] }>('/api/public/categories'),
      ]);
      setItem(detailRes.presentation);
      setCategories(catRes.categories);
      setActiveSlideIdx(0);
    } catch (err) {
      if (isBackendUnavailableError(err)) {
        const [fbPres, fbCats] = await Promise.all([
          fetchPresentationDetailFromFirestore(slugOrId),
          fetchPublicCategoriesFromFirestore(),
        ]);
        if (fbPres) {
          setItem(fbPres);
          setCategories(fbCats);
          setActiveSlideIdx(0);
          return;
        }
      }
      setErrorMsg(
        err instanceof ApiError ? err.message : 'Gagal memuat detail presentasi.'
      );
    } finally {
      setLoading(false);
    }
  }, [slugOrId]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  const slides = item?.slides && item.slides.length > 0 ? item.slides : [];
  const isGoogleSlides = item?.source_type === 'google_slides';
  const parsedGoogle = item?.external_url ? parseGoogleSlidesUrl(item.external_url) : null;
  const safeEmbedUrl = parsedGoogle?.embedUrl || (item?.embed_url?.startsWith('https://docs.google.com/presentation/') ? item.embed_url : null);
  const safeExternalUrl = parsedGoogle?.externalUrl || (item?.external_url?.startsWith('https://docs.google.com/presentation/') ? item.external_url : null);
  const canExportPptx = Boolean(parsedGoogle && !parsedGoogle.isPublished);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setFullscreen(false);
        return;
      }
      if (isGoogleSlides || slides.length === 0) return;
      if (e.key === 'ArrowRight') {
        setActiveSlideIdx((i) => Math.min(slides.length - 1, i + 1));
      } else if (e.key === 'ArrowLeft') {
        setActiveSlideIdx((i) => Math.max(0, i - 1));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [slides.length, isGoogleSlides]);

  const handleFavorite = async () => {
    if (!item) return;
    if (!user) {
      openAuthModal('login');
      return;
    }
    try {
      const res = await apiFetch<{ favorited: boolean; message: string }>(
        `/api/presentations/${item.id}/favorite`,
        { method: 'POST' }
      );
      setItem({ ...item, is_favorited: res.favorited });
      void syncFavoriteToFirestore(item, res.favorited).catch((err) => {
        console.error('Sinkronisasi favorit ke Cloud gagal:', err);
      });
      notify(res.message, 'success');
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Gagal memperbarui favorit.', 'error');
    }
  };

  const handleShare = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      notify('Tautan presentasi berhasil disalin ke papan klip.', 'success');
    } catch {
      notify('Salin URL dari bilah alamat browser untuk membagikan.', 'info');
    }
  };

  const handleDownload = () => {
    if (!item) return;
    setItem({ ...item, download_count: item.download_count + 1 });
    const link = document.createElement('a');
    link.href = `/api/presentations/${item.id}/download`;
    if (!isGoogleSlides) {
      link.download = item.file_name;
    }
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    notify(
      isGoogleSlides
        ? 'Mengekspor Google Slides sebagai berkas PPTX...'
        : 'Mengunduh file presentasi...',
      'success'
    );
  };

  const handleDelete = async () => {
    if (!item) return;
    try {
      await apiFetch(`/api/presentations/${item.id}`, { method: 'DELETE' });
      await deletePresentationFromFirestore(item.id).catch((err) => {
        console.error('Hapus PPT di Cloud gagal:', err);
      });
      notify('Presentasi berhasil dihapus.', 'success');
      navigate('/ppt-saya');
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Gagal menghapus presentasi.', 'error');
    }
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 py-10 space-y-6 animate-pulse">
        <div className="h-6 w-36 rounded bg-[var(--color-surface-muted)]" />
        <div className="aspect-[16/9] w-full rounded-2xl bg-[var(--color-surface-muted)]" />
      </div>
    );
  }

  if (errorMsg || !item) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 text-center space-y-4">
        <h1 className="font-display text-2xl font-bold text-[var(--color-text)]">
          Presentasi Tidak Dapat Dibuka
        </h1>
        <p className="text-sm text-[var(--color-text-muted)]">
          {errorMsg || 'Materi yang Anda cari tidak tersedia.'}
        </p>
        <button
          type="button"
          onClick={() => navigate('/galeri')}
          className="rounded-xl bg-[var(--color-primary)] px-5 py-2.5 text-sm font-semibold text-white"
        >
          Kembali ke Galeri PPT
        </button>
      </div>
    );
  }

  const currentSlide = slides[activeSlideIdx];
  const isOwnerOrAdmin = user && (user.id === item.user_id || user.role === 'admin');

  const SlideStage = ({ isFull }: { isFull: boolean }) => (
    <div
      className={`relative flex flex-col justify-between overflow-hidden bg-gradient-to-br from-slate-900 via-slate-900 to-blue-950 text-white ${
        isFull
          ? 'h-full w-full p-8 sm:p-14'
          : 'aspect-[16/9] w-full rounded-2xl border border-[var(--color-border)] p-6 sm:p-12'
      }`}
    >
      {/* Background Cover Thumbnail tipis pada Slide 1 apabila tersedia */}
      {activeSlideIdx === 0 && item.thumbnail_path ? (
        <img
          src={item.thumbnail_path}
          alt={item.title}
          referrerPolicy="no-referrer"
          className="absolute inset-0 h-full w-full object-cover opacity-20 pointer-events-none"
        />
      ) : null}

      <div className="relative z-10 flex items-center justify-between text-xs font-mono text-sky-300/90">
        <span>{item.category_name}</span>
        <span className="tabular-nums">
          SLIDE {String(activeSlideIdx + 1).padStart(2, '0')} / {String(slides.length || 1).padStart(2, '0')}
        </span>
      </div>

      <div className="relative z-10 my-auto max-w-3xl space-y-4">
        <h2
          className={`font-display font-bold leading-tight text-white ${
            isFull ? 'text-2xl sm:text-4xl' : 'text-xl sm:text-3xl'
          }`}
        >
          {currentSlide?.title || item.title}
        </h2>
        {currentSlide?.body && currentSlide.body.length > 0 ? (
          <ul className="space-y-2.5 text-slate-200 text-sm sm:text-base leading-relaxed">
            {currentSlide.body.map((line, i) => (
              <li key={i} className="flex items-start gap-2.5">
                <span className="mt-2 h-1.5 w-1.5 rounded-full bg-sky-400 shrink-0" />
                <span>{line}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-slate-300 text-sm sm:text-base">{item.description}</p>
        )}
      </div>

      <div className="relative z-10 flex items-center justify-between pt-4 border-t border-white/10 text-xs text-slate-300">
        <span>{item.author_name}</span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={activeSlideIdx <= 0}
            onClick={() => setActiveSlideIdx((i) => Math.max(0, i - 1))}
            className="rounded-lg bg-white/10 p-2 hover:bg-white/20 disabled:opacity-30 transition-colors"
            aria-label="Slide sebelumnya"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            disabled={activeSlideIdx >= slides.length - 1}
            onClick={() => setActiveSlideIdx((i) => Math.min(slides.length - 1, i + 1))}
            className="rounded-lg bg-white/10 p-2 hover:bg-white/20 disabled:opacity-30 transition-colors"
            aria-label="Slide berikutnya"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
          {!isFull ? (
            <button
              type="button"
              onClick={() => setFullscreen(true)}
              className="rounded-lg bg-white/10 p-2 hover:bg-white/20 transition-colors"
              aria-label="Tampilan layar penuh"
            >
              <Maximize2 className="w-4 h-4" />
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );

  return (
    <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 py-8 sm:py-12 space-y-8">
      <button
        type="button"
        onClick={() => navigate('/galeri')}
        className="inline-flex items-center gap-2 text-sm font-medium text-[var(--color-text-muted)] hover:text-[var(--color-text)] transition-colors"
      >
        <ArrowLeft className="w-4 h-4" />
        <span>Kembali ke Galeri</span>
      </button>

      {/* Pratinjau Slide: Google Slides iframe atau Carousel PPTX */}
      {isGoogleSlides && safeEmbedUrl ? (
        <div className="space-y-3">
          <div className="aspect-[16/9] w-full overflow-hidden rounded-2xl border border-[var(--color-border)] bg-slate-950">
            <iframe
              src={safeEmbedUrl}
              title={item.title}
              allowFullScreen
              className="h-full w-full border-0"
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-2.5 text-xs text-[var(--color-text-muted)]">
            <span>
              Pratinjau interaktif Google Slides &middot; Gunakan kontrol di dalam frame untuk berpindah slide.
            </span>
            <div className="flex items-center gap-2 shrink-0">
              {safeExternalUrl ? (
                <a
                  href={safeExternalUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--color-border)] px-3 py-1.5 font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-muted)] whitespace-nowrap"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Buka di Google Slides</span>
                </a>
              ) : null}
              <button
                type="button"
                onClick={() => setFullscreen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--color-border)] px-3 py-1.5 font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-muted)] whitespace-nowrap"
              >
                <Maximize2 className="w-3.5 h-3.5" />
                <span>Layar Penuh</span>
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <SlideStage isFull={false} />

          {slides.length > 1 ? (
            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              {slides.map((s, idx) => (
                <button
                  key={s.index}
                  type="button"
                  onClick={() => setActiveSlideIdx(idx)}
                  className={`shrink-0 rounded-xl border px-3.5 py-2 text-left transition-colors ${
                    idx === activeSlideIdx
                      ? 'border-[var(--color-primary)] bg-[var(--color-primary)] text-white'
                      : 'border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text)] hover:bg-[var(--color-surface-muted)]'
                  }`}
                >
                  <span className="block text-[11px] font-mono opacity-80">
                    Slide {String(idx + 1).padStart(2, '0')}
                  </span>
                  <span className="block text-xs font-medium max-w-[140px] truncate">
                    {s.title}
                  </span>
                </button>
              ))}
            </div>
          ) : null}

          {currentSlide?.notes ? (
            <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-3 text-xs text-[var(--color-text-muted)]">
              <span className="font-semibold text-[var(--color-text)]">Catatan Pembicara: </span>
              {currentSlide.notes}
            </div>
          ) : null}
        </div>
      )}

      {/* Informasi Lengkap & Aksi */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <div className="lg:col-span-8 space-y-6">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--color-text-muted)]">
              <button
                type="button"
                onClick={() =>
                  navigate(`/galeri?category=${encodeURIComponent(item.category_slug)}`)
                }
                className="font-semibold text-[var(--color-primary)] hover:underline"
              >
                {item.category_name}
              </button>
              <span aria-hidden="true">&middot;</span>
              <span>Diunggah {formatDateId(item.created_at)}</span>
              <span aria-hidden="true">&middot;</span>
              <span className="tabular-nums">
                {isGoogleSlides ? 'Google Slides' : `${item.slide_count} slide`}
              </span>
              {item.visibility === 'private' ? (
                <>
                  <span aria-hidden="true">&middot;</span>
                  <span className="font-medium text-amber-600 dark:text-amber-400">Privat</span>
                </>
              ) : null}
            </div>

            <h1 className="font-display text-2xl sm:text-3xl font-bold text-[var(--color-text)] leading-tight">
              {item.title}
            </h1>
          </div>

          <p className="text-base text-[var(--color-text-muted)] leading-relaxed whitespace-pre-line">
            {item.description}
          </p>

          {item.tags && item.tags.length > 0 ? (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-[var(--color-text-muted)] pt-2">
              <span className="font-medium text-[var(--color-text)]">Tag:</span>
              {item.tags.map((t, idx) => (
                <span key={t.id} className="inline-flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => navigate(`/galeri?tag=${encodeURIComponent(t.slug)}`)}
                    className="hover:text-[var(--color-primary)] hover:underline transition-colors"
                  >
                    {t.name}
                  </button>
                  {idx < item.tags.length - 1 ? <span aria-hidden="true">/</span> : null}
                </span>
              ))}
            </div>
          ) : null}

          {isOwnerOrAdmin ? (
            <div className="pt-4 border-t border-[var(--color-border)] flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => setEditOpen(true)}
                className="inline-flex items-center gap-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-2 text-sm font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-muted)]"
              >
                <Edit3 className="w-4 h-4" />
                <span>Edit Presentasi</span>
              </button>

              {confirmDelete ? (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleDelete}
                    className="rounded-xl bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-700"
                  >
                    Ya, Hapus Permanen
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="rounded-xl border border-[var(--color-border)] px-3 py-2 text-sm text-[var(--color-text)]"
                  >
                    Batal
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="inline-flex items-center gap-2 rounded-xl border border-rose-300 dark:border-rose-800 px-4 py-2 text-sm font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>Hapus</span>
                </button>
              )}
            </div>
          ) : null}
        </div>

        {/* Panel Aksi & Statistik Berkas */}
        <aside className="lg:col-span-4 rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-6 space-y-5">
          {isGoogleSlides ? (
            <div className="space-y-2.5">
              {safeExternalUrl ? (
                <a
                  href={safeExternalUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[var(--color-primary)] px-5 py-3 text-sm font-semibold text-white hover:opacity-90 transition-opacity whitespace-nowrap"
                >
                  <ExternalLink className="w-4 h-4" />
                  <span>Buka di Google Slides</span>
                </a>
              ) : null}
              {canExportPptx ? (
                <button
                  type="button"
                  onClick={handleDownload}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-[var(--color-border)] px-5 py-2.5 text-sm font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-muted)] transition-colors whitespace-nowrap"
                >
                  <Download className="w-4 h-4" />
                  <span>Unduh sebagai PPTX</span>
                </button>
              ) : null}
            </div>
          ) : (
            <button
              type="button"
              onClick={handleDownload}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[var(--color-primary)] px-5 py-3 text-sm font-semibold text-white hover:opacity-90 transition-opacity whitespace-nowrap"
            >
              <Download className="w-4 h-4" />
              <span>Unduh Presentasi</span>
            </button>
          )}

          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={handleFavorite}
              className={`inline-flex items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-sm font-medium transition-colors ${
                item.is_favorited
                  ? 'border-rose-500 bg-rose-50 dark:bg-rose-950/30 text-rose-600 dark:text-rose-400'
                  : 'border-[var(--color-border)] text-[var(--color-text)] hover:bg-[var(--color-surface-muted)]'
              }`}
            >
              <Heart className={`w-4 h-4 ${item.is_favorited ? 'fill-current' : ''}`} />
              <span>{item.is_favorited ? 'Tersimpan' : 'Favorit'}</span>
            </button>

            <button
              type="button"
              onClick={handleShare}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-[var(--color-border)] px-3 py-2.5 text-sm font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-muted)] transition-colors"
            >
              <Share2 className="w-4 h-4" />
              <span>Bagikan</span>
            </button>
          </div>

          {item.pdf_preview_path ? (
            <a
              href={item.pdf_preview_path}
              target="_blank"
              rel="noreferrer"
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-[var(--color-border)] px-4 py-2.5 text-sm font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-muted)]"
            >
              <FileText className="w-4 h-4" />
              <span>Buka Pratinjau PDF</span>
            </a>
          ) : null}

          <dl className="pt-4 border-t border-[var(--color-border)] space-y-3 text-sm">
            <div className="flex justify-between gap-4">
              <dt className="text-[var(--color-text-muted)]">Pengunggah</dt>
              <dd className="font-medium text-[var(--color-text)] text-right">{item.author_name}</dd>
            </div>
            {isGoogleSlides ? (
              <div className="flex justify-between gap-4">
                <dt className="text-[var(--color-text-muted)]">Sumber</dt>
                <dd className="font-medium text-[var(--color-text)] text-right">Google Slides</dd>
              </div>
            ) : (
              <>
                <div className="flex justify-between gap-4">
                  <dt className="text-[var(--color-text-muted)]">Nama Berkas</dt>
                  <dd className="font-mono text-xs text-[var(--color-text)] truncate max-w-[170px]">
                    {item.file_name}
                  </dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt className="text-[var(--color-text-muted)]">Ukuran Berkas</dt>
                  <dd className="font-mono tabular-nums text-[var(--color-text)]">
                    {formatBytes(item.file_size)}
                  </dd>
                </div>
              </>
            )}
            <div className="flex justify-between gap-4">
              <dt className="text-[var(--color-text-muted)]">Dilihat</dt>
              <dd className="inline-flex items-center gap-1.5 font-mono tabular-nums text-[var(--color-text)]">
                <Eye className="w-3.5 h-3.5 text-[var(--color-text-muted)]" />
                {item.view_count}
              </dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-[var(--color-text-muted)]">Diunduh</dt>
              <dd className="inline-flex items-center gap-1.5 font-mono tabular-nums text-[var(--color-text)]">
                <Download className="w-3.5 h-3.5 text-[var(--color-text-muted)]" />
                {item.download_count}
              </dd>
            </div>
          </dl>
        </aside>
      </div>

      {/* Modal Fullscreen Slide / Google Slides */}
      {fullscreen ? (
        <div
          className="fixed inset-0 z-50 bg-black flex flex-col"
          role="dialog"
          aria-modal="true"
        >
          <button
            type="button"
            onClick={() => setFullscreen(false)}
            className="absolute top-4 right-4 z-50 rounded-lg bg-white/15 p-2.5 text-white hover:bg-white/25"
            aria-label="Keluar dari layar penuh"
          >
            <X className="w-5 h-5" />
          </button>
          {isGoogleSlides && safeEmbedUrl ? (
            <iframe
              src={safeEmbedUrl}
              title={item.title}
              allowFullScreen
              className="h-full w-full border-0"
            />
          ) : (
            <SlideStage isFull={true} />
          )}
        </div>
      ) : null}

      {editOpen ? (
        <EditPresentationModal
          presentation={item}
          categories={categories}
          onClose={() => setEditOpen(false)}
          onSaved={() => void loadDetail()}
        />
      ) : null}
    </div>
  );
}
