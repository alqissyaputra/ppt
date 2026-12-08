import React, { useState } from 'react';
import { Loader2, X } from 'lucide-react';
import { apiFetch, ApiError } from '../lib/api';
import { syncPresentationToFirestore } from '../lib/firestoreSync';
import { useApp } from '../context/AppContext';
import type { Category, Presentation } from '../types';

interface EditPresentationModalProps {
  presentation: Presentation;
  categories: Category[];
  onClose: () => void;
  onSaved: () => void;
}

export function EditPresentationModal({
  presentation,
  categories,
  onClose,
  onSaved,
}: EditPresentationModalProps) {
  const { notify } = useApp();
  const [title, setTitle] = useState(presentation.title);
  const [description, setDescription] = useState(presentation.description);
  const [categoryId, setCategoryId] = useState(presentation.category_id);
  const [visibility, setVisibility] = useState<'public' | 'private'>(presentation.visibility);
  const [tags, setTags] = useState((presentation.tags || []).map((t) => t.name).join(', '));
  const [googleSlidesUrl, setGoogleSlidesUrl] = useState(presentation.external_url || '');
  const [saving, setSaving] = useState(false);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await apiFetch<{ presentation?: Presentation; message: string }>(
        `/api/presentations/${presentation.id}`,
        {
          method: 'PUT',
          body: JSON.stringify({
            title,
            description,
            category_id: categoryId,
            visibility,
            tags,
            ...(presentation.source_type === 'google_slides'
              ? { google_slides_url: googleSlidesUrl }
              : {}),
          }),
        }
      );
      if (res.presentation) {
        const catHint = categories.find((c) => c.id === res.presentation!.category_id);
        await syncPresentationToFirestore(res.presentation, catHint).catch((err) => {
          console.error('Sinkronisasi perubahan PPT ke Cloud gagal:', err);
        });
      }
      notify('Perubahan presentasi berhasil disimpan.', 'success');
      onSaved();
      onClose();
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Gagal menyimpan perubahan.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-lg rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-6 shadow-xl">
        <div className="flex items-center justify-between mb-5">
          <h3 className="font-display text-lg font-bold text-[var(--color-text)]">
            Edit Detail Presentasi
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[var(--color-text-muted)] hover:bg-[var(--color-surface-muted)]"
            aria-label="Tutup modal edit"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSave} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-[var(--color-text)] mb-1">
              Judul Presentasi
            </label>
            <input
              type="text"
              required
              minLength={3}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] px-4 py-2.5 text-sm text-[var(--color-text)] focus:border-[var(--color-primary)] focus:outline-none"
            />
          </div>

          {presentation.source_type === 'google_slides' ? (
            <div>
              <label className="block text-sm font-medium text-[var(--color-text)] mb-1">
                Tautan Google Slides
              </label>
              <input
                type="url"
                required
                value={googleSlidesUrl}
                onChange={(e) => setGoogleSlidesUrl(e.target.value)}
                placeholder="https://docs.google.com/presentation/d/..."
                className="w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] px-4 py-2.5 text-sm font-mono text-[var(--color-text)] focus:border-[var(--color-primary)] focus:outline-none"
              />
            </div>
          ) : null}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-[var(--color-text)] mb-1">
                Kategori
              </label>
              <select
                value={categoryId}
                onChange={(e) => setCategoryId(Number(e.target.value))}
                className="w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] px-3.5 py-2.5 text-sm text-[var(--color-text)] focus:border-[var(--color-primary)] focus:outline-none"
              >
                {categories
                  .filter((c) => !c.parent_id)
                  .flatMap((parent) => [
                    <option key={parent.id} value={parent.id}>
                      {parent.name}
                    </option>,
                    ...categories
                      .filter((sub) => sub.parent_id === parent.id)
                      .map((sub) => (
                        <option key={sub.id} value={sub.id}>
                          &nbsp;&nbsp;&mdash; {sub.name}
                        </option>
                      )),
                  ])}
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium text-[var(--color-text)] mb-1">
                Visibilitas
              </label>
              <select
                value={visibility}
                onChange={(e) => setVisibility(e.target.value as 'public' | 'private')}
                className="w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] px-3.5 py-2.5 text-sm text-[var(--color-text)] focus:border-[var(--color-primary)] focus:outline-none"
              >
                <option value="public">Publik (Tampil di Galeri)</option>
                <option value="private">Privat (Hanya Saya)</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-[var(--color-text)] mb-1">
              Tag (pisahkan dengan koma)
            </label>
            <input
              type="text"
              value={tags}
              onChange={(e) => setTags(e.target.value)}
              placeholder="Contoh: Bisnis, Strategi, Laporan"
              className="w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] px-4 py-2.5 text-sm text-[var(--color-text)] focus:border-[var(--color-primary)] focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-[var(--color-text)] mb-1">
              Deskripsi
            </label>
            <textarea
              required
              minLength={10}
              rows={4}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] px-4 py-2.5 text-sm text-[var(--color-text)] focus:border-[var(--color-primary)] focus:outline-none"
            />
          </div>

          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-[var(--color-border)] px-4 py-2 text-sm font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-muted)]"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-xl bg-[var(--color-primary)] px-5 py-2 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-60"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
              <span>Simpan Perubahan</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
