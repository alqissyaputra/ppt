import React, { useState } from 'react';
import { signOut } from 'firebase/auth';
import { ArrowLeft, KeyRound, Loader2, ShieldCheck } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import {
  auth,
  isFirebaseProviderUnavailableError,
  loginWithFirebaseEmailPassword,
} from '../../firebase';
import { apiFetch } from '../../lib/api';
import { buildUserFromFirebaseUser, isBackendUnavailableError } from '../../lib/firestoreSync';
import {
  hasLocalStaticAccount,
  hasLocalStaticAdmin,
  loginLocalStaticAccount,
  registerLocalStaticAccount,
} from '../../lib/localAuth';
import { GoogleSignInButton } from '../../components/GoogleSignInButton';
import type { User } from '../../types';

export function AdminAuthView() {
  const { adminClaimed, setSession, signInWithGoogle, navigate, notify } = useApp();
  const [name, setName] = useState('Administrator Galeri PPT');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleGoogleAdminSignIn = async () => {
    setErrorMsg(null);
    setGoogleLoading(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal masuk dengan Google Admin.');
    } finally {
      setGoogleLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setLoading(true);
    try {
      if (!adminClaimed) {
        const res = await apiFetch<{ user: User; token: string }>('/api/auth/admin/claim', {
          method: 'POST',
          body: JSON.stringify({ name, identifier: email, email, password }),
        });
        setSession(res.user, res.token);
        notify('Akun administrator pertama berhasil diaktivasi.', 'success');
      } else {
        const res = await apiFetch<{ user: User; token: string }>('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ identifier: email, email, password, adminPortal: true }),
        });
        setSession(res.user, res.token);
        notify(`Selamat datang di Dashboard Admin, ${res.user.name}.`, 'success');
      }
    } catch (err) {
      if (isBackendUnavailableError(err)) {
        try {
          if (await hasLocalStaticAccount(email)) {
            const localAdmin = await loginLocalStaticAccount(email, password, true);
            setSession(localAdmin, null);
            notify(`Selamat datang di Dashboard Admin, ${localAdmin.name}.`, 'success');
            return;
          }
          if (!(await hasLocalStaticAdmin()) && !adminClaimed) {
            const isEmail = email.includes('@');
            const localAdmin = await registerLocalStaticAccount({
              name,
              username: isEmail ? '' : email,
              email: isEmail ? email : '',
              password,
              role: 'admin',
            });
            setSession(localAdmin, null);
            notify('Akun administrator lokal berhasil diaktivasi tanpa Google.', 'success');
            return;
          }
          const fbUser = await loginWithFirebaseEmailPassword(email, password);
          const fallbackUser = await buildUserFromFirebaseUser(fbUser);
          if (fallbackUser.role !== 'admin') {
            await signOut(auth).catch(() => {});
            setErrorMsg('Akun ini tidak memiliki hak akses administrator.');
            return;
          }
          setSession(fallbackUser, null);
          notify(`Selamat datang di Dashboard Admin, ${fallbackUser.name}.`, 'success');
        } catch (fbErr) {
          if (isFirebaseProviderUnavailableError(fbErr) && !(await hasLocalStaticAdmin())) {
            const isEmail = email.includes('@');
            const localAdmin = await registerLocalStaticAccount({
              name,
              username: isEmail ? '' : email,
              email: isEmail ? email : '',
              password,
              role: 'admin',
            });
            setSession(localAdmin, null);
            notify('Akun administrator lokal berhasil diaktivasi tanpa Google.', 'success');
            return;
          }
          setErrorMsg(fbErr instanceof Error ? fbErr.message : 'Autentikasi admin gagal.');
        }
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Autentikasi admin gagal.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-[var(--color-background)] px-4 py-12">
      <div className="w-full max-w-md rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-6 sm:p-8 shadow-sm space-y-6">
        <div className="flex items-center justify-between">
          <div className="inline-flex items-center gap-2 text-sm font-semibold text-[var(--color-primary)]">
            {adminClaimed ? (
              <ShieldCheck className="w-5 h-5" />
            ) : (
              <KeyRound className="w-5 h-5" />
            )}
            <span>
              {adminClaimed ? 'Portal Administrator' : 'Aktivasi Admin Pertama'}
            </span>
          </div>
          <button
            type="button"
            onClick={() => navigate('/')}
            className="inline-flex items-center gap-1 text-xs font-medium text-[var(--color-text-muted)] hover:text-[var(--color-text)]"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Beranda</span>
          </button>
        </div>

        <div className="space-y-1">
          <h1 className="font-display text-2xl font-bold text-[var(--color-text)]">
            {adminClaimed ? 'Masuk Dashboard Admin' : 'Buat Akun Admin Utama'}
          </h1>
          <p className="text-sm text-[var(--color-text-muted)]">
            {adminClaimed
              ? 'Masukkan kredensial administrator untuk mengelola konten, menu dinamis, dan tampilan situs.'
              : 'Belum ada administrator terdaftar. Daftarkan akun administrator pertama untuk mengunci portal admin.'}
          </p>
        </div>

        {errorMsg ? (
          <div className="rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 px-4 py-3 text-sm text-rose-700 dark:text-rose-300">
            {errorMsg}
          </div>
        ) : null}

        <form onSubmit={handleSubmit} className="space-y-4">
          {!adminClaimed ? (
            <div>
              <label className="block text-sm font-medium text-[var(--color-text)] mb-1">
                Nama Lengkap Admin
              </label>
              <input
                type="text"
                required
                minLength={2}
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] px-4 py-2.5 text-sm text-[var(--color-text)] focus:border-[var(--color-primary)] focus:outline-none"
              />
            </div>
          ) : null}

          <div>
            <label className="block text-sm font-medium text-[var(--color-text)] mb-1">
              Username atau Email Administrator
            </label>
            <input
              type="text"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Username atau email admin"
              className="w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] px-4 py-2.5 text-sm text-[var(--color-text)] focus:border-[var(--color-primary)] focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-[var(--color-text)] mb-1">
              Kata Sandi
            </label>
            <input
              type="password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Minimal 8 karakter"
              className="w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] px-4 py-2.5 text-sm text-[var(--color-text)] focus:border-[var(--color-primary)] focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[var(--color-primary)] px-4 py-2.5 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-60"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
            <span>{adminClaimed ? 'Masuk ke Panel Admin' : 'Aktifkan Akun Admin'}</span>
          </button>
        </form>

        <div className="relative">
          <div className="absolute inset-0 flex items-center">
            <div className="w-full border-t border-[var(--color-border)]" />
          </div>
          <div className="relative flex justify-center text-xs">
            <span className="bg-[var(--color-surface)] px-3 text-[var(--color-text-muted)]">
              atau masuk dengan Google Admin (opsional)
            </span>
          </div>
        </div>

        <GoogleSignInButton
          loading={googleLoading}
          onClick={() => void handleGoogleAdminSignIn()}
          label="Sign in with Google"
          className="w-full"
        />
      </div>
    </div>
  );
}
