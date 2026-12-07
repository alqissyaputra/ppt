import { useCallback, useEffect, useState } from 'react';
import { Check, Edit3, Search, Star, Trash2, X } from 'lucide-react';
import { apiFetch, ApiError } from '../../lib/api';
import { formatBytes, formatDateId } from '../../lib/theme';
import { useApp } from '../../context/AppContext';
import { EditPresentationModal } from '../../components/EditPresentationModal';
import type { Category, Presentation } from '../../types';

export function AdminPresentationsView() {
  const { notify, refreshBootstrap } = useApp();
  const [items, setItems] = useState<Presentation[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [q, setQ] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [editing, setEditing] = useState<Presentation | null>(null);
  const [loading, setLoading] = useState(true);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (q.trim()) qs.set('q', q.trim());
      if (statusFilter) qs.set('status', statusFilter);
      const [presRes, catRes] = await Promise.all([
        apiFetch<{ presentations: Presentation[] }>(`/api/admin/presentations?${qs.toString()}`),
        apiFetch<{ categories: Category[] }>('/api/admin/categories'),
      ]);
      setItems(presRes.presentations);
      setCategories(catRes.categories);
    } finally {
      setLoading(false);
    }
  }, [q, statusFilter]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const updatePres = async (id: number, payload: Record<string, unknown>) => {
    try {
      await apiFetch(`/api/admin/presentations/${id}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      notify('Status presentasi diperbarui.', 'success');
      await loadAll();
      await refreshBootstrap();
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Gagal memperbarui presentasi.', 'error');
    }
  };

  const deletePres = async (id: number) => {
    try {
      await apiFetch(`/api/admin/presentations/${id}`, { method: 'DELETE' });
      notify('Presentasi dihapus permanen.', 'success');
      await loadAll();
      await refreshBootstrap();
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Gagal menghapus presentasi.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-2xl font-bold text-[var(--color-text)]">Kelola PPT</h2>
        <p className="mt-1 text-sm text-[var(--color-text-muted)]">
          Setujui atau tolak unggahan, tandai presentasi unggulan, ubah detail, atau hapus berkas.
        </p>
      </div>

      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[var(--color-text-muted)] absolute left-3.5 top-3" />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Cari judul atau pengunggah..."
            className="w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] pl-10 pr-4 py-2 text-sm text-[var(--color-text)]"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] px-3.5 py-2 text-sm text-[var(--color-text)]"
        >
          <option value="">Semua Status</option>
          <option value="approved">Disetujui</option>
          <option value="pending">Menunggu Moderasi</option>
          <option value="rejected">Ditolak</option>
        </select>
      </div>

      <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-[var(--color-border)] text-xs text-[var(--color-text-muted)]">
            <tr>
              <th className="px-5 py-3.5 font-semibold">Judul &amp; Info</th>
              <th className="px-5 py-3.5 font-semibold">Status</th>
              <th className="px-5 py-3.5 font-semibold text-center">Unggulan</th>
              <th className="px-5 py-3.5 font-semibold text-right">Unduhan</th>
              <th className="px-5 py-3.5 font-semibold text-right">Aksi</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--color-border)]">
            {loading ? (
              <tr>
                <td colSpan={5} className="px-5 py-8 text-center text-[var(--color-text-muted)]">
                  Memuat daftar presentasi...
                </td>
              </tr>
            ) : items.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-5 py-8 text-center text-[var(--color-text-muted)]">
                  Tidak ada presentasi yang ditemukan.
                </td>
              </tr>
            ) : (
              items.map((item) => (
                <tr key={item.id} className="hover:bg-[var(--color-surface-muted)]/50">
                  <td className="px-5 py-4">
                    <p className="font-semibold text-[var(--color-text)]">{item.title}</p>
                    <p className="text-xs text-[var(--color-text-muted)] mt-0.5">
                      {item.author_name} &middot; {item.category_name} &middot;{' '}
                      {item.source_type === 'google_slides'
                        ? 'Google Slides'
                        : formatBytes(item.file_size)}{' '}
                      &middot; {formatDateId(item.created_at)}
                    </p>
                  </td>
                  <td className="px-5 py-4 text-xs">
                    <span className="text-[var(--color-text)]">
                      {item.visibility === 'public' ? 'Publik' : 'Privat'}
                    </span>
                    <span className="mx-1.5 text-[var(--color-text-muted)]">&middot;</span>
                    <span
                      className={
                        item.moderation_status === 'approved'
                          ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                          : item.moderation_status === 'pending'
                            ? 'text-amber-600 dark:text-amber-400 font-medium'
                            : 'text-rose-600 dark:text-rose-400 font-medium'
                      }
                    >
                      {item.moderation_status === 'approved'
                        ? 'Disetujui'
                        : item.moderation_status === 'pending'
                          ? 'Menunggu'
                          : 'Ditolak'}
                    </span>
                  </td>
                  <td className="px-5 py-4 text-center">
                    <button
                      type="button"
                      onClick={() =>
                        void updatePres(item.id, { is_featured: item.is_featured !== 1 })
                      }
                      className={`rounded-lg p-1.5 transition-colors ${
                        item.is_featured === 1
                          ? 'text-amber-500 bg-amber-500/10'
                          : 'text-[var(--color-text-muted)] hover:bg-[var(--color-surface-muted)]'
                      }`}
                      title="Tandai Unggulan"
                    >
                      <Star className={`w-4 h-4 ${item.is_featured === 1 ? 'fill-current' : ''}`} />
                    </button>
                  </td>
                  <td className="px-5 py-4 text-right font-mono tabular-nums text-[var(--color-text)]">
                    {item.download_count}
                  </td>
                  <td className="px-5 py-4 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      {item.moderation_status !== 'approved' ? (
                        <button
                          type="button"
                          onClick={() =>
                            void updatePres(item.id, { moderation_status: 'approved' })
                          }
                          title="Setujui"
                          className="rounded-lg border border-emerald-300 dark:border-emerald-800 p-1.5 text-emerald-600 dark:text-emerald-400"
                        >
                          <Check className="w-4 h-4" />
                        </button>
                      ) : null}
                      {item.moderation_status !== 'rejected' ? (
                        <button
                          type="button"
                          onClick={() =>
                            void updatePres(item.id, { moderation_status: 'rejected' })
                          }
                          title="Tolak"
                          className="rounded-lg border border-amber-300 dark:border-amber-800 p-1.5 text-amber-600 dark:text-amber-400"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => setEditing(item)}
                        title="Edit"
                        className="rounded-lg border border-[var(--color-border)] p-1.5 text-[var(--color-text)]"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void deletePres(item.id)}
                        title="Hapus"
                        className="rounded-lg border border-rose-300 dark:border-rose-800 p-1.5 text-rose-600 dark:text-rose-400"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {editing ? (
        <EditPresentationModal
          presentation={editing}
          categories={categories}
          onClose={() => setEditing(null)}
          onSaved={() => void loadAll()}
        />
      ) : null}
    </div>
  );
}
