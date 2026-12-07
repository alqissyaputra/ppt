import { useState } from 'react';
import {
  BarChart3,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  FileSliders,
  Layers,
  ListTree,
  LogOut,
  Palette,
  Settings,
  Users,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { AdminAuthView } from './admin/AdminAuthView';
import { AdminOverviewView } from './admin/AdminOverviewView';
import { AdminPresentationsView } from './admin/AdminPresentationsView';
import { AdminCategoriesView } from './admin/AdminCategoriesView';
import { AdminUsersView } from './admin/AdminUsersView';
import { AdminMenusView } from './admin/AdminMenusView';
import { AdminThemeView } from './admin/AdminThemeView';
import { AdminGeneralView } from './admin/AdminGeneralView';

type AdminTab =
  | 'dashboard'
  | 'presentations'
  | 'categories'
  | 'users'
  | 'menus'
  | 'theme'
  | 'general';

export function AdminPage() {
  const { user, settings, navigate, logout } = useApp();
  const [tab, setTab] = useState<AdminTab>('dashboard');
  const [collapsed, setCollapsed] = useState(false);

  if (!user || user.role !== 'admin') {
    return <AdminAuthView />;
  }

  const navItems: Array<{ id: AdminTab; label: string; icon: typeof BarChart3 }> = [
    { id: 'dashboard', label: 'Dashboard', icon: BarChart3 },
    { id: 'presentations', label: 'Kelola PPT', icon: FileSliders },
    { id: 'categories', label: 'Kelola Kategori', icon: Layers },
    { id: 'users', label: 'Kelola Pengguna', icon: Users },
    { id: 'menus', label: 'Pengaturan Menu', icon: ListTree },
    { id: 'theme', label: 'Pengaturan Tampilan', icon: Palette },
    { id: 'general', label: 'Pengaturan Umum', icon: Settings },
  ];

  const activeLabel = navItems.find((n) => n.id === tab)?.label || 'Dashboard';

  return (
    <div className="min-h-screen flex bg-[var(--color-background)] text-[var(--color-text)]">
      {/* Sidebar Admin yang bisa dilipat */}
      <aside
        className={`shrink-0 border-r border-[var(--color-border)] bg-[var(--color-surface)] flex flex-col transition-all duration-200 ${
          collapsed ? 'w-[72px]' : 'w-64'
        }`}
      >
        <div className="h-16 px-4 border-b border-[var(--color-border)] flex items-center justify-between gap-2">
          {!collapsed ? (
            <span className="font-display text-base font-bold truncate">
              {settings?.site_name || 'Galeri PPT'}
            </span>
          ) : null}
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            className="rounded-lg border border-[var(--color-border)] p-1.5 text-[var(--color-text-muted)] hover:text-[var(--color-text)]"
            aria-label={collapsed ? 'Perluas sidebar' : 'Lipat sidebar'}
          >
            {collapsed ? (
              <ChevronRight className="w-4 h-4" />
            ) : (
              <ChevronLeft className="w-4 h-4" />
            )}
          </button>
        </div>

        <nav className="flex-1 p-3 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                title={collapsed ? item.label : undefined}
                className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[var(--color-primary)] text-white'
                    : 'text-[var(--color-text-muted)] hover:bg-[var(--color-surface-muted)] hover:text-[var(--color-text)]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                {!collapsed ? <span className="truncate">{item.label}</span> : null}
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-[var(--color-border)] space-y-1">
          <button
            type="button"
            onClick={() => navigate('/')}
            title={collapsed ? 'Lihat Situs' : undefined}
            className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium text-[var(--color-text-muted)] hover:bg-[var(--color-surface-muted)] hover:text-[var(--color-text)] whitespace-nowrap"
          >
            <ExternalLink className="w-4 h-4 shrink-0" />
            {!collapsed ? <span>Lihat Situs</span> : null}
          </button>
          <button
            type="button"
            onClick={() => void logout()}
            title={collapsed ? 'Keluar' : undefined}
            className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium text-rose-600 dark:text-rose-400 hover:bg-[var(--color-surface-muted)] whitespace-nowrap"
          >
            <LogOut className="w-4 h-4 shrink-0" />
            {!collapsed ? <span>Keluar</span> : null}
          </button>
        </div>
      </aside>

      {/* Area Konten Utama Admin */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-16 border-b border-[var(--color-border)] bg-[var(--color-surface)] px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 text-sm">
            <span className="text-[var(--color-text-muted)]">Admin</span>
            <span className="text-[var(--color-text-muted)]">/</span>
            <span className="font-semibold text-[var(--color-text)]">{activeLabel}</span>
          </div>

          <div className="flex items-center gap-3 text-sm">
            <span className="hidden sm:inline text-[var(--color-text-muted)]">{user.email}</span>
            <button
              type="button"
              onClick={() => navigate('/galeri')}
              className="rounded-lg border border-[var(--color-border)] px-3 py-1.5 text-xs font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-muted)] whitespace-nowrap"
            >
              Buka Galeri
            </button>
          </div>
        </header>

        <main className="flex-1 p-6 sm:p-8 max-w-6xl w-full">
          {tab === 'dashboard' ? <AdminOverviewView /> : null}
          {tab === 'presentations' ? <AdminPresentationsView /> : null}
          {tab === 'categories' ? <AdminCategoriesView /> : null}
          {tab === 'users' ? <AdminUsersView /> : null}
          {tab === 'menus' ? <AdminMenusView /> : null}
          {tab === 'theme' ? <AdminThemeView /> : null}
          {tab === 'general' ? <AdminGeneralView /> : null}
        </main>
      </div>
    </div>
  );
}
