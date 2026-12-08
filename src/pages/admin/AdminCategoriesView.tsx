import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, CornerDownRight, Edit3, FolderPlus, Plus, Trash2 } from 'lucide-react';
import { apiFetch, ApiError } from '../../lib/api';
import {
  deleteCategoryFromFirestore,
  syncCategoryToFirestore,
} from '../../lib/firestoreSync';
import { useApp } from '../../context/AppContext';
import type { Category } from '../../types';

export function AdminCategoriesView() {
  const { notify, refreshBootstrap } = useApp();
  const [categories, setCategories] = useState<Category[]>([]);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [parentId, setParentId] = useState<number | ''>('');
  const [editingId, setEditingId] = useState<number | null>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);

  const loadCats = useCallback(async () => {
    const res = await apiFetch<{ categories: Category[] }>('/api/admin/categories');
    setCategories(res.categories);
  }, []);

  useEffect(() => {
    void loadCats();
  }, [loadCats]);

  const topCategories = useMemo(
    () =>
      categories
        .filter((c) => !c.parent_id)
        .sort((a, b) => a.sort_order - b.sort_order || a.id - b.id),
    [categories]
  );

  const childrenByParent = useMemo(() => {
    const map = new Map<number, Category[]>();
    for (const c of categories) {
      if (c.parent_id) {
        const list = map.get(c.parent_id) || [];
        list.push(c);
        map.set(c.parent_id, list);
      }
    }
    for (const [key, list] of map.entries()) {
      map.set(
        key,
        [...list].sort((a, b) => a.sort_order - b.sort_order || a.id - b.id)
      );
    }
    return map;
  }, [categories]);

  const editingTargetHasChildren = Boolean(
    editingId && (childrenByParent.get(editingId)?.length || 0) > 0
  );

  const resetForm = () => {
    setEditingId(null);
    setName('');
    setDescription('');
    setParentId('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload = {
      name,
      description,
      parent_id: parentId === '' ? null : Number(parentId),
    };
    try {
      if (editingId) {
        const res = await apiFetch<{ category?: Category; message: string }>(
          `/api/admin/categories/${editingId}`,
          {
            method: 'PUT',
            body: JSON.stringify(payload),
          }
        );
        if (res.category) {
          await syncCategoryToFirestore(res.category).catch((err) => {
            console.error('Sinkronisasi kategori ke Cloud gagal:', err);
          });
        }
        notify('Kategori berhasil diperbarui.', 'success');
      } else {
        const res = await apiFetch<{ category?: Category; message: string }>('/api/admin/categories', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        if (res.category) {
          await syncCategoryToFirestore(res.category).catch((err) => {
            console.error('Sinkronisasi kategori ke Cloud gagal:', err);
          });
        }
        notify(res.message, 'success');
      }
      resetForm();
      await loadCats();
      await refreshBootstrap();
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Gagal menyimpan kategori.', 'error');
    }
  };

  const moveGroup = async (list: Category[], index: number, delta: number) => {
    const target = index + delta;
    if (target < 0 || target >= list.length) return;
    const copy = [...list];
    const [moved] = copy.splice(index, 1);
    copy.splice(target, 0, moved);

    // Susun urutan penuh yang stabil untuk disimpan
    const updatedOrderIds: number[] = [];
    const topOrdered = list === topCategories ? copy : topCategories;
    for (const parent of topOrdered) {
      updatedOrderIds.push(parent.id);
      const kids =
        list !== topCategories && parent.id === list[0]?.parent_id
          ? copy
          : childrenByParent.get(parent.id) || [];
      for (const kid of kids) {
        updatedOrderIds.push(kid.id);
      }
    }

    try {
      await apiFetch('/api/admin/categories/reorder', {
        method: 'PUT',
        body: JSON.stringify({ orderedIds: updatedOrderIds }),
      });
      const fresh = await apiFetch<{ categories: Category[] }>('/api/admin/categories');
      setCategories(fresh.categories);
      for (const c of fresh.categories) {
        await syncCategoryToFirestore(c).catch(() => {});
      }
      await refreshBootstrap();
    } catch {
      void loadCats();
    }
  };

  const handleDelete = async (id: number) => {
    try {
      await apiFetch(`/api/admin/categories/${id}`, { method: 'DELETE' });
      await deleteCategoryFromFirestore(id).catch((err) => {
        console.error('Hapus kategori di Cloud gagal:', err);
      });
      notify('Kategori dihapus.', 'success');
      await loadCats();
      await refreshBootstrap();
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Gagal menghapus kategori.', 'error');
    }
  };

  const startAddSubcategory = (parent: Category) => {
    setEditingId(null);
    setName('');
    setDescription('');
    setParentId(parent.id);
    window.setTimeout(() => nameInputRef.current?.focus(), 50);
  };

  return (
    <div className="space-y-8">
      <div>
        <h2 className="font-display text-2xl font-bold text-[var(--color-text)]">
          Kelola Kategori &amp; Sub Kategori
        </h2>
        <p className="mt-1 text-sm text-[var(--color-text-muted)]">
          Tambah kategori utama maupun sub kategori di bawahnya (contoh: Pendidikan &rarr; Pendidikan Sejarah, Sosiologi).
        </p>
      </div>

      <form
        onSubmit={handleSubmit}
        className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-6 space-y-4"
      >
        <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
          <div className="md:col-span-4">
            <label className="block text-xs font-medium text-[var(--color-text-muted)] mb-1">
              Kategori Induk (Opsional)
            </label>
            <select
              value={parentId}
              disabled={editingTargetHasChildren}
              onChange={(e) => setParentId(e.target.value ? Number(e.target.value) : '')}
              className="w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] px-3.5 py-2 text-sm text-[var(--color-text)] disabled:opacity-60"
            >
              <option value="">— Jadikan Kategori Utama —</option>
              {topCategories
                .filter((c) => c.id !== editingId)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    Sub dari: {c.name}
                  </option>
                ))}
            </select>
          </div>

          <div className="md:col-span-4">
            <label className="block text-xs font-medium text-[var(--color-text-muted)] mb-1">
              {parentId ? 'Nama Sub Kategori' : 'Nama Kategori Utama'}
            </label>
            <input
              ref={nameInputRef}
              type="text"
              required
              minLength={2}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={parentId ? 'Contoh: Pendidikan Sejarah' : 'Contoh: Keuangan'}
              className="w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] px-3.5 py-2 text-sm text-[var(--color-text)]"
            />
          </div>

          <div className="md:col-span-4">
            <label className="block text-xs font-medium text-[var(--color-text-muted)] mb-1">
              Deskripsi Singkat
            </label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Keterangan topik..."
              className="w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] px-3.5 py-2 text-sm text-[var(--color-text)]"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2">
          {editingId || parentId ? (
            <button
              type="button"
              onClick={resetForm}
              className="rounded-xl border border-[var(--color-border)] px-4 py-2 text-sm text-[var(--color-text)] hover:bg-[var(--color-surface-muted)]"
            >
              Reset Form
            </button>
          ) : null}
          <button
            type="submit"
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[var(--color-primary)] px-5 py-2 text-sm font-semibold text-white whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>
              {editingId
                ? 'Simpan Perubahan'
                : parentId
                  ? 'Tambah Sub Kategori'
                  : 'Tambah Kategori'}
            </span>
          </button>
        </div>
      </form>

      <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] divide-y divide-[var(--color-border)]">
        {topCategories.map((cat, idx) => {
          const subs = childrenByParent.get(cat.id) || [];
          return (
            <div key={cat.id} className="divide-y divide-[var(--color-border)]">
              {/* Baris Kategori Utama */}
              <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
                <div>
                  <p className="font-semibold text-[var(--color-text)]">
                    {cat.name}{' '}
                    <span className="ml-2 text-xs font-mono tabular-nums text-[var(--color-text-muted)]">
                      ({cat.presentation_count ?? 0} PPT
                      {subs.length > 0 ? ` · ${subs.length} sub kategori` : ''})
                    </span>
                  </p>
                  {cat.description ? (
                    <p className="text-xs text-[var(--color-text-muted)] mt-0.5">{cat.description}</p>
                  ) : null}
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => startAddSubcategory(cat)}
                    className="inline-flex items-center gap-1 rounded-lg border border-[var(--color-border)] px-2.5 py-1.5 text-xs font-medium text-[var(--color-primary)] hover:bg-[var(--color-surface-muted)] whitespace-nowrap"
                    title={`Tambah sub kategori di bawah ${cat.name}`}
                  >
                    <FolderPlus className="w-3.5 h-3.5" />
                    <span>+ Sub</span>
                  </button>
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => void moveGroup(topCategories, idx, -1)}
                    className="rounded-lg border border-[var(--color-border)] p-1.5 text-[var(--color-text)] disabled:opacity-30"
                    title="Naikkan urutan"
                  >
                    <ArrowUp className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === topCategories.length - 1}
                    onClick={() => void moveGroup(topCategories, idx, 1)}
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
                      setParentId('');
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

              {/* Daftar Sub Kategori di bawahnya */}
              {subs.map((sub, subIdx) => (
                <div
                  key={sub.id}
                  className="flex flex-wrap items-center justify-between gap-4 pl-10 pr-5 py-3.5 bg-[var(--color-surface-muted)]/35"
                >
                  <div className="flex items-start gap-2.5">
                    <CornerDownRight className="w-4 h-4 mt-0.5 text-[var(--color-text-muted)] shrink-0" />
                    <div>
                      <p className="text-sm font-medium text-[var(--color-text)]">
                        {sub.name}{' '}
                        <span className="ml-2 text-xs font-mono tabular-nums text-[var(--color-text-muted)]">
                          ({sub.presentation_count ?? 0} PPT)
                        </span>
                      </p>
                      {sub.description ? (
                        <p className="text-xs text-[var(--color-text-muted)] mt-0.5">
                          {sub.description}
                        </p>
                      ) : null}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={subIdx === 0}
                      onClick={() => void moveGroup(subs, subIdx, -1)}
                      className="rounded-lg border border-[var(--color-border)] p-1.5 text-[var(--color-text)] disabled:opacity-30"
                      title="Naikkan urutan sub kategori"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={subIdx === subs.length - 1}
                      onClick={() => void moveGroup(subs, subIdx, 1)}
                      className="rounded-lg border border-[var(--color-border)] p-1.5 text-[var(--color-text)] disabled:opacity-30"
                      title="Turunkan urutan sub kategori"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingId(sub.id);
                        setName(sub.name);
                        setDescription(sub.description || '');
                        setParentId(sub.parent_id || '');
                      }}
                      className="rounded-lg border border-[var(--color-border)] p-1.5 text-[var(--color-text)]"
                      title="Edit sub kategori"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete(sub.id)}
                      className="rounded-lg border border-rose-300 dark:border-rose-800 p-1.5 text-rose-600 dark:text-rose-400"
                      title="Hapus sub kategori"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}
