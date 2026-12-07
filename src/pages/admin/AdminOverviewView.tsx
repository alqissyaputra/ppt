import { useEffect, useState } from 'react';
import { apiFetch } from '../../lib/api';
import { formatDateId } from '../../lib/theme';

interface DashboardData {
  summary: {
    totalPresentations: number;
    totalUsers: number;
    totalDownloads: number;
    pendingModeration: number;
    featuredCount: number;
  };
  recentUploads: Array<{
    id: number;
    title: string;
    slug: string;
    visibility: string;
    moderation_status: string;
    download_count: number;
    view_count: number;
    created_at: string;
    author_name: string;
    category_name: string;
  }>;
  categoryBreakdown: Array<{ name: string; count: number }>;
  dailyActivity: Array<{ date: string; label: string; uploads: number; downloads: number }>;
}

export function AdminOverviewView() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    void (async () => {
      try {
        const res = await apiFetch<DashboardData>('/api/admin/dashboard');
        setData(res);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  if (loading || !data) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-28 rounded-2xl bg-[var(--color-surface-muted)]" />
          ))}
        </div>
        <div className="h-72 rounded-2xl bg-[var(--color-surface-muted)]" />
      </div>
    );
  }

  const maxActivity = Math.max(
    1,
    ...data.dailyActivity.flatMap((d) => [d.uploads, d.downloads])
  );
  const maxCat = Math.max(1, ...data.categoryBreakdown.map((c) => c.count));

  return (
    <div className="space-y-8">
      <div>
        <h2 className="font-display text-2xl font-bold text-[var(--color-text)]">
          Ringkasan Statistik
        </h2>
        <p className="mt-1 text-sm text-[var(--color-text-muted)]">
          Pantau pertumbuhan unggahan presentasi, jumlah unduhan, dan antrean moderasi.
        </p>
      </div>

      {/* KPI 4 Kolom */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-5">
          <p className="text-xs font-medium text-[var(--color-text-muted)]">Total Presentasi</p>
          <p className="mt-2 font-display text-3xl font-bold tabular-nums text-[var(--color-text)]">
            {data.summary.totalPresentations}
          </p>
        </div>
        <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-5">
          <p className="text-xs font-medium text-[var(--color-text-muted)]">Pengguna Terdaftar</p>
          <p className="mt-2 font-display text-3xl font-bold tabular-nums text-[var(--color-text)]">
            {data.summary.totalUsers}
          </p>
        </div>
        <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-5">
          <p className="text-xs font-medium text-[var(--color-text-muted)]">Total Unduhan</p>
          <p className="mt-2 font-display text-3xl font-bold tabular-nums text-[var(--color-text)]">
            {data.summary.totalDownloads}
          </p>
        </div>
        <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-5">
          <p className="text-xs font-medium text-[var(--color-text-muted)]">Menunggu Moderasi</p>
          <p className="mt-2 font-display text-3xl font-bold tabular-nums text-[var(--color-primary)]">
            {data.summary.pendingModeration}
          </p>
        </div>
      </div>

      {/* Grafik Aktivitas 7 Hari & Distribusi Kategori */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <h3 className="font-display text-base font-bold text-[var(--color-text)]">
              Aktivitas 7 Hari Terakhir
            </h3>
            <div className="flex items-center gap-4 text-xs text-[var(--color-text-muted)]">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs bg-[var(--color-primary)]" />
                Unggahan
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs bg-[var(--color-accent)]" />
                Unduhan
              </span>
            </div>
          </div>

          <div className="grid grid-cols-7 gap-3 items-end h-48 pt-4">
            {data.dailyActivity.map((day) => {
              const uploadPct = Math.round((day.uploads / maxActivity) * 100);
              const downloadPct = Math.round((day.downloads / maxActivity) * 100);
              return (
                <div key={day.date} className="flex flex-col items-center gap-2 h-full justify-end">
                  <div className="flex items-end gap-1.5 w-full justify-center flex-1">
                    <div
                      title={`Unggahan: ${day.uploads}`}
                      className="w-3 sm:w-4 rounded-t-md bg-[var(--color-primary)] transition-all"
                      style={{ height: `${Math.max(4, uploadPct)}%` }}
                    />
                    <div
                      title={`Unduhan: ${day.downloads}`}
                      className="w-3 sm:w-4 rounded-t-md bg-[var(--color-accent)] transition-all"
                      style={{ height: `${Math.max(4, downloadPct)}%` }}
                    />
                  </div>
                  <span className="text-[11px] font-mono text-[var(--color-text-muted)]">
                    {day.label}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="lg:col-span-5 rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-6 space-y-4">
          <h3 className="font-display text-base font-bold text-[var(--color-text)]">
            Sebaran Kategori
          </h3>
          <div className="space-y-3">
            {data.categoryBreakdown.map((cat) => (
              <div key={cat.name} className="space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="font-medium text-[var(--color-text)]">{cat.name}</span>
                  <span className="font-mono tabular-nums text-[var(--color-text-muted)]">
                    {cat.count}
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-[var(--color-surface-muted)] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[var(--color-primary)]"
                    style={{ width: `${Math.round((cat.count / maxCat) * 100)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Tabel Upload Terbaru */}
      <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] overflow-x-auto">
        <div className="px-6 py-4 border-b border-[var(--color-border)]">
          <h3 className="font-display text-base font-bold text-[var(--color-text)]">
            Unggahan Terbaru
          </h3>
        </div>
        <table className="w-full text-left text-sm">
          <thead className="border-b border-[var(--color-border)] text-xs text-[var(--color-text-muted)]">
            <tr>
              <th className="px-6 py-3 font-semibold">Judul</th>
              <th className="px-6 py-3 font-semibold">Pengunggah</th>
              <th className="px-6 py-3 font-semibold">Kategori</th>
              <th className="px-6 py-3 font-semibold">Tanggal</th>
              <th className="px-6 py-3 font-semibold text-right">Unduhan</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--color-border)]">
            {data.recentUploads.map((item) => (
              <tr key={item.id} className="hover:bg-[var(--color-surface-muted)]/50">
                <td className="px-6 py-3.5 font-medium text-[var(--color-text)] max-w-[260px] truncate">
                  {item.title}
                </td>
                <td className="px-6 py-3.5 text-[var(--color-text-muted)]">{item.author_name}</td>
                <td className="px-6 py-3.5 text-[var(--color-text-muted)]">{item.category_name}</td>
                <td className="px-6 py-3.5 text-xs text-[var(--color-text-muted)]">
                  {formatDateId(item.created_at)}
                </td>
                <td className="px-6 py-3.5 text-right font-mono tabular-nums text-[var(--color-text)]">
                  {item.download_count}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
