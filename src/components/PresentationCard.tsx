import { useState } from 'react';
import { Download, Eye, FileSliders, Heart, Star } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { ApiError, apiFetch } from '../lib/api';
import { syncFavoriteToFirestore } from '../lib/firestoreSync';
import type { Presentation } from '../types';

interface PresentationCardProps {
  item: Presentation;
  onFavoriteChanged?: (id: number, favorited: boolean) => void;
}

export function PresentationCard({ item, onFavoriteChanged }: PresentationCardProps) {
  const { user, navigate, openAuthModal, notify } = useApp();
  const [imgError, setImgError] = useState(false);
  const [favorited, setFavorited] = useState(item.is_favorited);
  const [favPending, setFavPending] = useState(false);

  const handleToggleFavorite = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!user) {
      openAuthModal('login');
      return;
    }
    if (favPending) return;
    setFavPending(true);
    try {
      const res = await apiFetch<{ favorited: boolean; message: string }>(
        `/api/presentations/${item.id}/favorite`,
        { method: 'POST' }
      );
      setFavorited(res.favorited);
      onFavoriteChanged?.(item.id, res.favorited);
      void syncFavoriteToFirestore(item, res.favorited).catch((err) => {
        console.error('Sinkronisasi favorit ke Cloud gagal:', err);
      });
      notify(res.message, 'success');
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Gagal memperbarui favorit.', 'error');
    } finally {
      setFavPending(false);
    }
  };

  return (
    <article
      onClick={() => navigate(`/presentasi/${item.slug}`)}
      className="group cursor-pointer rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] overflow-hidden transition-transform duration-200 hover:-translate-y-0.5"
    >
      {/* Thumbnail Slide 1 dengan fallback CSS/SVG tahan gagal */}
      <div className="relative aspect-[4/3] w-full overflow-hidden bg-[var(--color-surface-muted)] border-b border-[var(--color-border)]">
        {item.thumbnail_path && !imgError ? (
          <img
            src={item.thumbnail_path}
            alt={item.title}
            referrerPolicy="no-referrer"
            onError={() => setImgError(true)}
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
          />
        ) : (
          <div className="flex h-full w-full flex-col justify-between p-5 bg-gradient-to-br from-slate-900 to-blue-900 text-white">
            <FileSliders className="w-7 h-7 text-sky-300" />
            <div>
              <p className="text-xs font-mono text-sky-200 mb-1">
                {item.source_type === 'google_slides' ? 'Google Slides' : `${item.slide_count} Slide`}
              </p>
              <p className="font-display text-base font-bold line-clamp-2">{item.title}</p>
            </div>
          </div>
        )}

        <button
          type="button"
          onClick={handleToggleFavorite}
          aria-label={favorited ? 'Hapus dari favorit' : 'Tambah ke favorit'}
          className={`absolute top-3 right-3 rounded-lg p-2 backdrop-blur-sm transition-colors ${
            favorited
              ? 'bg-rose-600 text-white'
              : 'bg-black/45 text-white hover:bg-black/65'
          }`}
        >
          <Heart className={`w-4 h-4 ${favorited ? 'fill-current' : ''}`} />
        </button>
      </div>

      {/* Konten Kartu: Zero-Pill Metadata (teks bersih dengan pemisah ·) */}
      <div className="p-5 space-y-2.5">
        <div className="flex items-center gap-2 text-xs text-[var(--color-text-muted)]">
          <span className="font-medium text-[var(--color-primary)] truncate">
            {item.parent_category_name
              ? `${item.parent_category_name} / ${item.category_name}`
              : item.category_name}
          </span>
          <span aria-hidden="true">&middot;</span>
          <span className="tabular-nums">
            {item.source_type === 'google_slides' ? 'Google Slides' : `${item.slide_count} slide`}
          </span>
          {item.is_featured === 1 ? (
            <>
              <span aria-hidden="true">&middot;</span>
              <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400 font-medium">
                <Star className="w-3 h-3 fill-current" />
                Unggulan
              </span>
            </>
          ) : null}
        </div>

        <h3 className="font-display text-base font-bold text-[var(--color-text)] leading-snug line-clamp-2 group-hover:text-[var(--color-primary)] transition-colors">
          {item.title}
        </h3>

        <p className="text-sm text-[var(--color-text-muted)] line-clamp-2 leading-relaxed">
          {item.description}
        </p>

        <div className="pt-2 border-t border-[var(--color-border)] flex items-center justify-between text-xs text-[var(--color-text-muted)]">
          <span className="truncate max-w-[140px]">{item.author_name}</span>
          <div className="flex items-center gap-3 tabular-nums shrink-0">
            <span className="inline-flex items-center gap-1">
              <Eye className="w-3.5 h-3.5" />
              {item.view_count}
            </span>
            <span className="inline-flex items-center gap-1">
              <Download className="w-3.5 h-3.5" />
              {item.download_count}
            </span>
          </div>
        </div>
      </div>
    </article>
  );
}
