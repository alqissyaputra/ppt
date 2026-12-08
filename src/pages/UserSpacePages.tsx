import React, { useCallback, useEffect, useState } from 'react';
import {
  Ban,
  ChevronDown,
  ChevronRight,
  Edit3,
  FolderKanban,
  Heart,
  Layers,
  Loader2,
  Plus,
  Trash2,
  UserCheck,
} from 'lucide-react';
import { updateProfile } from 'firebase/auth';
import { useApp } from '../context/AppContext';
import { auth } from '../firebase';
import { ApiError, apiFetch } from '../lib/api';
import {
  deletePresentationFromFirestore,
  fetchPublicCategoriesFromFirestore,
  isBackendUnavailableError,
} from '../lib/firestoreSync';
import { updateLocalStaticProfile } from '../lib/localAuth';
import { formatBytes, formatDateId } from '../lib/theme';
import { PresentationCard } from '../components/PresentationCard';
import { EditPresentationModal } from '../components/EditPresentationModal';
import type { Category, Presentation } from '../types';

export function MenuDisabledNotice({ label }: { label: string }) {
  const { navigate } = useApp();
  return (
    <div className="mx-auto max-w-xl px-4 py-20 text-center space-y-4">
      <Ban className="w-11 h-11 mx-auto text-[var(--color-text-muted)]" />
      <h1 className="font-display text-2xl font-bold text-[var(--color-text)]">
        Halaman Tidak Tersedia
      </h1>
      <p className="text-sm text-[var(--color-text-muted)]">
        Menu &ldquo;{label}&rdquo; sedang dinonaktifkan atau dibatasi aksesnya oleh administrator.
      </p>
      <button
        type="button"
        onClick={() => navigate('/')}
        className="rounded-xl bg-[var(--color-primary)] px-5 py-2.5 text-sm font-semibold text-white"
      >
        Kembali ke Beranda
      </button>
    </div>
  );
}

export function MyPresentationsPage() {
  const { user, navigate, openAuthModal, notify } = useApp();
  const [items, setItems] = useState<Presentation[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [editing, setEditing] = useState<Presentation | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadMine = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const [mineRes, catRes] = await Promise.all([
        apiFetch<{ items: Presentation[] }>('/api/presentations/mine'),
        apiFetch<{ categories: Category[] }>('/api/public/categories'),
      ]);
      setItems(mineRes.items);
      setCategories(catRes.categories);
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Gagal memuat daftar PPT Anda.');
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    void loadMine();
  }, [loadMine]);

  if (!user) {
    return (
      <div className="mx-auto max-w-xl px-4 py-20 text-center space-y-4">
        <FolderKanban className="w-11 h-11 mx-auto text-[var(--color-primary)]" />
        <h1 className="font-display text-2xl font-bold text-[var(--color-text)]">
          Masuk untuk Mengelola PPT Saya
        </h1>
        <button
          type="button"
          onClick={() => openAuthModal('login')}
          className="rounded-xl bg-[var(--color-primary)] px-5 py-2.5 text-sm font-semibold text-white"
        >
          Masuk Sekarang
        </button>
      </div>
    );
  }

  const handleDelete = async (id: number) => {
    try {
      await apiFetch(`/api/presentations/${id}`, { method: 'DELETE' });
      await deletePresentationFromFirestore(id).catch((err) => {
        console.error('Hapus PPT di Cloud gagal:', err);
      });
      notify('Presentasi berhasil dihapus.', 'success');
      void loadMine();
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Gagal menghapus presentasi.', 'error');
    }
  };

  return (
    <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 py-10 space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-bold text-[var(--color-text)]">PPT Saya</h1>
          <p className="mt-1 text-sm text-[var(--color-text-muted)]">
            Kelola seluruh berkas presentasi yang telah Anda unggah.
          </p>
        </div>
        <button
          type="button"
          onClick={() => navigate('/upload')}
          className="inline-flex items-center gap-2 rounded-xl bg-[var(--color-primary)] px-4 py-2.5 text-sm font-semibold text-white"
        >
          <Plus className="w-4 h-4" />
          <span>Unggah Baru</span>
        </button>
      </div>

      {errorMsg ? (
        <div className="rounded-xl border border-rose-300 dark:border-rose-800 p-4 text-sm text-rose-600 dark:text-rose-400">
          {errorMsg}
        </div>
      ) : loading ? (
        <div className="space-y-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <div
              key={i}
              className="h-20 rounded-xl bg-[var(--color-surface-muted)] animate-pulse"
            />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-12 text-center space-y-3">
          <FolderKanban className="w-10 h-10 mx-auto text-[var(--color-text-muted)]" />
          <p className="font-display text-lg font-semibold text-[var(--color-text)]">
            Anda belum mengunggah presentasi
          </p>
          <p className="text-sm text-[var(--color-text-muted)]">
            Mulai bagikan slide PowerPoint Anda agar dapat dilihat dan diunduh orang lain.
          </p>
          <button
            type="button"
            onClick={() => navigate('/upload')}
            className="rounded-xl bg-[var(--color-primary)] px-5 py-2.5 text-sm font-semibold text-white"
          >
            Unggah PPT Pertama
          </button>
        </div>
      ) : (
        <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[var(--color-border)] text-xs text-[var(--color-text-muted)]">
              <tr>
                <th className="px-5 py-3.5 font-semibold">Judul &amp; Kategori</th>
                <th className="px-5 py-3.5 font-semibold">Status</th>
                <th className="px-5 py-3.5 font-semibold text-right">Ukuran</th>
                <th className="px-5 py-3.5 font-semibold text-right">Unduhan</th>
                <th className="px-5 py-3.5 font-semibold text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--color-border)]">
              {items.map((item) => (
                <tr key={item.id} className="hover:bg-[var(--color-surface-muted)]/50">
                  <td className="px-5 py-4">
                    <button
                      type="button"
                      onClick={() => navigate(`/presentasi/${item.slug}`)}
                      className="font-semibold text-[var(--color-text)] hover:text-[var(--color-primary)] text-left"
                    >
                      {item.title}
                    </button>
                    <p className="text-xs text-[var(--color-text-muted)] mt-0.5">
                      {item.category_name} &middot; {formatDateId(item.created_at)}
                    </p>
                  </td>
                  <td className="px-5 py-4 text-xs">
                    <span className="font-medium text-[var(--color-text)]">
                      {item.visibility === 'public' ? 'Publik' : 'Privat'}
                    </span>
                    <span className="mx-1.5 text-[var(--color-text-muted)]">&middot;</span>
                    <span
                      className={
                        item.moderation_status === 'approved'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : item.moderation_status === 'pending'
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-rose-600 dark:text-rose-400'
                      }
                    >
                      {item.moderation_status === 'approved'
                        ? 'Disetujui'
                        : item.moderation_status === 'pending'
                          ? 'Menunggu Moderasi'
                          : 'Ditolak'}
                    </span>
                  </td>
                  <td className="px-5 py-4 text-right font-mono text-xs tabular-nums text-[var(--color-text-muted)]">
                    {formatBytes(item.file_size)}
                  </td>
                  <td className="px-5 py-4 text-right font-mono tabular-nums text-[var(--color-text)]">
                    {item.download_count}
                  </td>
                  <td className="px-5 py-4 text-right">
                    <div className="inline-flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setEditing(item)}
                        className="rounded-lg border border-[var(--color-border)] p-2 text-[var(--color-text)] hover:bg-[var(--color-surface-muted)]"
                        aria-label="Edit"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDelete(item.id)}
                        className="rounded-lg border border-rose-300 dark:border-rose-800 p-2 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                        aria-label="Hapus"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {editing ? (
        <EditPresentationModal
          presentation={editing}
          categories={categories}
          onClose={() => setEditing(null)}
          onSaved={() => void loadMine()}
        />
      ) : null}
    </div>
  );
}

export function FavoritesPage() {
  const { user, openAuthModal, navigate } = useApp();
  const [items, setItems] = useState<Presentation[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    setLoading(true);
    void (async () => {
      try {
        const res = await apiFetch<{ items: Presentation[] }>('/api/presentations/favorites/list');
        setItems(res.items);
      } catch (err) {
        setErrorMsg(err instanceof ApiError ? err.message : 'Gagal memuat daftar favorit.');
      } finally {
        setLoading(false);
      }
    })();
  }, [user]);

  if (!user) {
    return (
      <div className="mx-auto max-w-xl px-4 py-20 text-center space-y-4">
        <Heart className="w-11 h-11 mx-auto text-[var(--color-primary)]" />
        <h1 className="font-display text-2xl font-bold text-[var(--color-text)]">
          Masuk untuk Melihat Favorit
        </h1>
        <button
          type="button"
          onClick={() => openAuthModal('login')}
          className="rounded-xl bg-[var(--color-primary)] px-5 py-2.5 text-sm font-semibold text-white"
        >
          Masuk Sekarang
        </button>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-10 space-y-8">
      <div>
        <h1 className="font-display text-3xl font-bold text-[var(--color-text)]">
          Presentasi Favorit
        </h1>
        <p className="mt-1 text-sm text-[var(--color-text-muted)]">
          Koleksi slide presentasi yang telah Anda tandai untuk diakses kembali kapan saja.
        </p>
      </div>

      {errorMsg ? (
        <div className="rounded-xl border border-rose-300 dark:border-rose-800 p-4 text-sm text-rose-600 dark:text-rose-400">
          {errorMsg}
        </div>
      ) : loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {Array.from({ length: 3 }).map((_, idx) => (
            <div
              key={idx}
              className="h-72 rounded-2xl bg-[var(--color-surface-muted)] animate-pulse"
            />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-12 text-center space-y-3">
          <Heart className="w-10 h-10 mx-auto text-[var(--color-text-muted)]" />
          <p className="font-display text-lg font-semibold text-[var(--color-text)]">
            Belum ada presentasi favorit
          </p>
          <p className="text-sm text-[var(--color-text-muted)]">
            Tekan ikon hati pada kartu presentasi di galeri untuk menyimpannya di sini.
          </p>
          <button
            type="button"
            onClick={() => navigate('/galeri')}
            className="rounded-xl bg-[var(--color-primary)] px-5 py-2.5 text-sm font-semibold text-white"
          >
            Jelajahi Galeri
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {items.map((item) => (
            <PresentationCard
              key={item.id}
              item={item}
              onFavoriteChanged={(id, fav) => {
                if (!fav) setItems((prev) => prev.filter((x) => x.id !== id));
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
}

export function CategoriesPage() {
  const { navigate } = useApp();
  const [categories, setCategories] = useState<Category[]>([]);
  const [expandedParentId, setExpandedParentId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        const res = await apiFetch<{ categories: Category[] }>('/api/public/categories/page');
        setCategories(res.categories);
      } catch (err) {
        if (isBackendUnavailableError(err)) {
          const fbCats = await fetchPublicCategoriesFromFirestore();
          if (fbCats.length > 0) {
            setCategories(fbCats);
            return;
          }
        }
        setErrorMsg(err instanceof ApiError ? err.message : 'Gagal memuat daftar kategori.');
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const topCategories = categories.filter((c) => !c.parent_id);
  const getSubcategories = (parentId: number) =>
    categories.filter((c) => c.parent_id === parentId);

  return (
    <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 py-10 space-y-8">
      <div>
        <h1 className="font-display text-3xl font-bold text-[var(--color-text)]">
          Kategori Presentasi
        </h1>
        <p className="mt-1 text-sm text-[var(--color-text-muted)]">
          Pilih kategori utama untuk membuka sub kategori atau langsung menelusuri materi yang tersedia.
        </p>
      </div>

      {errorMsg ? (
        <div className="rounded-xl border border-rose-300 dark:border-rose-800 p-4 text-sm text-rose-600 dark:text-rose-400">
          {errorMsg}
        </div>
      ) : loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-32 rounded-2xl bg-[var(--color-surface-muted)] animate-pulse" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 items-start">
          {topCategories.map((c) => {
            const subs = getSubcategories(c.id);
            const hasSubs = subs.length > 0;
            const isExpanded = expandedParentId === c.id;
            const totalFiles = c.total_presentation_count ?? c.presentation_count ?? 0;

            return (
              <div
                key={c.id}
                className={`rounded-2xl border bg-[var(--color-surface)] transition-colors ${
                  isExpanded
                    ? 'border-[var(--color-primary)]'
                    : 'border-[var(--color-border)] hover:border-[var(--color-primary)]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    if (hasSubs) {
                      setExpandedParentId((prev) => (prev === c.id ? null : c.id));
                    } else {
                      navigate(`/galeri?category=${encodeURIComponent(c.slug)}`);
                    }
                  }}
                  aria-expanded={hasSubs ? isExpanded : undefined}
                  className="group w-full text-left p-6 space-y-2"
                >
                  <div className="flex items-center justify-between">
                    <Layers className="w-5 h-5 text-[var(--color-primary)]" />
                    <span className="inline-flex items-center gap-1.5 text-xs font-mono tabular-nums text-[var(--color-text-muted)]">
                      <span>{totalFiles} berkas</span>
                      {hasSubs ? (
                        <ChevronDown
                          className={`w-4 h-4 transition-transform duration-200 ${
                            isExpanded ? 'rotate-180 text-[var(--color-primary)]' : ''
                          }`}
                        />
                      ) : null}
                    </span>
                  </div>
                  <h2 className="font-display text-lg font-bold text-[var(--color-text)] group-hover:text-[var(--color-primary)]">
                    {c.name}
                  </h2>
                  <p className="text-sm text-[var(--color-text-muted)] leading-relaxed">
                    {c.description || 'Koleksi presentasi terkait topik ini.'}
                  </p>
                  {hasSubs ? (
                    <p className="pt-1 text-xs font-medium text-[var(--color-primary)]">
                      {subs.length} sub kategori &middot; {isExpanded ? 'Tutup daftar' : 'Klik untuk lihat sub kategori'}
                    </p>
                  ) : null}
                </button>

                {/* Sub kategori hanya muncul di bawah kategori utama setelah ditekan */}
                {hasSubs && isExpanded ? (
                  <div className="border-t border-[var(--color-border)] px-6 py-4 space-y-2 bg-[var(--color-surface-muted)]/30 rounded-b-2xl">
                    <p className="text-xs font-semibold text-[var(--color-text-muted)] mb-2">
                      Sub Kategori {c.name}
                    </p>
                    <div className="space-y-1.5">
                      {subs.map((sub) => (
                        <button
                          key={sub.id}
                          type="button"
                          onClick={() => navigate(`/galeri?category=${encodeURIComponent(sub.slug)}`)}
                          className="flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-sm text-[var(--color-text)] hover:bg-[var(--color-surface)] transition-colors"
                        >
                          <span className="font-medium truncate">{sub.name}</span>
                          <span className="inline-flex items-center gap-1 text-xs font-mono tabular-nums text-[var(--color-text-muted)] shrink-0">
                            <span>{sub.presentation_count ?? 0}</span>
                            <ChevronRight className="w-3.5 h-3.5" />
                          </span>
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={() => navigate(`/galeri?category=${encodeURIComponent(c.slug)}`)}
                      className="mt-2 w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-xs font-semibold text-[var(--color-primary)] hover:bg-[var(--color-surface-muted)] transition-colors"
                    >
                      Lihat Semua di {c.name}
                    </button>
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function ProfilePage() {
  const { user, openAuthModal, refreshSession, setSession, notify } = useApp();
  const [name, setName] = useState(user?.name || '');
  const [username, setUsername] = useState(user?.username || '');
  const [bio, setBio] = useState(user?.bio || '');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (user) {
      setName(user.name);
      setUsername(user.username || '');
      setBio(user.bio || '');
    }
  }, [user]);

  if (!user) {
    return (
      <div className="mx-auto max-w-xl px-4 py-20 text-center space-y-4">
        <UserCheck className="w-11 h-11 mx-auto text-[var(--color-primary)]" />
        <h1 className="font-display text-2xl font-bold text-[var(--color-text)]">
          Masuk untuk Mengelola Profil
        </h1>
        <button
          type="button"
          onClick={() => openAuthModal('login')}
          className="rounded-xl bg-[var(--color-primary)] px-5 py-2.5 text-sm font-semibold text-white"
        >
          Masuk Sekarang
        </button>
      </div>
    );
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await apiFetch<{ message: string }>('/api/auth/profile', {
        method: 'PUT',
        body: JSON.stringify({
          name,
          username,
          bio,
          ...(newPassword ? { currentPassword, newPassword } : {}),
        }),
      });
      await refreshSession();
      setCurrentPassword('');
      setNewPassword('');
      notify(res.message, 'success');
    } catch (err) {
      if (isBackendUnavailableError(err)) {
        if (auth.currentUser) {
          await updateProfile(auth.currentUser, { displayName: name.trim() });
          await refreshSession();
          notify('Nama tampilan profil berhasil diperbarui.', 'success');
        } else {
          try {
            const updatedUser = await updateLocalStaticProfile({
              userId: user.id,
              name,
              username,
              bio,
              currentPassword: currentPassword || undefined,
              newPassword: newPassword || undefined,
            });
            setSession(updatedUser, null);
            setCurrentPassword('');
            setNewPassword('');
            notify('Profil akun lokal berhasil diperbarui.', 'success');
          } catch (localErr) {
            notify(
              localErr instanceof Error ? localErr.message : 'Gagal memperbarui profil.',
              'error'
            );
          }
        }
      } else {
        notify(err instanceof ApiError ? err.message : 'Gagal memperbarui profil.', 'error');
      }
    } finally {
      setSaving(false);
    }
  };

  const isLocalUsernameAccount = user.email.endsWith('@akun.lokal');

  return (
    <div className="mx-auto max-w-2xl px-4 sm:px-6 lg:px-8 py-10 space-y-6">
      <div>
        <h1 className="font-display text-3xl font-bold text-[var(--color-text)]">Profil Saya</h1>
        <p className="mt-1 text-sm text-[var(--color-text-muted)]">
          Perbarui informasi tampilan dan keamanan akun Anda.
        </p>
      </div>

      <form
        onSubmit={handleSave}
        className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-6 sm:p-8 space-y-5"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-medium text-[var(--color-text)] mb-1">
              Username (Login Tanpa Email)
            </label>
            <input
              type="text"
              minLength={3}
              maxLength={32}
              value={username}
              onChange={(e) => setUsername(e.target.value.replace(/\s+/g, ''))}
              placeholder="Contoh: budi.santoso"
              className="w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] px-4 py-2.5 text-sm text-[var(--color-text)] focus:border-[var(--color-primary)] focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-[var(--color-text)] mb-1">
              Alamat Email
            </label>
            <input
              type="text"
              disabled
              value={isLocalUsernameAccount ? 'Tidak tertaut (masuk via username)' : user.email}
              className="w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-muted)] px-4 py-2.5 text-sm text-[var(--color-text-muted)]"
            />
          </div>
        </div>

        <div>
          <label className="block text-sm font-medium text-[var(--color-text)] mb-1">
            Nama Lengkap
          </label>
          <input
            type="text"
            required
            minLength={2}
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] px-4 py-2.5 text-sm text-[var(--color-text)] focus:border-[var(--color-primary)] focus:outline-none"
          />
        </div>

        <div>
          <label className="block text-sm font-medium text-[var(--color-text)] mb-1">
            Bio Singkat
          </label>
          <textarea
            rows={3}
            value={bio}
            onChange={(e) => setBio(e.target.value)}
            placeholder="Perkenalan singkat mengenai bidang keahlian Anda..."
            className="w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] px-4 py-2.5 text-sm text-[var(--color-text)] focus:border-[var(--color-primary)] focus:outline-none"
          />
        </div>

        <div className="pt-4 border-t border-[var(--color-border)] space-y-4">
          <div>
            <h2 className="font-display text-base font-semibold text-[var(--color-text)]">
              {user.has_password === false
                ? 'Atur Kata Sandi Lokal (Opsional)'
                : 'Ubah Kata Sandi (Opsional)'}
            </h2>
            {user.has_password === false ? (
              <p className="mt-1 text-xs text-[var(--color-text-muted)]">
                Akun Anda terhubung lewat Google. Tambahkan kata sandi lokal agar Anda juga bisa masuk menggunakan email dan kata sandi.
              </p>
            ) : null}
          </div>
          <div className={`grid grid-cols-1 ${user.has_password === false ? '' : 'sm:grid-cols-2'} gap-4`}>
            {user.has_password !== false ? (
              <div>
                <label className="block text-xs font-medium text-[var(--color-text-muted)] mb-1">
                  Kata Sandi Saat Ini
                </label>
                <input
                  type="password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] px-4 py-2 text-sm text-[var(--color-text)]"
                />
              </div>
            ) : null}
            <div>
              <label className="block text-xs font-medium text-[var(--color-text-muted)] mb-1">
                Kata Sandi Baru (Min. 8 karakter)
              </label>
              <input
                type="password"
                minLength={8}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] px-4 py-2 text-sm text-[var(--color-text)]"
              />
            </div>
          </div>
        </div>

        <div className="flex justify-end pt-2">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-xl bg-[var(--color-primary)] px-6 py-2.5 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-60"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
            <span>Simpan Perubahan</span>
          </button>
        </div>
      </form>
    </div>
  );
}

export function AboutPage() {
  const { settings, navigate } = useApp();
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        await apiFetch('/api/public/about');
      } catch (err) {
        if (err instanceof ApiError) setErrorMsg(err.message);
      }
    })();
  }, []);

  if (errorMsg) {
    return <MenuDisabledNotice label="Tentang" />;
  }

  return (
    <div className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8 py-12 space-y-10">
      <div className="space-y-3">
        <h1 className="font-display text-3xl sm:text-4xl font-bold text-[var(--color-text)]">
          Tentang {settings?.site_name || 'Galeri PPT'}
        </h1>
        <p className="text-base sm:text-lg text-[var(--color-text-muted)] leading-relaxed">
          {settings?.site_description ||
            'Platform kurasi dan berbagi slide presentasi profesional untuk pendidik, peneliti, desainer, dan tim bisnis.'}
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-6 space-y-2">
          <h2 className="font-display text-lg font-bold text-[var(--color-text)]">
            Pratinjau Slide Otomatis
          </h2>
          <p className="text-sm text-[var(--color-text-muted)] leading-relaxed">
            Setiap berkas PowerPoint yang diunggah akan diekstrak secara otomatis untuk menghasilkan thumbnail slide pertama serta carousel pembacaan slide interaktif langsung di peramban, dan mendukung konversi PDF penuh melalui LibreOffice Headless di server produksi.
          </p>
        </div>

        <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-6 space-y-2">
          <h2 className="font-display text-lg font-bold text-[var(--color-text)]">
            Ketentuan Berkas Unggahan
          </h2>
          <p className="text-sm text-[var(--color-text-muted)] leading-relaxed">
            Format yang diizinkan saat ini adalah{' '}
            <span className="font-mono text-[var(--color-text)]">
              {settings?.allowed_formats || '.ppt,.pptx'}
            </span>{' '}
            dengan batas ukuran maksimum{' '}
            <span className="font-mono text-[var(--color-text)]">
              {settings?.max_upload_mb ?? 25} MB
            </span>{' '}
            per presentasi.
          </p>
        </div>
      </div>

      <div>
        <button
          type="button"
          onClick={() => navigate('/galeri')}
          className="rounded-xl bg-[var(--color-primary)] px-6 py-3 text-sm font-semibold text-white"
        >
          Mulai Jelajahi Galeri
        </button>
      </div>
    </div>
  );
}
