import { useEffect, useRef, useState } from 'react';
import { ChevronDown, LogOut, Menu, User as UserIcon, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { DynamicIcon } from '../lib/icons';

export function Navbar() {
  const { user, firebaseUser, settings, menus, currentPath, navigate, openAuthModal, logout } =
    useApp();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const moreRef = useRef<HTMLDivElement>(null);
  const userRef = useRef<HTMLDivElement>(null);

  const cleanPath = currentPath.split('?')[0];

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (moreRef.current && !moreRef.current.contains(e.target as Node)) {
        setMoreOpen(false);
      }
      if (userRef.current && !userRef.current.contains(e.target as Node)) {
        setUserMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const primaryMenus = menus.slice(0, 5);
  const overflowMenus = menus.slice(5);

  const activeAccount = user
    ? { name: user.name, email: user.email }
    : firebaseUser
      ? {
          name: firebaseUser.displayName || firebaseUser.email || 'Pengguna Google',
          email: firebaseUser.email || '',
        }
      : null;

  const handleMenuClick = (href: string, isExternal: number) => {
    setMobileOpen(false);
    setMoreOpen(false);
    if (isExternal === 1) {
      window.location.assign(href);
    } else {
      navigate(href);
    }
  };

  return (
    <header className="sticky top-0 z-40 border-b border-[var(--color-border)] bg-[var(--color-surface)]/95 backdrop-blur-sm">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-8 px-4 sm:px-6 lg:px-8 h-16">
        {/* Zona 1: Brand Wordmark satu baris */}
        <button
          type="button"
          onClick={() => navigate('/')}
          className="flex items-center gap-2.5 text-left whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)] rounded-lg"
        >
          {settings?.site_logo ? (
            <img
              src={settings.site_logo}
              alt={settings.site_name}
              referrerPolicy="no-referrer"
              className="h-7 w-7 rounded-md object-cover shrink-0"
            />
          ) : null}
          <span className="font-display text-lg font-bold tracking-tight text-[var(--color-text)] whitespace-nowrap shrink-0">
            {settings?.site_name || 'Galeri PPT'}
          </span>
        </button>

        {/* Zona 2: Navigasi dinamis dari database (maks 5 utama + dropdown overflow agar tetap satu baris) */}
        <nav className="hidden md:flex items-center gap-6" aria-label="Navigasi utama">
          {primaryMenus.map((item) => {
            const active = item.is_external === 0 && cleanPath === item.href;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleMenuClick(item.href, item.is_external)}
                className={`relative py-1 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'text-[var(--color-primary)]'
                    : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)]'
                }`}
              >
                {item.label}
                {active ? (
                  <span
                    className="absolute inset-x-0 -bottom-0.5 h-0.5 rounded-full bg-[var(--color-primary)]"
                    aria-hidden="true"
                  />
                ) : null}
              </button>
            );
          })}

          {overflowMenus.length > 0 ? (
            <div className="relative" ref={moreRef}>
              <button
                type="button"
                onClick={() => setMoreOpen((v) => !v)}
                className="flex items-center gap-1 py-1 text-sm font-medium text-[var(--color-text-muted)] hover:text-[var(--color-text)] transition-colors whitespace-nowrap shrink-0"
              >
                <span>Lainnya</span>
                <ChevronDown className="w-3.5 h-3.5" />
              </button>
              {moreOpen ? (
                <div className="absolute left-0 mt-2 w-48 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-1.5 shadow-lg">
                  {overflowMenus.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleMenuClick(item.href, item.is_external)}
                      className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm text-[var(--color-text)] hover:bg-[var(--color-surface-muted)] transition-colors whitespace-nowrap"
                    >
                      <DynamicIcon name={item.icon} className="w-4 h-4 text-[var(--color-text-muted)] shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}
        </nav>

        {/* Zona 3: Satu aksi utama di sebelah kanan + tombol menu seluler */}
        <div className="flex items-center gap-3 shrink-0">
          {activeAccount ? (
            <div className="relative" ref={userRef}>
              <button
                type="button"
                onClick={() => setUserMenuOpen((v) => !v)}
                className="flex items-center gap-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-muted)] transition-colors whitespace-nowrap shrink-0"
              >
                <span className="flex h-6 w-6 items-center justify-center rounded-md bg-[var(--color-primary)] text-xs font-semibold text-white shrink-0">
                  {activeAccount.name.slice(0, 1).toUpperCase()}
                </span>
                <span className="hidden sm:inline max-w-[120px] truncate">{activeAccount.name}</span>
                <ChevronDown className="w-3.5 h-3.5 text-[var(--color-text-muted)] shrink-0" />
              </button>

              {userMenuOpen ? (
                <div className="absolute right-0 mt-2 w-56 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-1.5 shadow-lg">
                  <div className="px-3 py-2 border-b border-[var(--color-border)] mb-1">
                    <p className="text-sm font-semibold text-[var(--color-text)] truncate">{activeAccount.name}</p>
                    <p className="text-xs text-[var(--color-text-muted)] truncate">{activeAccount.email}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setUserMenuOpen(false);
                      navigate('/profil');
                    }}
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-[var(--color-text)] hover:bg-[var(--color-surface-muted)] transition-colors"
                  >
                    <UserIcon className="w-4 h-4 text-[var(--color-text-muted)]" />
                    <span>Profil Saya</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setUserMenuOpen(false);
                      void logout();
                    }}
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-rose-600 dark:text-rose-400 hover:bg-[var(--color-surface-muted)] transition-colors"
                  >
                    <LogOut className="w-4 h-4" />
                    <span>Keluar</span>
                  </button>
                </div>
              ) : null}
            </div>
          ) : (
            <button
              type="button"
              onClick={() => openAuthModal('login')}
              className="rounded-lg px-4 py-2 text-sm font-medium text-white bg-[var(--color-primary)] hover:opacity-90 transition-opacity whitespace-nowrap shrink-0"
            >
              Masuk
            </button>
          )}

          <button
            type="button"
            onClick={() => setMobileOpen((v) => !v)}
            className="md:hidden inline-flex items-center justify-center rounded-lg border border-[var(--color-border)] p-2 text-[var(--color-text)]"
            aria-label={mobileOpen ? 'Tutup menu' : 'Buka menu'}
          >
            {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {/* Navigasi Seluler */}
      {mobileOpen ? (
        <div className="md:hidden border-t border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-3 space-y-1">
          {menus.map((item) => {
            const active = item.is_external === 0 && cleanPath === item.href;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleMenuClick(item.href, item.is_external)}
                className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
                  active
                    ? 'bg-[var(--color-surface-muted)] text-[var(--color-primary)]'
                    : 'text-[var(--color-text)] hover:bg-[var(--color-surface-muted)]'
                }`}
              >
                <DynamicIcon name={item.icon} className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      ) : null}
    </header>
  );
}
