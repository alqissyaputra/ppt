import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ExternalLink,
  GripVertical,
  Plus,
  Save,
  Trash2,
} from 'lucide-react';
import { apiFetch, ApiError } from '../../lib/api';
import { deleteMenuFromFirestore, syncMenuToFirestore } from '../../lib/firestoreSync';
import { AVAILABLE_MENU_ICONS, DynamicIcon } from '../../lib/icons';
import { useApp } from '../../context/AppContext';
import type { DynamicMenu } from '../../types';

export function AdminMenusView() {
  const { notify, refreshBootstrap } = useApp();
  const [menus, setMenus] = useState<DynamicMenu[]>([]);
  const [dragIndex, setDragIndex] = useState<number | null>(null);

  const [newLabel, setNewLabel] = useState('');
  const [newHref, setNewHref] = useState('');
  const [newIcon, setNewIcon] = useState('Link');
  const [newRole, setNewRole] = useState<'guest' | 'user' | 'both'>('both');
  const [newExternal, setNewExternal] = useState(false);

  const loadMenus = useCallback(async () => {
    const res = await apiFetch<{ menus: DynamicMenu[] }>('/api/admin/menus');
    setMenus(res.menus);
  }, []);

  useEffect(() => {
    void loadMenus();
  }, [loadMenus]);

  const persistOrder = async (nextMenus: DynamicMenu[]) => {
    setMenus(nextMenus);
    try {
      await apiFetch('/api/admin/menus/reorder', {
        method: 'PUT',
        body: JSON.stringify({ orderedIds: nextMenus.map((m) => m.id) }),
      });
      for (let i = 0; i < nextMenus.length; i++) {
        await syncMenuToFirestore({ ...nextMenus[i], sort_order: i + 1 }).catch(() => {});
      }
      await refreshBootstrap();
      notify('Urutan menu disimpan dan langsung diterapkan.', 'success');
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Gagal menyimpan urutan.', 'error');
      void loadMenus();
    }
  };

  const handleDrop = (targetIdx: number) => {
    if (dragIndex === null || dragIndex === targetIdx) {
      setDragIndex(null);
      return;
    }
    const copy = [...menus];
    const [moved] = copy.splice(dragIndex, 1);
    copy.splice(targetIdx, 0, moved);
    setDragIndex(null);
    void persistOrder(copy);
  };

  const handleMove = (index: number, delta: number) => {
    const target = index + delta;
    if (target < 0 || target >= menus.length) return;
    const copy = [...menus];
    const [moved] = copy.splice(index, 1);
    copy.splice(target, 0, moved);
    void persistOrder(copy);
  };

  const handleSaveMenu = async (menu: DynamicMenu) => {
    try {
      const res = await apiFetch<{ menu?: DynamicMenu; message: string }>(`/api/admin/menus/${menu.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          label: menu.label,
          icon: menu.icon,
          href: menu.href,
          is_active: menu.is_active === 1,
          visibility_role: menu.visibility_role,
          is_external: menu.is_external === 1,
        }),
      });
      if (res.menu) {
        await syncMenuToFirestore(res.menu).catch(() => {});
      }
      await refreshBootstrap();
      notify(`Menu "${menu.label}" diperbarui secara langsung.`, 'success');
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Gagal memperbarui menu.', 'error');
    }
  };

  const handleToggleActive = async (menu: DynamicMenu) => {
    const nextActive = menu.is_active === 1 ? 0 : 1;
    setMenus((prev) =>
      prev.map((m) => (m.id === menu.id ? { ...m, is_active: nextActive } : m))
    );
    try {
      const res = await apiFetch<{ menu?: DynamicMenu }>(`/api/admin/menus/${menu.id}`, {
        method: 'PUT',
        body: JSON.stringify({ is_active: nextActive === 1 }),
      });
      if (res.menu) {
        await syncMenuToFirestore(res.menu).catch(() => {});
      }
      await refreshBootstrap();
      notify(
        nextActive === 1
          ? `Menu "${menu.label}" diaktifkan.`
          : `Menu "${menu.label}" disembunyikan & rute diblokir.`,
        'info'
      );
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Gagal mengubah status menu.', 'error');
      void loadMenus();
    }
  };

  const handleAddMenu = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<{ menu?: DynamicMenu }>('/api/admin/menus', {
        method: 'POST',
        body: JSON.stringify({
          label: newLabel,
          href: newHref,
          icon: newIcon,
          visibility_role: newRole,
          is_external: newExternal,
          is_active: true,
        }),
      });
      if (res.menu) {
        await syncMenuToFirestore(res.menu).catch(() => {});
      }
      setNewLabel('');
      setNewHref('');
      setNewExternal(false);
      await loadMenus();
      await refreshBootstrap();
      notify('Menu baru ditambahkan dan langsung aktif.', 'success');
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Gagal menambah menu.', 'error');
    }
  };

  const handleDeleteMenu = async (id: number) => {
    try {
      await apiFetch(`/api/admin/menus/${id}`, { method: 'DELETE' });
      await deleteMenuFromFirestore(id).catch(() => {});
      await loadMenus();
      await refreshBootstrap();
      notify('Menu kustom berhasil dihapus.', 'success');
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Gagal menghapus menu.', 'error');
    }
  };

  return (
    <div className="space-y-8">
      <div>
        <h2 className="font-display text-2xl font-bold text-[var(--color-text)]">
          Pengaturan Menu Pengguna
        </h2>
        <p className="mt-1 text-sm text-[var(--color-text-muted)]">
          Seret dan lepas untuk mengatur urutan menu. Menonaktifkan menu akan menyembunyikannya dari navigasi dan memblokir akses API/halamannya secara otomatis.
        </p>
      </div>

      {/* Daftar Menu Dinamis (Drag & Drop) */}
      <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] divide-y divide-[var(--color-border)]">
        {menus.map((menu, idx) => (
          <div
            key={menu.id}
            draggable
            onDragStart={() => setDragIndex(idx)}
            onDragOver={(e) => e.preventDefault()}
            onDrop={() => handleDrop(idx)}
            className={`p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center gap-4 transition-colors ${
              dragIndex === idx ? 'bg-[var(--color-surface-muted)] opacity-70' : ''
            }`}
          >
            <div className="flex items-center gap-3 shrink-0">
              <span
                className="cursor-grab text-[var(--color-text-muted)] hover:text-[var(--color-text)]"
                title="Seret untuk mengurutkan"
              >
                <GripVertical className="w-5 h-5" />
              </span>
              <div className="flex items-center justify-center w-9 h-9 rounded-xl bg-[var(--color-surface-muted)] text-[var(--color-primary)]">
                <DynamicIcon name={menu.icon} className="w-4 h-4" />
              </div>
              <div>
                <p className="text-xs font-mono text-[var(--color-text-muted)]">
                  {menu.href}{' '}
                  {menu.is_external === 1 ? (
                    <ExternalLink className="inline w-3 h-3 ml-1" />
                  ) : null}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 flex-1">
              <input
                type="text"
                value={menu.label}
                onChange={(e) =>
                  setMenus((prev) =>
                    prev.map((m) => (m.id === menu.id ? { ...m, label: e.target.value } : m))
                  )
                }
                aria-label="Label menu"
                className="rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2 text-sm text-[var(--color-text)]"
              />

              <select
                value={menu.icon}
                onChange={(e) =>
                  setMenus((prev) =>
                    prev.map((m) => (m.id === menu.id ? { ...m, icon: e.target.value } : m))
                  )
                }
                aria-label="Ikon menu"
                className="rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2 text-sm text-[var(--color-text)]"
              >
                {AVAILABLE_MENU_ICONS.map((ic) => (
                  <option key={ic} value={ic}>
                    Ikon: {ic}
                  </option>
                ))}
              </select>

              <select
                value={menu.visibility_role}
                onChange={(e) =>
                  setMenus((prev) =>
                    prev.map((m) =>
                      m.id === menu.id
                        ? { ...m, visibility_role: e.target.value as 'guest' | 'user' | 'both' }
                        : m
                    )
                  )
                }
                aria-label="Terlihat oleh peran"
                className="rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2 text-sm text-[var(--color-text)]"
              >
                <option value="both">Tamu &amp; Pengguna</option>
                <option value="user">Hanya Pengguna</option>
                <option value="guest">Hanya Tamu</option>
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void handleToggleActive(menu)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                  menu.is_active === 1
                    ? 'bg-emerald-600 text-white'
                    : 'bg-[var(--color-surface-muted)] text-[var(--color-text-muted)]'
                }`}
              >
                {menu.is_active === 1 ? 'Aktif' : 'Nonaktif'}
              </button>

              <button
                type="button"
                onClick={() => void handleSaveMenu(menu)}
                className="inline-flex items-center gap-1 rounded-lg border border-[var(--color-border)] px-3 py-1.5 text-xs font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-muted)]"
                title="Simpan perubahan label/ikon/peran"
              >
                <Save className="w-3.5 h-3.5" />
                <span>Simpan</span>
              </button>

              <button
                type="button"
                disabled={idx === 0}
                onClick={() => handleMove(idx, -1)}
                className="rounded-lg border border-[var(--color-border)] p-1.5 text-[var(--color-text)] disabled:opacity-30"
                title="Naik"
              >
                <ArrowUp className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                disabled={idx === menus.length - 1}
                onClick={() => handleMove(idx, 1)}
                className="rounded-lg border border-[var(--color-border)] p-1.5 text-[var(--color-text)] disabled:opacity-30"
                title="Turun"
              >
                <ArrowDown className="w-3.5 h-3.5" />
              </button>

              {menu.is_system === 0 ? (
                <button
                  type="button"
                  onClick={() => void handleDeleteMenu(menu.id)}
                  className="rounded-lg border border-rose-300 dark:border-rose-800 p-1.5 text-rose-600 dark:text-rose-400"
                  title="Hapus menu kustom"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              ) : null}
            </div>
          </div>
        ))}
      </div>

      {/* Form Tambah Menu Kustom */}
      <form
        onSubmit={handleAddMenu}
        className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-6 space-y-4"
      >
        <h3 className="font-display text-base font-bold text-[var(--color-text)]">
          Tambah Menu Baru (Tautan Internal / Eksternal)
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <label className="block text-xs font-medium text-[var(--color-text-muted)] mb-1">
              Label Menu
            </label>
            <input
              type="text"
              required
              minLength={2}
              value={newLabel}
              onChange={(e) => setNewLabel(e.target.value)}
              placeholder="Contoh: Panduan"
              className="w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] px-3.5 py-2 text-sm text-[var(--color-text)]"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[var(--color-text-muted)] mb-1">
              URL / Path Tujuan
            </label>
            <input
              type="text"
              required
              value={newHref}
              onChange={(e) => setNewHref(e.target.value)}
              placeholder={newExternal ? 'https://contoh.com' : '/tentang'}
              className="w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] px-3.5 py-2 text-sm text-[var(--color-text)]"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[var(--color-text-muted)] mb-1">
              Ikon
            </label>
            <select
              value={newIcon}
              onChange={(e) => setNewIcon(e.target.value)}
              className="w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] px-3.5 py-2 text-sm text-[var(--color-text)]"
            >
              {AVAILABLE_MENU_ICONS.map((ic) => (
                <option key={ic} value={ic}>
                  {ic}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-[var(--color-text-muted)] mb-1">
              Terlihat Oleh
            </label>
            <select
              value={newRole}
              onChange={(e) => setNewRole(e.target.value as 'guest' | 'user' | 'both')}
              className="w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] px-3.5 py-2 text-sm text-[var(--color-text)]"
            >
              <option value="both">Tamu &amp; Pengguna</option>
              <option value="user">Hanya Pengguna</option>
              <option value="guest">Hanya Tamu</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
          <label className="inline-flex items-center gap-2 text-sm text-[var(--color-text)]">
            <input
              type="checkbox"
              checked={newExternal}
              onChange={(e) => setNewExternal(e.target.checked)}
              className="rounded border-[var(--color-border)]"
            />
            <span>Tautan eksternal (buka alamat https:// di luar aplikasi)</span>
          </label>

          <button
            type="submit"
            className="inline-flex items-center gap-2 rounded-xl bg-[var(--color-primary)] px-5 py-2 text-sm font-semibold text-white"
          >
            <Plus className="w-4 h-4" />
            <span>Tambah Menu</span>
          </button>
        </div>
      </form>
    </div>
  );
}
