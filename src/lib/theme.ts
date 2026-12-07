import type { SiteSettings } from '../types';

export interface ThemePreset {
  name: string;
  mode: 'light' | 'dark';
  primary: string;
  secondary: string;
  accent: string;
  background: string;
  text: string;
}

export const THEME_PRESETS: ThemePreset[] = [
  {
    name: 'Biru Profesional',
    mode: 'light',
    primary: '#1d4ed8',
    secondary: '#334155',
    accent: '#0284c7',
    background: '#f8fafc',
    text: '#0f172a',
  },
  {
    name: 'Hijau Segar',
    mode: 'light',
    primary: '#047857',
    secondary: '#374151',
    accent: '#0d9488',
    background: '#f8fafc',
    text: '#0f172a',
  },
  {
    name: 'Ungu Kreatif',
    mode: 'light',
    primary: '#6d28d9',
    secondary: '#3f3f46',
    accent: '#9333ea',
    background: '#fafafa',
    text: '#18181b',
  },
  {
    name: 'Oranye Hangat',
    mode: 'light',
    primary: '#c2410c',
    secondary: '#44403c',
    accent: '#d97706',
    background: '#fafaf9',
    text: '#1c1917',
  },
  {
    name: 'Gelap',
    mode: 'dark',
    primary: '#3b82f6',
    secondary: '#94a3b8',
    accent: '#38bdf8',
    background: '#090d16',
    text: '#f1f5f9',
  },
];

function hexToRgb(hex: string): { r: number; g: number; b: number } | null {
  const clean = hex.replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null;
  return {
    r: parseInt(clean.slice(0, 2), 16),
    g: parseInt(clean.slice(2, 4), 16),
    b: parseInt(clean.slice(4, 6), 16),
  };
}

function getRelativeLuminance(hex: string): number {
  const rgb = hexToRgb(hex);
  if (!rgb) return 0;
  const toLinear = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLinear(rgb.r) + 0.7152 * toLinear(rgb.g) + 0.0722 * toLinear(rgb.b);
}

/**
 * Hitung rasio kontras WCAG 2.1 antara dua warna hex (1.0 hingga 21.0)
 */
export function getContrastRatio(hexA: string, hexB: string): number {
  const lumA = getRelativeLuminance(hexA);
  const lumB = getRelativeLuminance(hexB);
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return Number(((lighter + 0.05) / (darker + 0.05)).toFixed(2));
}

function shiftHex(hex: string, amount: number): string {
  const rgb = hexToRgb(hex);
  if (!rgb) return hex;
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  const r = clamp(rgb.r + amount);
  const g = clamp(rgb.g + amount);
  const b = clamp(rgb.b + amount);
  return `#${[r, g, b].map((x) => x.toString(16).padStart(2, '0')).join('')}`;
}

export function applyThemeToDocument(settings: Pick<
  SiteSettings,
  'theme_mode' | 'color_primary' | 'color_secondary' | 'color_accent' | 'color_background' | 'color_text'
>): void {
  const root = document.documentElement;
  const isDark = settings.theme_mode === 'dark';

  root.classList.toggle('dark', isDark);

  root.style.setProperty('--color-primary', settings.color_primary);
  root.style.setProperty('--color-secondary', settings.color_secondary);
  root.style.setProperty('--color-accent', settings.color_accent);
  root.style.setProperty('--color-background', settings.color_background);
  root.style.setProperty('--color-text', settings.color_text);

  // Turunkan warna permukaan & batas yang selaras dengan mode terang/gelap
  const surface = isDark ? shiftHex(settings.color_background, 12) : '#ffffff';
  const surfaceMuted = isDark ? shiftHex(settings.color_background, 22) : shiftHex(settings.color_background, -8);
  const border = isDark ? shiftHex(settings.color_background, 28) : shiftHex(settings.color_background, -22);
  const textMuted = isDark ? '#94a3b8' : '#475569';

  root.style.setProperty('--color-surface', surface);
  root.style.setProperty('--color-surface-muted', surfaceMuted);
  root.style.setProperty('--color-border', border);
  root.style.setProperty('--color-text-muted', textMuted);
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  return `${(bytes / Math.pow(1024, i)).toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

export function formatDateId(iso: string): string {
  try {
    return new Intl.DateTimeFormat('id-ID', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}
