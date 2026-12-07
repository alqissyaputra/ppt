import { useCallback, useEffect, useState } from 'react';
import { Ban, CheckCircle2, Search, Trash2 } from 'lucide-react';
import { apiFetch, ApiError } from '../../lib/api';
import { formatDateId } from '../../lib/theme';
import { useApp } from '../../context/AppContext';

interface AdminUserRow {
  id: number;
  name: string;
  email: string;
  role: 'admin' | 'user';
  is_active: number;
  email_verified?: number;
  created_at: string;
  presentation_count: number;
}

export function AdminUsersView() {
  const { user: currentUser, notify } = useApp();
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(true);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ users: AdminUserRow[] }>(
        `/api/admin/users${q.trim() ? `?q=${encodeURIComponent(q.trim())}` : ''}`
      );
      setUsers(res.users);
    } finally {
      setLoading(false);
    }
  }, [q]);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  const updateUser = async (
    id: number,
    payload: { role?: 'admin' | 'user'; is_active?: boolean; email_verified?: boolean }
  ) => {
    try {
      await apiFetch(`/api/admin/users/${id}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      notify('Data pengguna berhasil diperbarui.', 'success');
      void loadUsers();
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Gagal memperbarui pengguna.', 'error');
    }
  };

  const deleteUser = async (id: number) => {
    try {
      await apiFetch(`/api/admin/users/${id}`, { method: 'DELETE' });
      notify('Pengguna dihapus.', 'success');
      void loadUsers();
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Gagal menghapus pengguna.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-2xl font-bold text-[var(--color-text)]">
          Kelola Pengguna
        </h2>
        <p className="mt-1 text-sm text-[var(--color-text-muted)]">
          Cari akun pengguna, ubah peran, aktifkan atau blokir akses, serta hapus akun.
        </p>
      </div>

      <div className="relative max-w-md">
        <Search className="w-4 h-4 text-[var(--color-text-muted)] absolute left-3.5 top-3" />
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Cari nama atau email pengguna..."
          className="w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] pl-10 pr-4 py-2 text-sm text-[var(--color-text)]"
        />
      </div>

      <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-[var(--color-border)] text-xs text-[var(--color-text-muted)]">
            <tr>
              <th className="px-5 py-3.5 font-semibold">Pengguna</th>
              <th className="px-5 py-3.5 font-semibold">Peran</th>
              <th className="px-5 py-3.5 font-semibold">Status</th>
              <th className="px-5 py-3.5 font-semibold text-right">PPT</th>
              <th className="px-5 py-3.5 font-semibold text-right">Aksi</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--color-border)]">
            {loading ? (
              <tr>
                <td colSpan={5} className="px-5 py-8 text-center text-[var(--color-text-muted)]">
                  Memuat daftar pengguna...
                </td>
              </tr>
            ) : users.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-5 py-8 text-center text-[var(--color-text-muted)]">
                  Tidak ada pengguna yang cocok.
                </td>
              </tr>
            ) : (
              users.map((u) => {
                const isSelf = u.id === currentUser?.id;
                const isVerified = u.email_verified !== 0;
                return (
                  <tr key={u.id} className="hover:bg-[var(--color-surface-muted)]/50">
                    <td className="px-5 py-4">
                      <p className="font-semibold text-[var(--color-text)]">{u.name}</p>
                      <p className="text-xs text-[var(--color-text-muted)]">
                        {u.email} &middot; Bergabung {formatDateId(u.created_at)}
                      </p>
                    </td>
                    <td className="px-5 py-4">
                      <select
                        disabled={isSelf}
                        value={u.role}
                        onChange={(e) =>
                          void updateUser(u.id, { role: e.target.value as 'admin' | 'user' })
                        }
                        className="rounded-lg border border-[var(--color-border)] bg-[var(--color-background)] px-2.5 py-1.5 text-xs text-[var(--color-text)] disabled:opacity-50"
                      >
                        <option value="user">Pengguna</option>
                        <option value="admin">Admin</option>
                      </select>
                    </td>
                    <td className="px-5 py-4 text-xs space-x-2">
                      <span
                        className={
                          u.is_active === 1
                            ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                            : 'text-rose-600 dark:text-rose-400 font-medium'
                        }
                      >
                        {u.is_active === 1 ? 'Aktif' : 'Diblokir'}
                      </span>
                      <span className="text-[var(--color-text-muted)]">&middot;</span>
                      <span
                        className={
                          isVerified
                            ? 'text-[var(--color-text-muted)]'
                            : 'text-amber-600 dark:text-amber-400 font-medium'
                        }
                      >
                        {isVerified ? 'Terverifikasi' : 'Belum Verifikasi'}
                      </span>
                    </td>
                    <td className="px-5 py-4 text-right font-mono tabular-nums text-[var(--color-text)]">
                      {u.presentation_count}
                    </td>
                    <td className="px-5 py-4 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        {!isVerified ? (
                          <button
                            type="button"
                            onClick={() => void updateUser(u.id, { email_verified: true })}
                            className="rounded-lg border border-emerald-300 dark:border-emerald-800 px-2 py-1 text-xs font-medium text-emerald-600 dark:text-emerald-400"
                            title="Verifikasi email secara manual"
                          >
                            Verifikasi
                          </button>
                        ) : null}
                        <button
                          type="button"
                          disabled={isSelf}
                          onClick={() => void updateUser(u.id, { is_active: u.is_active !== 1 })}
                          className="rounded-lg border border-[var(--color-border)] p-1.5 text-[var(--color-text)] disabled:opacity-30"
                          title={u.is_active === 1 ? 'Blokir pengguna' : 'Aktifkan pengguna'}
                        >
                          {u.is_active === 1 ? (
                            <Ban className="w-4 h-4 text-amber-600" />
                          ) : (
                            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                          )}
                        </button>
                        <button
                          type="button"
                          disabled={isSelf}
                          onClick={() => void deleteUser(u.id)}
                          className="rounded-lg border border-rose-300 dark:border-rose-800 p-1.5 text-rose-600 dark:text-rose-400 disabled:opacity-30"
                          title="Hapus pengguna"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
