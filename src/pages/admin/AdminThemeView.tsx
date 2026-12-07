import { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Moon, RotateCcw, Save, Sun } from 'lucide-react';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../../firebase';
import { apiFetch, ApiError } from '../../lib/api';
import {
  applyThemeToDocument,
  getContrastRatio,
  THEME_PRESETS,
  type ThemePreset,
} from '../../lib/theme';
import { useApp } from '../../context/AppContext';

export function AdminThemeView() {
  const { settings, refreshBootstrap, notify } = useApp();

  const [preset, setPreset] = useState(settings?.theme_preset || 'Biru Profesional');
  const [mode, setMode] = useState<'light' | 'dark'>(settings?.theme_mode || 'light');
  const [primary, setPrimary] = useState(settings?.color_primary || '#1d4ed8');
  const [secondary, setSecondary] = useState(settings?.color_secondary || '#334155');
  const [accent, setAccent] = useState(settings?.color_accent || '#0284c7');
  const [background, setBackground] = useState(settings?.color_background || '#f8fafc');
  const [textColor, setTextColor] = useState(settings?.color_text || '#0f172a');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (settings) {
      setPreset(settings.theme_preset);
      setMode(settings.theme_mode);
      setPrimary(settings.color_primary);
      setSecondary(settings.color_secondary);
      setAccent(settings.color_accent);
      setBackground(settings.color_background);
      setTextColor(settings.color_text);
    }
  }, [settings]);

  const bgTextRatio = getContrastRatio(background, textColor);
  const btnContrastRatio = getContrastRatio(primary, '#ffffff');
  const hasLowContrast = bgTextRatio < 4.5 || btnContrastRatio < 4.5;

  const applyPreset = (p: ThemePreset) => {
    setPreset(p.name);
    setMode(p.mode);
    setPrimary(p.primary);
    setSecondary(p.secondary);
    setAccent(p.accent);
    setBackground(p.background);
    setTextColor(p.text);
  };

  const handleModeToggle = (nextMode: 'light' | 'dark') => {
    setMode(nextMode);
    setPreset('Custom');
    if (nextMode === 'dark' && getContrastRatio(background, '#f1f5f9') < 4.5) {
      setBackground('#090d16');
      setTextColor('#f1f5f9');
    } else if (nextMode === 'light' && getContrastRatio(background, '#0f172a') < 4.5) {
      setBackground('#f8fafc');
      setTextColor('#0f172a');
    }
  };

  const syncSiteSettingsToFirestore = async (next: NonNullable<typeof settings>) => {
    if (!auth.currentUser) return;
    const path = 'siteSettings/main';
    try {
      await setDoc(doc(db, 'siteSettings', 'main'), {
        siteName: next.site_name.slice(0, 60),
        siteDescription: (next.site_description || '').slice(0, 300),
        maxUploadMb: Math.min(100, Math.max(1, Number(next.max_upload_mb) || 25)),
        allowedFormats: (next.allowed_formats || '.ppt,.pptx').slice(0, 40),
        requireModeration: next.require_moderation === 1,
        themePreset: next.theme_preset.slice(0, 40),
        themeMode: next.theme_mode,
        colorPrimary: next.color_primary,
        colorSecondary: next.color_secondary,
        colorAccent: next.color_accent,
        colorBackground: next.color_background,
        colorText: next.color_text,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  };

  const handleSaveTheme = async () => {
    setSaving(true);
    try {
      const res = await apiFetch<{ settings: typeof settings; message: string }>(
        '/api/admin/settings',
        {
          method: 'PUT',
          body: JSON.stringify({
            theme_preset: preset,
            theme_mode: mode,
            color_primary: primary,
            color_secondary: secondary,
            color_accent: accent,
            color_background: background,
            color_text: textColor,
          }),
        }
      );
      if (res.settings) {
        applyThemeToDocument(res.settings);
        if (auth.currentUser?.email === 'alqissyaputra@gmail.com') {
          await syncSiteSettingsToFirestore(res.settings);
        }
      }
      await refreshBootstrap();
      notify(res.message, 'success');
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Gagal menyimpan tema.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleResetTheme = async () => {
    setSaving(true);
    try {
      const res = await apiFetch<{ settings: NonNullable<typeof settings>; message: string }>(
        '/api/admin/settings/reset-theme',
        { method: 'POST' }
      );
      applyThemeToDocument(res.settings);
      await refreshBootstrap();
      notify(res.message, 'info');
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Gagal mereset tema.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-[var(--color-text)]">
            Pengaturan Tampilan &amp; Tema
          </h2>
          <p className="mt-1 text-sm text-[var(--color-text-muted)]">
            Sesuaikan palet warna, mode terang/gelap, dan tinjau live preview sebelum menyimpan. Perubahan diterapkan seketika melalui CSS variables.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleResetTheme()}
            className="inline-flex items-center gap-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-2 text-sm font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-muted)]"
          >
            <RotateCcw className="w-4 h-4" />
            <span>Reset ke Default</span>
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSaveTheme()}
            className="inline-flex items-center gap-2 rounded-xl bg-[var(--color-primary)] px-5 py-2 text-sm font-semibold text-white hover:opacity-90"
          >
            <Save className="w-4 h-4" />
            <span>Simpan Tema</span>
          </button>
        </div>
      </div>

      {/* Peringatan Kontras WCAG AA */}
      {hasLowContrast ? (
        <div className="rounded-2xl border border-amber-400 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/30 p-4 flex items-start gap-3 text-sm text-amber-800 dark:text-amber-300">
          <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold">Peringatan Kontras Warna Rendah</p>
            <p className="mt-0.5">
              Rasio kontras teks terhadap latar ({bgTextRatio}:1) atau tombol utama ({btnContrastRatio}:1) berada di bawah standar WCAG AA 4.5:1. Pilih kombinasi warna yang lebih kontras agar teks tetap nyaman dibaca.
            </p>
          </div>
        </div>
      ) : (
        <div className="rounded-2xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/20 p-4 flex items-center gap-3 text-sm text-emerald-700 dark:text-emerald-300">
          <CheckCircle2 className="w-5 h-5 shrink-0" />
          <span>
            Kontras warna memenuhi standar keterbacaan WCAG AA (Teks/Latar: {bgTextRatio}:1 &middot; Tombol Utama: {btnContrastRatio}:1).
          </span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Kontrol Preset, Mode & Color Picker */}
        <div className="lg:col-span-7 space-y-6">
          {/* Preset Siap Pakai */}
          <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-[var(--color-text)]">
                Preset Tema Siap Pakai
              </h3>
              <div className="inline-flex rounded-xl bg-[var(--color-surface-muted)] p-1">
                <button
                  type="button"
                  onClick={() => handleModeToggle('light')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                    mode === 'light'
                      ? 'bg-[var(--color-surface)] text-[var(--color-text)] shadow-xs'
                      : 'text-[var(--color-text-muted)]'
                  }`}
                >
                  <Sun className="w-3.5 h-3.5" />
                  <span>Terang</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleModeToggle('dark')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                    mode === 'dark'
                      ? 'bg-[var(--color-surface)] text-[var(--color-text)] shadow-xs'
                      : 'text-[var(--color-text-muted)]'
                  }`}
                >
                  <Moon className="w-3.5 h-3.5" />
                  <span>Gelap</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {THEME_PRESETS.map((p) => (
                <button
                  key={p.name}
                  type="button"
                  onClick={() => applyPreset(p)}
                  className={`flex items-center justify-between rounded-xl border p-3.5 text-left transition-colors ${
                    preset === p.name
                      ? 'border-[var(--color-primary)] bg-[var(--color-surface-muted)]'
                      : 'border-[var(--color-border)] hover:bg-[var(--color-surface-muted)]/60'
                  }`}
                >
                  <div>
                    <p className="text-sm font-semibold text-[var(--color-text)]">{p.name}</p>
                    <p className="text-xs text-[var(--color-text-muted)]">
                      Mode {p.mode === 'dark' ? 'Gelap' : 'Terang'}
                    </p>
                  </div>
                  <div className="flex items-center gap-1">
                    <span className="h-4 w-4 rounded-full border border-black/10" style={{ backgroundColor: p.primary }} />
                    <span className="h-4 w-4 rounded-full border border-black/10" style={{ backgroundColor: p.accent }} />
                    <span className="h-4 w-4 rounded-full border border-black/10" style={{ backgroundColor: p.background }} />
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* Color Pickers Kustom */}
          <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-6 space-y-4">
            <h3 className="font-display text-base font-bold text-[var(--color-text)]">
              Palet Warna Kustom
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {[
                { label: 'Warna Utama (Primary)', val: primary, setter: setPrimary },
                { label: 'Warna Sekunder', val: secondary, setter: setSecondary },
                { label: 'Warna Aksen', val: accent, setter: setAccent },
                { label: 'Warna Latar (Background)', val: background, setter: setBackground },
                { label: 'Warna Teks', val: textColor, setter: setTextColor },
              ].map((field) => (
                <div
                  key={field.label}
                  className="flex items-center justify-between gap-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] p-3"
                >
                  <div>
                    <p className="text-xs font-medium text-[var(--color-text)]">{field.label}</p>
                    <p className="text-xs font-mono text-[var(--color-text-muted)] uppercase">
                      {field.val}
                    </p>
                  </div>
                  <input
                    type="color"
                    value={field.val}
                    onChange={(e) => {
                      field.setter(e.target.value);
                      setPreset('Custom');
                    }}
                    className="h-9 w-12 cursor-pointer rounded-lg border border-[var(--color-border)] bg-transparent"
                    aria-label={field.label}
                  />
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Live Preview Sebelum Disimpan */}
        <div className="lg:col-span-5 space-y-3">
          <p className="text-xs font-semibold text-[var(--color-text-muted)]">
            Pratinjau Langsung (Live Preview)
          </p>
          <div
            className="rounded-2xl border p-6 space-y-5 shadow-sm transition-colors"
            style={{
              backgroundColor: background,
              color: textColor,
              borderColor: mode === 'dark' ? '#334155' : '#cbd5e1',
            }}
          >
            <div className="flex items-center justify-between pb-4 border-b border-current/15">
              <span className="font-display text-base font-bold">
                {settings?.site_name || 'Galeri PPT'}
              </span>
              <span
                className="rounded-lg px-3 py-1.5 text-xs font-semibold text-white"
                style={{ backgroundColor: primary }}
              >
                Unggah PPT
              </span>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-semibold" style={{ color: accent }}>
                Bisnis &middot; 12 Slide
              </p>
              <h4 className="font-display text-lg font-bold leading-snug">
                Contoh Judul Kartu Presentasi di Tema Terpilih
              </h4>
              <p className="text-sm opacity-80 leading-relaxed">
                Teks deskripsi ini memperlihatkan tingkat keterbacaan antara warna latar dan warna teks utama.
              </p>
            </div>

            <div className="flex items-center gap-3 pt-2">
              <span
                className="rounded-xl px-4 py-2 text-xs font-semibold text-white"
                style={{ backgroundColor: primary }}
              >
                Tombol Utama
              </span>
              <span
                className="rounded-xl px-4 py-2 text-xs font-semibold text-white"
                style={{ backgroundColor: secondary }}
              >
                Tombol Sekunder
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
