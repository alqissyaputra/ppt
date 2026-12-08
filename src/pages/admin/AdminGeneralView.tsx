import React, { useEffect, useState } from 'react';
import { Loader2, Save } from 'lucide-react';
import { apiFetch, ApiError } from '../../lib/api';
import { syncSiteSettingsToFirestore } from '../../lib/firestoreSync';
import { useApp } from '../../context/AppContext';
import type { SiteSettings } from '../../types';

export function AdminGeneralView() {
  const { settings, refreshBootstrap, notify } = useApp();
  const [siteName, setSiteName] = useState(settings?.site_name || 'Galeri PPT');
  const [siteLogo, setSiteLogo] = useState(settings?.site_logo || '');
  const [siteDescription, setSiteDescription] = useState(settings?.site_description || '');
  const [maxUploadMb, setMaxUploadMb] = useState(settings?.max_upload_mb ?? 25);
  const [allowedFormats, setAllowedFormats] = useState(settings?.allowed_formats || '.ppt,.pptx');
  const [requireModeration, setRequireModeration] = useState(
    settings?.require_moderation === 1
  );
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (settings) {
      setSiteName(settings.site_name);
      setSiteLogo(settings.site_logo || '');
      setSiteDescription(settings.site_description);
      setMaxUploadMb(settings.max_upload_mb);
      setAllowedFormats(settings.allowed_formats);
      setRequireModeration(settings.require_moderation === 1);
    }
  }, [settings]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await apiFetch<{ settings?: SiteSettings; message: string }>(
        '/api/admin/settings',
        {
          method: 'PUT',
          body: JSON.stringify({
            site_name: siteName,
            site_logo: siteLogo || null,
            site_description: siteDescription,
            max_upload_mb: Number(maxUploadMb),
            allowed_formats: allowedFormats,
            require_moderation: requireModeration,
          }),
        }
      );
      if (res.settings) {
        await syncSiteSettingsToFirestore(res.settings).catch((err) => {
          console.error('Sinkronisasi pengaturan umum ke Cloud gagal:', err);
        });
      }
      await refreshBootstrap();
      notify(res.message, 'success');
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Gagal menyimpan pengaturan umum.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h2 className="font-display text-2xl font-bold text-[var(--color-text)]">
          Pengaturan Umum
        </h2>
        <p className="mt-1 text-sm text-[var(--color-text-muted)]">
          Atur identitas situs, batasan ukuran unggahan, format berkas yang diizinkan, serta kebijakan moderasi.
        </p>
      </div>

      <form
        onSubmit={handleSave}
        className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-6 sm:p-8 space-y-5"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-medium text-[var(--color-text)] mb-1">
              Nama Situs
            </label>
            <input
              type="text"
              required
              value={siteName}
              onChange={(e) => setSiteName(e.target.value)}
              className="w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] px-4 py-2.5 text-sm text-[var(--color-text)]"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-[var(--color-text)] mb-1">
              URL Logo Situs (Opsional)
            </label>
            <input
              type="text"
              value={siteLogo}
              onChange={(e) => setSiteLogo(e.target.value)}
              placeholder="/src/assets/images/logo.png"
              className="w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] px-4 py-2.5 text-sm text-[var(--color-text)]"
            />
          </div>
        </div>

        <div>
          <label className="block text-sm font-medium text-[var(--color-text)] mb-1">
            Deskripsi Situs
          </label>
          <textarea
            rows={3}
            value={siteDescription}
            onChange={(e) => setSiteDescription(e.target.value)}
            className="w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] px-4 py-2.5 text-sm text-[var(--color-text)]"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-medium text-[var(--color-text)] mb-1">
              Ukuran Maksimum Unggahan (MB)
            </label>
            <input
              type="number"
              min={1}
              max={100}
              value={maxUploadMb}
              onChange={(e) => setMaxUploadMb(Number(e.target.value))}
              className="w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] px-4 py-2.5 text-sm font-mono tabular-nums text-[var(--color-text)]"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-[var(--color-text)] mb-1">
              Format File yang Diizinkan
            </label>
            <select
              value={allowedFormats}
              onChange={(e) => setAllowedFormats(e.target.value)}
              className="w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] px-4 py-2.5 text-sm text-[var(--color-text)]"
            >
              <option value=".ppt,.pptx">.ppt dan .pptx</option>
              <option value=".pptx">Hanya .pptx</option>
              <option value=".ppt">Hanya .ppt</option>
            </select>
          </div>
        </div>

        <label className="flex items-start gap-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] p-4 cursor-pointer">
          <input
            type="checkbox"
            checked={requireModeration}
            onChange={(e) => setRequireModeration(e.target.checked)}
            className="mt-1 rounded border-[var(--color-border)]"
          />
          <div>
            <p className="text-sm font-medium text-[var(--color-text)]">
              Wajibkan Persetujuan Admin Sebelum Publikasi
            </p>
            <p className="text-xs text-[var(--color-text-muted)] mt-0.5">
              Jika diaktifkan, setiap unggahan pengguna baru akan berstatus &ldquo;Menunggu Moderasi&rdquo; hingga disetujui di menu Kelola PPT.
            </p>
          </div>
        </label>

        <div className="flex justify-end pt-2">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-xl bg-[var(--color-primary)] px-6 py-2.5 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-60"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            <span>Simpan Pengaturan</span>
          </button>
        </div>
      </form>
    </div>
  );
}
