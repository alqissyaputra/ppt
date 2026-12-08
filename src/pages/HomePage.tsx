import { useEffect, useState } from 'react';
import { ArrowRight, UploadCloud } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { apiFetch } from '../lib/api';
import {
  fetchPublicCategoriesFromFirestore,
  fetchPublicPresentationsFromFirestore,
  isBackendUnavailableError,
} from '../lib/firestoreSync';
import { PresentationCard } from '../components/PresentationCard';
import type { Category, Presentation } from '../types';

export function HomePage() {
  const { user, settings, stats, navigate, openAuthModal } = useApp();
  const [featured, setFeatured] = useState<Presentation[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [heroImgError, setHeroImgError] = useState(false);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const [presRes, catRes] = await Promise.all([
          apiFetch<{ items: Presentation[] }>('/api/presentations?limit=6&sort=newest'),
          apiFetch<{ categories: Category[] }>('/api/public/categories'),
        ]);
        if (!active) return;
        setFeatured(presRes.items);
        setCategories(catRes.categories);
      } catch (err) {
        if (isBackendUnavailableError(err) && active) {
          const [fbPres, fbCats] = await Promise.all([
            fetchPublicPresentationsFromFirestore({ sort: 'newest', limitCount: 6 }),
            fetchPublicCategoriesFromFirestore(),
          ]);
          if (active) {
            setFeatured(fbPres);
            setCategories(fbCats);
          }
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-10 sm:py-14 space-y-16">
      {/* Split-Screen Editorial Hero */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-stretch">
        <div className="lg:col-span-7 flex flex-col justify-center space-y-6">
          <p className="text-sm font-medium text-[var(--color-primary)]">
            Kurasi Materi Presentasi PowerPoint
          </p>
          <h1
            className="font-display font-extrabold tracking-tight text-[var(--color-text)] leading-[1.08]"
            style={{
              fontSize: 'clamp(2.25rem, 4vw, 3.5rem)',
              textWrap: 'balance',
            }}
          >
            Temukan, Tinjau, dan Bagikan Slide Presentasi Berkualitas
          </h1>
          <p className="text-base sm:text-lg text-[var(--color-text-muted)] leading-relaxed max-w-xl">
            {settings?.site_description ||
              'Platform galeri presentasi modern untuk mengunggah dek PowerPoint, mempratinjau setiap slide langsung di peramban, dan mengunduh materi siap pakai.'}
          </p>
          <div className="flex flex-wrap items-center gap-4 pt-2">
            <button
              type="button"
              onClick={() => navigate('/galeri')}
              className="inline-flex items-center gap-2 rounded-xl bg-[var(--color-primary)] px-6 py-3 text-sm font-semibold text-white hover:opacity-90 transition-opacity whitespace-nowrap shrink-0"
            >
              <span>Jelajahi Galeri PPT</span>
              <ArrowRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => (user ? navigate('/upload') : openAuthModal('register'))}
              className="inline-flex items-center gap-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] px-5 py-3 text-sm font-semibold text-[var(--color-text)] hover:bg-[var(--color-surface-muted)] transition-colors whitespace-nowrap shrink-0"
            >
              <UploadCloud className="w-4 h-4 text-[var(--color-primary)]" />
              <span>{user ? 'Unggah PPT Sekarang' : 'Daftar & Unggah PPT'}</span>
            </button>
          </div>
        </div>

        <div className="lg:col-span-5">
          <div className="h-full min-h-[260px] lg:min-h-[380px] rounded-2xl border border-[var(--color-border)] overflow-hidden bg-[var(--color-surface-muted)]">
            {!heroImgError ? (
              <img
                src={`${import.meta.env.BASE_URL}src/assets/images/hero_galeri_ppt_1796604269598.jpg`}
                alt="Susunan kartu dek presentasi modern di meja studio"
                referrerPolicy="no-referrer"
                onError={() => setHeroImgError(true)}
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center p-8 bg-gradient-to-br from-slate-900 to-blue-900 text-white">
                <p className="font-display text-2xl font-bold text-center">Galeri PPT</p>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Strip Metrik 3-Kolom di Bawah Hero */}
      <section className="grid grid-cols-1 sm:grid-cols-3 gap-6 border-y border-[var(--color-border)] py-8">
        <div>
          <p className="text-xs font-medium text-[var(--color-text-muted)]">Presentasi Tersedia</p>
          <p className="mt-1 font-display text-3xl font-bold text-[var(--color-text)] tabular-nums">
            {stats.totalPresentations.toLocaleString('id-ID')}
          </p>
        </div>
        <div>
          <p className="text-xs font-medium text-[var(--color-text-muted)]">Total Unduhan Materi</p>
          <p className="mt-1 font-display text-3xl font-bold text-[var(--color-text)] tabular-nums">
            {stats.totalDownloads.toLocaleString('id-ID')}
          </p>
        </div>
        <div>
          <p className="text-xs font-medium text-[var(--color-text-muted)]">Kategori Topik</p>
          <p className="mt-1 font-display text-3xl font-bold text-[var(--color-text)] tabular-nums">
            {stats.totalCategories.toLocaleString('id-ID')}
          </p>
        </div>
      </section>

      {/* Presentasi Terbaru & Unggulan */}
      <section className="space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="font-display text-2xl font-bold text-[var(--color-text)]">
              Presentasi Pilihan &amp; Terbaru
            </h2>
            <p className="mt-1 text-sm text-[var(--color-text-muted)]">
              Materi unggulan yang telah dikurasi dan siap ditinjau per slide.
            </p>
          </div>
          <button
            type="button"
            onClick={() => navigate('/galeri')}
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--color-primary)] hover:underline whitespace-nowrap"
          >
            <span>Lihat semua di Galeri</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>

        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {Array.from({ length: 3 }).map((_, idx) => (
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
        ) : featured.length === 0 ? (
          <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-10 text-center">
            <p className="font-display text-lg font-semibold text-[var(--color-text)]">
              Belum ada presentasi publik yang ditampilkan
            </p>
            <p className="mt-1 text-sm text-[var(--color-text-muted)]">
              Jadilah yang pertama mengunggah file PowerPoint ke galeri ini.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {featured.map((item) => (
              <PresentationCard key={item.id} item={item} />
            ))}
          </div>
        )}
      </section>

      {/* Kategori Materi */}
      <section className="space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="font-display text-2xl font-bold text-[var(--color-text)]">
              Jelajahi Berdasarkan Kategori
            </h2>
            <p className="mt-1 text-sm text-[var(--color-text-muted)]">
              Pilih bidang disiplin untuk menemukan referensi dek presentasi yang relevan.
            </p>
          </div>
          <button
            type="button"
            onClick={() => navigate('/kategori')}
            className="text-sm font-semibold text-[var(--color-primary)] hover:underline whitespace-nowrap"
          >
            Semua kategori
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {categories.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => navigate(`/galeri?category=${encodeURIComponent(cat.slug)}`)}
              className="group text-left rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-5 hover:border-[var(--color-primary)] transition-colors"
            >
              <div className="flex items-center justify-between gap-3">
                <h3 className="font-display text-base font-bold text-[var(--color-text)] group-hover:text-[var(--color-primary)] transition-colors">
                  {cat.name}
                </h3>
                <span className="text-xs font-mono tabular-nums text-[var(--color-text-muted)]">
                  {cat.presentation_count ?? 0} PPT
                </span>
              </div>
              {cat.description ? (
                <p className="mt-2 text-sm text-[var(--color-text-muted)] line-clamp-2">
                  {cat.description}
                </p>
              ) : null}
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
