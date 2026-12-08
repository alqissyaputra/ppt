import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { signOut as firebaseSignOut, type User as FirebaseUser } from 'firebase/auth';
import {
  auth,
  clearGoogleAccessToken,
  signInWithGoogleWorkspace,
  subscribeFirebaseWorkspaceAuth,
  syncFirebaseUserProfile,
} from '../firebase';
import { apiFetch, setMemoryToken } from '../lib/api';
import {
  buildUserFromFirebaseUser,
  fetchPublicBootstrapFromFirestore,
  isBackendUnavailableError,
} from '../lib/firestoreSync';
import { hasLocalStaticAdmin } from '../lib/localAuth';
import { applyThemeToDocument } from '../lib/theme';
import type { DynamicMenu, PublicStats, SiteSettings, ToastItem, User } from '../types';

interface MenuAccessEntry {
  isActive: boolean;
  visibilityRole: string;
  label: string;
}

interface AppContextValue {
  user: User | null;
  firebaseUser: FirebaseUser | null;
  firebaseAuthReady: boolean;
  googleAccessToken: string | null;
  adminClaimed: boolean;
  authLoading: boolean;
  settings: SiteSettings | null;
  menus: DynamicMenu[];
  menuAccessMap: Record<string, MenuAccessEntry>;
  stats: PublicStats;
  currentPath: string;
  authModalOpen: boolean;
  authModalTab: 'login' | 'register' | 'forgot';
  toasts: ToastItem[];
  navigate: (path: string) => void;
  openAuthModal: (tab?: 'login' | 'register' | 'forgot') => void;
  closeAuthModal: () => void;
  setSession: (user: User | null, token: string | null) => void;
  signInWithGoogle: () => Promise<string | null>;
  clearGoogleToken: () => void;
  logout: () => Promise<void>;
  refreshBootstrap: () => Promise<void>;
  refreshSession: () => Promise<void>;
  notify: (message: string, type?: 'success' | 'error' | 'info') => void;
  dismissToast: (id: string) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

const rawBaseUrl = import.meta.env.BASE_URL || '/';
const ROUTE_BASE =
  rawBaseUrl.startsWith('/') && rawBaseUrl !== '/' ? rawBaseUrl.replace(/\/+$/, '') : '';

function toAppPath(pathname: string, search = ''): string {
  const normalized =
    ROUTE_BASE && pathname.startsWith(ROUTE_BASE)
      ? pathname.slice(ROUTE_BASE.length) || '/'
      : pathname || '/';
  return normalized + search;
}

function toBrowserPath(appPath: string): string {
  if (!ROUTE_BASE) return appPath;
  return appPath === '/' ? `${ROUTE_BASE}/` : `${ROUTE_BASE}${appPath}`;
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [firebaseAuthReady, setFirebaseAuthReady] = useState(false);
  const [googleAccessToken, setGoogleAccessToken] = useState<string | null>(null);
  const [adminClaimed, setAdminClaimed] = useState(true);
  const [authLoading, setAuthLoading] = useState(true);
  const [settings, setSettings] = useState<SiteSettings | null>(null);
  const [menus, setMenus] = useState<DynamicMenu[]>([]);
  const [menuAccessMap, setMenuAccessMap] = useState<Record<string, MenuAccessEntry>>({});
  const [stats, setStats] = useState<PublicStats>({
    totalPresentations: 0,
    totalDownloads: 0,
    totalCategories: 0,
  });
  const [currentPath, setCurrentPath] = useState<string>(
    () => toAppPath(window.location.pathname, window.location.search)
  );
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalTab, setAuthModalTab] = useState<'login' | 'register' | 'forgot'>('login');
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const syncedFbUidRef = useRef<string | null>(null);

  const notify = useCallback((message: string, type: 'success' | 'error' | 'info' = 'info') => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev, { id, message, type }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const refreshBootstrap = useCallback(async () => {
    try {
      const data = await apiFetch<{
        settings: SiteSettings;
        menus: DynamicMenu[];
        menuAccessMap: Record<string, MenuAccessEntry>;
        stats: PublicStats;
      }>('/api/public/bootstrap');
      setSettings(data.settings);
      setMenus(data.menus);
      setMenuAccessMap(data.menuAccessMap);
      setStats(data.stats);
      applyThemeToDocument(data.settings);
      document.title = `${data.settings.site_name} — Platform Berbagi & Eksplorasi Presentasi`;
    } catch (err) {
      console.error('Bootstrap error:', err);
      if (isBackendUnavailableError(err)) {
        const fbBootstrap = await fetchPublicBootstrapFromFirestore();
        if (fbBootstrap) {
          if (fbBootstrap.settings) {
            setSettings(fbBootstrap.settings);
            applyThemeToDocument(fbBootstrap.settings);
            document.title = `${fbBootstrap.settings.site_name} — Platform Berbagi & Eksplorasi Presentasi`;
          }
          if (fbBootstrap.menus.length > 0) {
            setMenus(fbBootstrap.menus);
          }
          setStats(fbBootstrap.stats);
        }
      }
      setMenus((prev) =>
        prev.length > 0
          ? prev
          : [
              {
                id: 1,
                key: 'beranda',
                label: 'Beranda',
                href: '/',
                icon: 'Home',
                sort_order: 1,
                is_active: 1,
                visibility_role: 'both',
                is_external: 0,
                is_system: 1,
              },
              {
                id: 2,
                key: 'galeri',
                label: 'Galeri PPT',
                href: '/galeri',
                icon: 'Presentation',
                sort_order: 2,
                is_active: 1,
                visibility_role: 'both',
                is_external: 0,
                is_system: 1,
              },
              {
                id: 3,
                key: 'kategori',
                label: 'Kategori',
                href: '/kategori',
                icon: 'Layers',
                sort_order: 3,
                is_active: 1,
                visibility_role: 'both',
                is_external: 0,
                is_system: 1,
              },
              {
                id: 4,
                key: 'tentang',
                label: 'Tentang',
                href: '/tentang',
                icon: 'Info',
                sort_order: 4,
                is_active: 1,
                visibility_role: 'both',
                is_external: 0,
                is_system: 1,
              },
            ]
      );
    }
  }, []);

  const refreshSession = useCallback(async () => {
    try {
      const res = await apiFetch<{ user: User | null; token: string | null; adminClaimed: boolean }>(
        '/api/auth/me'
      );
      setUser(res.user);
      setMemoryToken(res.token);
      setAdminClaimed(res.adminClaimed);
    } catch (err) {
      if (isBackendUnavailableError(err)) {
        if (auth.currentUser) {
          const fallbackUser = await buildUserFromFirebaseUser(auth.currentUser);
          setUser(fallbackUser);
          setMemoryToken(null);
          if (fallbackUser.role === 'admin') {
            setAdminClaimed(true);
          }
        } else {
          setUser(null);
          setMemoryToken(null);
          const localAdminExists = await hasLocalStaticAdmin().catch(() => false);
          setAdminClaimed(localAdminExists);
        }
      } else {
        setUser(null);
        setMemoryToken(null);
      }
    } finally {
      setAuthLoading(false);
    }
  }, []);

  useEffect(() => {
    void (async () => {
      await refreshSession();
      await refreshBootstrap();

      const params = new URLSearchParams(window.location.search);
      const verifyEmail = params.get('verify_email');
      const verifyCode = params.get('code');
      if (verifyEmail && verifyCode) {
        try {
          const res = await apiFetch<{ message: string }>('/api/auth/verify-email', {
            method: 'POST',
            body: JSON.stringify({ email: verifyEmail, code: verifyCode }),
          });
          notify(res.message, 'success');
          setAuthModalTab('login');
          setAuthModalOpen(true);
        } catch (err) {
          notify(
            err instanceof Error ? err.message : 'Verifikasi email gagal atau kedaluwarsa.',
            'error'
          );
          setAuthModalTab('login');
          setAuthModalOpen(true);
        } finally {
          const nextAppPath = toAppPath(window.location.pathname);
          window.history.replaceState({}, '', toBrowserPath(nextAppPath));
          setCurrentPath(nextAppPath);
        }
      }
    })();
  }, [refreshSession, refreshBootstrap, notify]);

  useEffect(() => {
    const unsubscribe = subscribeFirebaseWorkspaceAuth((fbUser, accessToken) => {
      setFirebaseUser(fbUser);
      setGoogleAccessToken(accessToken);
      setFirebaseAuthReady(true);
      if (fbUser) {
        void syncFirebaseUserProfile(fbUser).catch((err) => {
          console.error('Sinkronisasi profil Firebase gagal:', err);
        });
      } else {
        syncedFbUidRef.current = null;
      }
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (authLoading || !firebaseAuthReady || !firebaseUser) {
      return;
    }
    const fbEmail = (firebaseUser.email || '').trim().toLowerCase();
    const sameUser = Boolean(user && fbEmail && user.email.toLowerCase() === fbEmail);
    if (sameUser || syncedFbUidRef.current === firebaseUser.uid) {
      return;
    }
    syncedFbUidRef.current = firebaseUser.uid;
    void (async () => {
      if (firebaseUser.emailVerified) {
        try {
          const idToken = await firebaseUser.getIdToken();
          const sessionRes = await apiFetch<{ user: User; token: string }>('/api/auth/firebase-session', {
            method: 'POST',
            body: JSON.stringify({ idToken }),
          });
          setUser(sessionRes.user);
          setMemoryToken(sessionRes.token);
          if (sessionRes.user.role === 'admin') {
            setAdminClaimed(true);
          }
          await refreshBootstrap();
          return;
        } catch (err) {
          if (!isBackendUnavailableError(err)) {
            return;
          }
        }
      }
      if (!user) {
        const fallbackUser = await buildUserFromFirebaseUser(firebaseUser);
        setUser(fallbackUser);
        if (fallbackUser.role === 'admin') {
          setAdminClaimed(true);
        }
      }
    })();
  }, [authLoading, firebaseAuthReady, firebaseUser, user, refreshBootstrap]);

  useEffect(() => {
    const handlePop = () => {
      setCurrentPath(toAppPath(window.location.pathname, window.location.search));
    };
    window.addEventListener('popstate', handlePop);
    return () => window.removeEventListener('popstate', handlePop);
  }, []);

  const navigate = useCallback((target: string) => {
    if (target.startsWith('http://') || target.startsWith('https://')) {
      window.location.assign(target);
      return;
    }
    const browserTarget = toBrowserPath(target);
    if (window.location.pathname + window.location.search !== browserTarget) {
      window.history.pushState({}, '', browserTarget);
    }
    setCurrentPath(target);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const setSession = useCallback(
    (nextUser: User | null, nextToken: string | null) => {
      setUser(nextUser);
      setMemoryToken(nextToken);
      if (nextUser?.role === 'admin') {
        setAdminClaimed(true);
      }
      void refreshBootstrap();
    },
    [refreshBootstrap]
  );

  const signInWithGoogle = useCallback(async () => {
    const result = await signInWithGoogleWorkspace();
    setFirebaseUser(result.user);
    setGoogleAccessToken(result.accessToken);
    try {
      const idToken = await result.user.getIdToken();
      const sessionRes = await apiFetch<{ user: User; token: string }>('/api/auth/firebase-session', {
        method: 'POST',
        body: JSON.stringify({ idToken }),
      });
      setSession(sessionRes.user, sessionRes.token);
    } catch {
      const fallbackUser = await buildUserFromFirebaseUser(result.user);
      setSession(fallbackUser, null);
    }
    notify(`Masuk dengan Google sebagai ${result.user.displayName || result.user.email}.`, 'success');
    setAuthModalOpen(false);
    return result.accessToken;
  }, [notify, setSession]);

  const clearGoogleToken = useCallback(() => {
    clearGoogleAccessToken();
    setGoogleAccessToken(null);
  }, []);

  const logout = useCallback(async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // Abaikan kesalahan jaringan saat logout
    }
    try {
      if (auth.currentUser) {
        await firebaseSignOut(auth);
      }
    } catch {
      // Abaikan kesalahan signOut Firebase
    }
    clearGoogleAccessToken();
    setGoogleAccessToken(null);
    setUser(null);
    setMemoryToken(null);
    await refreshBootstrap();
    notify('Anda telah keluar dari akun.', 'info');
    if (toAppPath(window.location.pathname).startsWith('/admin')) {
      navigate('/');
    }
  }, [navigate, notify, refreshBootstrap]);

  const openAuthModal = useCallback((tab: 'login' | 'register' | 'forgot' = 'login') => {
    setAuthModalTab(tab);
    setAuthModalOpen(true);
  }, []);

  const closeAuthModal = useCallback(() => {
    setAuthModalOpen(false);
  }, []);

  return (
    <AppContext.Provider
      value={{
        user,
        firebaseUser,
        firebaseAuthReady,
        googleAccessToken,
        adminClaimed,
        authLoading,
        settings,
        menus,
        menuAccessMap,
        stats,
        currentPath,
        authModalOpen,
        authModalTab,
        toasts,
        navigate,
        openAuthModal,
        closeAuthModal,
        setSession,
        signInWithGoogle,
        clearGoogleToken,
        logout,
        refreshBootstrap,
        refreshSession,
        notify,
        dismissToast,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp harus digunakan di dalam AppProvider');
  return ctx;
}
