import React, { useCallback, useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Edit3, Plus, Trash2 } from 'lucide-react';
import { apiFetch, ApiError } from '../../lib/api';
import { useApp } from '../../context/AppContext';
import type { Category } from '../../types';

export function AdminCategoriesView() {
  const { notify, refreshBootstrap } = useApp();
  const [categories, setCategories] = useState<Category[]>([]);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [editingId, setEditingId] = useState<number | null>(null);

  const loadCats = useCallback(async () => {
    const res = await apiFetch<{ categories: Category[] }>('/api/admin/categories');
    setCategories(res.categories);
  }, []);

  useEffect(() => {
    void loadCats();
  }, [loadCats]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editingId) {
        await apiFetch(`/api/admin/categories/${editingId}`, {
          method: 'PUT',
          body: JSON.stringify({ name, description }),
        });
        notify('Kategori diperbarui.', 'success');
      } else {
        await apiFetch('/api/admin/categories', {
          method: 'POST',
          body: JSON.stringify({ name, description }),
        });
        notify('Kategori baru ditambahkan.', 'success');
      }
      setName('');
      setDescription('');
      setEditingId(null);
      await loadCats();
      await refreshBootstrap();
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Gagal menyimpan kategori.', 'error');
    }
  };

  const moveCategory = async (index: number, delta: number) => {
    const target = index + delta;
    if (target < 0 || target >= categories.length) return;
    const copy = [...categories];
    const [moved] = copy.splice(index, 1);
    copy.splice(target, 0, moved);
    setCategories(copy);
    try {
      await apiFetch('/api/admin/categories/reorder', {
        method: 'PUT',
        body: JSON.stringify({ orderedIds: copy.map((c) => c.id) }),
      });
      await refreshBootstrap();
    } catch {
      void loadCats();
    }
  };

  const handleDelete = async (id: number) => {
    try {
      await apiFetch(`/api/admin/categories/${id}`, { method: 'DELETE' });
      notify('Kategori dihapus.', 'success');
      await loadCats();
      await refreshBootstrap();
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Gagal menghapus kategori.', 'error');
    }
  };

  return (
    <div className="space-y-8">
      <div>
        <h2 className="font-display text-2xl font-bold text-[var(--color-text)]">
          Kelola Kategori
        </h2>
        <p className="mt-1 text-sm text-[var(--color-text-muted)]">
          Tambah, ubah, hapus, dan atur urutan kategori materi presentasi.
        </p>
      </div>

      <form
        onSubmit={handleSubmit}
        className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-6 grid grid-cols-1 md:grid-cols-12 gap-4 items-end"
      >
        <div className="md:col-span-4">
          <label className="block text-xs font-medium text-[var(--color-text-muted)] mb-1">
            Nama Kategori
          </label>
          <input
            type="text"
            required
            minLength={2}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Contoh: Keuangan"
            className="w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] px-3.5 py-2 text-sm text-[var(--color-text)]"
          />
        </div>
        <div className="md:col-span-5">
          <label className="block text-xs font-medium text-[var(--color-text-muted)] mb-1">
            Deskripsi Singkat
          </label>
          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Keterangan topik kategori..."
            className="w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] px-3.5 py-2 text-sm text-[var(--color-text)]"
          />
        </div>
        <div className="md:col-span-3 flex gap-2">
          <button
            type="submit"
            className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-[var(--color-primary)] px-4 py-2 text-sm font-semibold text-white"
          >
            <Plus className="w-4 h-4" />
            <span>{editingId ? 'Simpan' : 'Tambah'}</span>
          </button>
          {editingId ? (
            <button
              type="button"
              onClick={() => {
                setEditingId(null);
                setName('');
                setDescription('');
              }}
              className="rounded-xl border border-[var(--color-border)] px-3 py-2 text-sm text-[var(--color-text)]"
            >
              Batal
            </button>
          ) : null}
        </div>
      </form>

      <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] divide-y divide-[var(--color-border)]">
        {categories.map((cat, idx) => (
          <div
            key={cat.id}
            className="flex flex-wrap items-center justify-between gap-4 px-5 py-4"
          >
            <div>
              <p className="font-semibold text-[var(--color-text)]">
                {cat.name}{' '}
                <span className="ml-2 text-xs font-mono tabular-nums text-[var(--color-text-muted)]">
                  ({cat.presentation_count ?? 0} PPT)
                </span>
              </p>
              {cat.description ? (
                <p className="text-xs text-[var(--color-text-muted)] mt-0.5">{cat.description}</p>
              ) : null}
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={idx === 0}
                onClick={() => void moveCategory(idx, -1)}
                className="rounded-lg border border-[var(--color-border)] p-1.5 text-[var(--color-text)] disabled:opacity-30"
                title="Naikkan urutan"
              >
                <ArrowUp className="w-4 h-4" />
              </button>
              <button
                type="button"
                disabled={idx === categories.length - 1}
                onClick={() => void moveCategory(idx, 1)}
                className="rounded-lg border border-[var(--color-border)] p-1.5 text-[var(--color-text)] disabled:opacity-30"
                title="Turunkan urutan"
              >
                <ArrowDown className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditingId(cat.id);
                  setName(cat.name);
                  setDescription(cat.description || '');
                }}
                className="rounded-lg border border-[var(--color-border)] p-1.5 text-[var(--color-text)]"
                title="Edit"
              >
                <Edit3 className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => void handleDelete(cat.id)}
                className="rounded-lg border border-rose-300 dark:border-rose-800 p-1.5 text-rose-600 dark:text-rose-400"
                title="Hapus"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
