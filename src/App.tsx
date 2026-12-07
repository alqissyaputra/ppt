/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { AppProvider, useApp } from './context/AppContext';
import { Navbar } from './components/Navbar';
import { Footer } from './components/Footer';
import { AuthModal } from './components/AuthModal';
import { ToastContainer } from './components/ToastContainer';
import { HomePage } from './pages/HomePage';
import { GalleryPage } from './pages/GalleryPage';
import { DetailPage } from './pages/DetailPage';
import { UploadPage } from './pages/UploadPage';
import {
  AboutPage,
  CategoriesPage,
  FavoritesPage,
  MenuDisabledNotice,
  MyPresentationsPage,
  ProfilePage,
} from './pages/UserSpacePages';
import { AdminPage } from './pages/AdminPage';

function AppRouter() {
  const { user, currentPath, menuAccessMap, authLoading } = useApp();
  const cleanPath = currentPath.split('?')[0] || '/';

  // Portal Admin memiliki tata letak sidebar khusus tanpa Navbar/Footer publik
  if (cleanPath === '/admin' || cleanPath.startsWith('/admin/')) {
    return (
      <>
        <AdminPage />
        <ToastContainer />
      </>
    );
  }

  // Helper pengecekan apakah menu pengguna terkait aktif dan boleh diakses peran saat ini
  const isMenuBlocked = (key: string): string | null => {
    if (user?.role === 'admin') return null;
    const entry = menuAccessMap[key];
    if (!entry) return null;
    if (!entry.isActive) return entry.label;
    if (entry.visibilityRole === 'guest' && user) return entry.label;
    return null;
  };

  const renderPage = () => {
    if (authLoading) {
      return (
        <div className="mx-auto max-w-7xl px-4 py-16 space-y-6 animate-pulse">
          <div className="h-10 w-2/3 rounded-xl bg-[var(--color-surface-muted)]" />
          <div className="h-72 w-full rounded-2xl bg-[var(--color-surface-muted)]" />
        </div>
      );
    }

    if (cleanPath === '/' || cleanPath === '/beranda') {
      const blocked = isMenuBlocked('beranda');
      if (blocked) return <MenuDisabledNotice label={blocked} />;
      return <HomePage />;
    }
    if (cleanPath === '/galeri') {
      const blocked = isMenuBlocked('galeri');
      if (blocked) return <MenuDisabledNotice label={blocked} />;
      return <GalleryPage />;
    }
    if (cleanPath === '/upload') {
      const blocked = isMenuBlocked('upload');
      if (blocked) return <MenuDisabledNotice label={blocked} />;
      return <UploadPage />;
    }
    if (cleanPath === '/ppt-saya') {
      const blocked = isMenuBlocked('ppt-saya');
      if (blocked) return <MenuDisabledNotice label={blocked} />;
      return <MyPresentationsPage />;
    }
    if (cleanPath === '/favorit') {
      const blocked = isMenuBlocked('favorit');
      if (blocked) return <MenuDisabledNotice label={blocked} />;
      return <FavoritesPage />;
    }
    if (cleanPath === '/kategori') {
      const blocked = isMenuBlocked('kategori');
      if (blocked) return <MenuDisabledNotice label={blocked} />;
      return <CategoriesPage />;
    }
    if (cleanPath === '/profil') {
      const blocked = isMenuBlocked('profil');
      if (blocked) return <MenuDisabledNotice label={blocked} />;
      return <ProfilePage />;
    }
    if (cleanPath === '/tentang') {
      const blocked = isMenuBlocked('tentang');
      if (blocked) return <MenuDisabledNotice label={blocked} />;
      return <AboutPage />;
    }
    if (cleanPath.startsWith('/presentasi/')) {
      const slugOrId = cleanPath.replace('/presentasi/', '').split('/')[0];
      return <DetailPage slugOrId={slugOrId} />;
    }

    return <HomePage />;
  };

  return (
    <div className="min-h-screen flex flex-col bg-[var(--color-background)] text-[var(--color-text)]">
      <Navbar />
      <main className="flex-1">{renderPage()}</main>
      <Footer />
      <AuthModal />
      <ToastContainer />
    </div>
  );
}

export default function App() {
  return (
    <AppProvider>
      <AppRouter />
    </AppProvider>
  );
}
