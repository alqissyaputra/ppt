import React, { useCallback, useEffect, useState } from 'react';
import { Ban, CheckCircle2, KeyRound, Loader2, Search, Trash2, UserPlus, X } from 'lucide-react';
import { apiFetch, ApiError } from '../../lib/api';
import { formatDateId } from '../../lib/theme';
import { useApp } from '../../context/AppContext';

interface AdminUserRow {
  id: number;
  name: string;
  username?: string | null;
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
  const [passwordTarget, setPasswordTarget] = useState<AdminUserRow | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [createName, setCreateName] = useState('');
  const [createUsername, setCreateUsername] = useState('');
  const [createEmail, setCreateEmail] = useState('');
  const [createPassword, setCreatePassword] = useState('');
  const [createRole, setCreateRole] = useState<'user' | 'admin'>('user');
  const [creatingUser, setCreatingUser] = useState(false);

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
    payload: {
      role?: 'admin' | 'user';
      is_active?: boolean;
      email_verified?: boolean;
      new_password?: string;
    }
  ) => {
    try {
      const res = await apiFetch<{ message?: string }>(`/api/admin/users/${id}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      notify(res.message || 'Data pengguna berhasil diperbarui.', 'success');
      void loadUsers();
      return true;
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Gagal memperbarui pengguna.', 'error');
      return false;
    }
  };

  const handleResetPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passwordTarget) return;
    setSavingPassword(true);
    const ok = await updateUser(passwordTarget.id, { new_password: newPassword });
    setSavingPassword(false);
    if (ok) {
      setPasswordTarget(null);
      setNewPassword('');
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

  const handleCreateUserSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreatingUser(true);
    try {
      const res = await apiFetch<{ message: string }>('/api/admin/users', {
        method: 'POST',
        body: JSON.stringify({
          name: createName,
          username: createUsername,
          email: createEmail,
          password: createPassword,
          role: createRole,
        }),
      });
      notify(res.message, 'success');
      setCreateOpen(false);
      setCreateName('');
      setCreateUsername('');
      setCreateEmail('');
      setCreatePassword('');
      setCreateRole('user');
      void loadUsers();
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Gagal membuat akun baru.', 'error');
    } finally {
      setCreatingUser(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-[var(--color-text)]">
            Kelola Pengguna
          </h2>
          <p className="mt-1 text-sm text-[var(--color-text-muted)]">
            Cari akun pengguna, buat akun tanpa harus Gmail, ubah peran, sinkronkan kata sandi, serta kelola akses.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setCreateOpen(true)}
          className="inline-flex items-center gap-2 rounded-xl bg-[var(--color-primary)] px-4 py-2 text-sm font-semibold text-white hover:opacity-90 whitespace-nowrap"
        >
          <UserPlus className="w-4 h-4" />
          <span>Tambah Akun</span>
        </button>
      </div>

      <div className="relative max-w-md">
        <Search className="w-4 h-4 text-[var(--color-text-muted)] absolute left-3.5 top-3" />
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Cari nama, username, atau email pengguna..."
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
                      <p className="font-semibold text-[var(--color-text)]">
                        {u.name}
                        {u.username ? (
                          <span className="ml-2 text-xs font-mono font-normal text-[var(--color-primary)]">
                            @{u.username}
                          </span>
                        ) : null}
                      </p>
                      <p className="text-xs text-[var(--color-text-muted)]">
                        {u.email.endsWith('@akun.lokal') ? 'Login via username' : u.email} &middot; Bergabung{' '}
                        {formatDateId(u.created_at)}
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
                          onClick={() => {
                            setPasswordTarget(u);
                            setNewPassword('');
                          }}
                          className="rounded-lg border border-[var(--color-border)] p-1.5 text-[var(--color-text)] hover:bg-[var(--color-surface-muted)]"
                          title="Atur / sinkronkan kata sandi"
                        >
                          <KeyRound className="w-4 h-4" />
                        </button>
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

      {passwordTarget ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-[var(--color-text)]">
                Atur Ulang Kata Sandi
              </h3>
              <button
                type="button"
                onClick={() => setPasswordTarget(null)}
                className="rounded-lg p-1.5 text-[var(--color-text-muted)] hover:bg-[var(--color-surface-muted)]"
                aria-label="Tutup dialog"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-xs text-[var(--color-text-muted)]">
              Masukkan kata sandi baru untuk akun{' '}
              <strong className="text-[var(--color-text)]">{passwordTarget.email}</strong>.
            </p>
            <form onSubmit={handleResetPasswordSubmit} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-[var(--color-text)] mb-1">
                  Kata Sandi Baru (Min. 8 karakter)
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Minimal 8 karakter"
                  className="w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] px-4 py-2.5 text-sm text-[var(--color-text)]"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPasswordTarget(null)}
                  className="rounded-xl border border-[var(--color-border)] px-4 py-2 text-sm text-[var(--color-text)]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingPassword}
                  className="inline-flex items-center gap-2 rounded-xl bg-[var(--color-primary)] px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
                >
                  {savingPassword ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                  <span>Simpan Sandi Baru</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {createOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-[var(--color-text)]">
                Tambah Akun Baru
              </h3>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="rounded-lg p-1.5 text-[var(--color-text-muted)] hover:bg-[var(--color-surface-muted)]"
                aria-label="Tutup dialog"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-xs text-[var(--color-text-muted)]">
              Buat akun langsung dengan username atau email apa saja (tidak harus Gmail).
            </p>
            <form onSubmit={handleCreateUserSubmit} className="space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-[var(--color-text-muted)] mb-1">
                  Nama Lengkap
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  value={createName}
                  onChange={(e) => setCreateName(e.target.value)}
                  placeholder="Contoh: Siti Rahma"
                  className="w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] px-3.5 py-2 text-sm text-[var(--color-text)]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--color-text-muted)] mb-1">
                  Username
                </label>
                <input
                  type="text"
                  required={!createEmail.trim()}
                  minLength={3}
                  maxLength={32}
                  value={createUsername}
                  onChange={(e) => setCreateUsername(e.target.value.replace(/\s+/g, ''))}
                  placeholder="Contoh: siti.rahma"
                  className="w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] px-3.5 py-2 text-sm text-[var(--color-text)]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--color-text-muted)] mb-1">
                  Email (Opsional &mdash; bebas domain)
                </label>
                <input
                  type="email"
                  value={createEmail}
                  onChange={(e) => setCreateEmail(e.target.value)}
                  placeholder="Opsional: nama@perusahaan.co.id"
                  className="w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] px-3.5 py-2 text-sm text-[var(--color-text)]"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[var(--color-text-muted)] mb-1">
                    Kata Sandi (Min. 8)
                  </label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={createPassword}
                    onChange={(e) => setCreatePassword(e.target.value)}
                    className="w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] px-3.5 py-2 text-sm text-[var(--color-text)]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[var(--color-text-muted)] mb-1">
                    Peran
                  </label>
                  <select
                    value={createRole}
                    onChange={(e) => setCreateRole(e.target.value as 'user' | 'admin')}
                    className="w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] px-3.5 py-2 text-sm text-[var(--color-text)]"
                  >
                    <option value="user">Pengguna</option>
                    <option value="admin">Admin</option>
                  </select>
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="rounded-xl border border-[var(--color-border)] px-4 py-2 text-sm text-[var(--color-text)]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={creatingUser}
                  className="inline-flex items-center gap-2 rounded-xl bg-[var(--color-primary)] px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
                >
                  {creatingUser ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                  <span>Buat Akun</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
