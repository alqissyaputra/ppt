import React, { useEffect, useState } from 'react';
import {
  AtSign,
  CheckCircle2,
  Loader2,
  Lock,
  Mail,
  ShieldCheck,
  User as UserIcon,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  isFirebaseProviderUnavailableError,
  loginWithFirebaseEmailPassword,
  registerWithFirebaseEmailPassword,
  resetPasswordWithFirebaseEmail,
} from '../firebase';
import { ApiError, apiFetch } from '../lib/api';
import { buildUserFromFirebaseUser, isBackendUnavailableError } from '../lib/firestoreSync';
import {
  hasLocalStaticAccount,
  loginLocalStaticAccount,
  registerLocalStaticAccount,
  resetLocalStaticPassword,
} from '../lib/localAuth';
import { GoogleSignInButton } from './GoogleSignInButton';
import type { User } from '../types';

type AuthTab = 'login' | 'register' | 'forgot' | 'verify';

export function AuthModal() {
  const { authModalOpen, authModalTab, closeAuthModal, setSession, signInWithGoogle, notify } =
    useApp();
  const [tab, setTab] = useState<AuthTab>(authModalTab);
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [verifyCode, setVerifyCode] = useState('');
  const [issuedDemoVerifyCode, setIssuedDemoVerifyCode] = useState<string | null>(null);
  const [sentViaSmtp, setSentViaSmtp] = useState(false);
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [resetRequested, setResetRequested] = useState(false);
  const [issuedDemoToken, setIssuedDemoToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [resendLoading, setResendLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  useEffect(() => {
    setTab(authModalTab);
    setErrorMsg(null);
    setInfoMsg(null);
  }, [authModalTab, authModalOpen]);

  if (!authModalOpen) return null;

  const handleGoogleSignIn = async () => {
    setErrorMsg(null);
    setInfoMsg(null);
    setGoogleLoading(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal masuk dengan akun Google.'
      );
    } finally {
      setGoogleLoading(false);
    }
  };

  const handleResendVerification = async () => {
    if (!email.trim()) {
      setErrorMsg('Masukkan alamat email terlebih dahulu.');
      return;
    }
    setErrorMsg(null);
    setInfoMsg(null);
    setResendLoading(true);
    try {
      const res = await apiFetch<{
        message: string;
        alreadyVerified?: boolean;
        sentViaSmtp?: boolean;
        demoVerificationCode?: string;
      }>('/api/auth/resend-verification', {
        method: 'POST',
        body: JSON.stringify({ email }),
      });

      if (res.alreadyVerified) {
        setInfoMsg(res.message);
        setTab('login');
        return;
      }

      setSentViaSmtp(Boolean(res.sentViaSmtp));
      setIssuedDemoVerifyCode(res.demoVerificationCode || null);
      setInfoMsg(res.message);
      notify(res.message, 'info');
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Gagal mengirim ulang kode verifikasi.');
    } finally {
      setResendLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);
    setLoading(true);
    try {
      if (tab === 'login') {
        try {
          const res = await apiFetch<{ user: User; token: string }>('/api/auth/login', {
            method: 'POST',
            body: JSON.stringify({ identifier, email: identifier, password }),
          });
          setSession(res.user, res.token);
          notify(`Selamat datang kembali, ${res.user.name}.`, 'success');
          closeAuthModal();
        } catch (err) {
          if (isBackendUnavailableError(err)) {
            if (await hasLocalStaticAccount(identifier)) {
              const localUser = await loginLocalStaticAccount(identifier, password);
              setSession(localUser, null);
              notify(`Selamat datang kembali, ${localUser.name}.`, 'success');
              closeAuthModal();
              return;
            }
            try {
              const fbUser = await loginWithFirebaseEmailPassword(identifier, password);
              const fallbackUser = await buildUserFromFirebaseUser(fbUser);
              setSession(fallbackUser, null);
              notify(`Selamat datang kembali, ${fallbackUser.name}.`, 'success');
              closeAuthModal();
              return;
            } catch (fbErr) {
              if (isFirebaseProviderUnavailableError(fbErr)) {
                throw new Error(
                  'Akun belum ditemukan secara lokal. Silakan daftar akun baru melalui tab Daftar tanpa perlu Google.'
                );
              }
              throw fbErr;
            }
          }
          throw err;
        }
      } else if (tab === 'register') {
        try {
          const res = await apiFetch<{
            requiresVerification: boolean;
            user?: User;
            token?: string;
            email?: string;
            sentViaSmtp?: boolean;
            demoVerificationCode?: string;
            message: string;
          }>('/api/auth/register', {
            method: 'POST',
            body: JSON.stringify({ name, username, email, password }),
          });

          if (!res.requiresVerification && res.user && res.token) {
            setSession(res.user, res.token);
            notify(res.message, 'success');
            closeAuthModal();
            return;
          }

          setEmail(res.email || email);
          setPassword('');
          setVerifyCode('');
          setSentViaSmtp(Boolean(res.sentViaSmtp));
          setIssuedDemoVerifyCode(res.demoVerificationCode || null);
          setInfoMsg(res.message);
          setTab('verify');
          notify(res.message, 'info');
        } catch (err) {
          if (isBackendUnavailableError(err)) {
            try {
              const fbUser = await registerWithFirebaseEmailPassword(name, username, email, password);
              const fallbackUser = await buildUserFromFirebaseUser(fbUser);
              setSession(fallbackUser, null);
              notify(`Pendaftaran berhasil! Selamat datang, ${fallbackUser.name}.`, 'success');
              closeAuthModal();
              return;
            } catch (fbErr) {
              if (isFirebaseProviderUnavailableError(fbErr)) {
                const localUser = await registerLocalStaticAccount({
                  name,
                  username,
                  email,
                  password,
                });
                setSession(localUser, null);
                notify(
                  `Akun lokal berhasil dibuat tanpa Google! Selamat datang, ${localUser.name}.`,
                  'success'
                );
                closeAuthModal();
                return;
              }
              throw fbErr;
            }
          }
          throw err;
        }
      } else if (tab === 'verify') {
        const res = await apiFetch<{ verified: boolean; email: string; message: string }>(
          '/api/auth/verify-email',
          {
            method: 'POST',
            body: JSON.stringify({ email, code: verifyCode }),
          }
        );
        notify(res.message, 'success');
        setIssuedDemoVerifyCode(null);
        setVerifyCode('');
        setPassword('');
        setIdentifier(res.email || email);
        setEmail(res.email || email);
        setInfoMsg(res.message);
        setTab('login');
      } else if (tab === 'forgot') {
        if (!resetRequested) {
          try {
            const res = await apiFetch<{ message: string; demoResetToken?: string }>(
              '/api/auth/forgot-password',
              {
                method: 'POST',
                body: JSON.stringify({ identifier, email: identifier }),
              }
            );
            setResetRequested(true);
            if (res.demoResetToken) {
              setIssuedDemoToken(res.demoResetToken);
              setResetToken(res.demoResetToken);
            }
            notify(res.message, 'info');
          } catch (err) {
            if (isBackendUnavailableError(err)) {
              if (await hasLocalStaticAccount(identifier)) {
                setResetRequested(true);
                setIssuedDemoToken('LOCAL-RESET');
                setResetToken('LOCAL-RESET');
                setInfoMsg('Akun lokal ditemukan. Masukkan kata sandi baru Anda.');
                return;
              }
              try {
                const msg = await resetPasswordWithFirebaseEmail(identifier);
                setInfoMsg(msg);
                notify(msg, 'success');
                return;
              } catch (fbErr) {
                if (isFirebaseProviderUnavailableError(fbErr)) {
                  throw new Error('Akun dengan username atau email tersebut belum ditemukan secara lokal.');
                }
                throw fbErr;
              }
            }
            throw err;
          }
        } else {
          if (resetToken === 'LOCAL-RESET' && (await hasLocalStaticAccount(identifier))) {
            await resetLocalStaticPassword(identifier, newPassword);
            notify('Kata sandi akun lokal berhasil diperbarui. Silakan masuk.', 'success');
            setResetRequested(false);
            setIssuedDemoToken(null);
            setResetToken('');
            setNewPassword('');
            setInfoMsg('Kata sandi berhasil diperbarui. Silakan masuk.');
            setTab('login');
            return;
          }
          const res = await apiFetch<{ message: string }>('/api/auth/reset-password', {
            method: 'POST',
            body: JSON.stringify({ identifier, email: identifier, token: resetToken, newPassword }),
          });
          notify(res.message, 'success');
          setResetRequested(false);
          setIssuedDemoToken(null);
          setInfoMsg(res.message);
          setTab('login');
        }
      }
    } catch (err) {
      if (err instanceof ApiError && err.data?.requiresVerification) {
        const pendingEmail = String(err.data.email || identifier || email);
        setEmail(pendingEmail);
        setVerifyCode('');
        setIssuedDemoVerifyCode(null);
        setErrorMsg(err.message);
        setTab('verify');
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Terjadi kesalahan pada server.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
    >
      <div className="my-6 w-full max-w-md rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-6 sm:p-8 shadow-xl">
        <div className="flex items-center justify-between mb-5">
          <h2 id="auth-modal-title" className="font-display text-xl font-bold text-[var(--color-text)]">
            {tab === 'login'
              ? 'Masuk ke Akun'
              : tab === 'register'
                ? 'Daftar Akun Baru'
                : tab === 'verify'
                  ? 'Verifikasi Email Anda'
                  : 'Reset Kata Sandi'}
          </h2>
          <button
            type="button"
            onClick={closeAuthModal}
            className="rounded-lg p-1.5 text-[var(--color-text-muted)] hover:bg-[var(--color-surface-muted)] transition-colors"
            aria-label="Tutup dialog"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {tab !== 'verify' ? (
          <div className="grid grid-cols-3 gap-1 rounded-xl bg-[var(--color-surface-muted)] p-1 mb-6">
            <button
              type="button"
              onClick={() => {
                setTab('login');
                setErrorMsg(null);
                setInfoMsg(null);
              }}
              className={`rounded-lg py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                tab === 'login'
                  ? 'bg-[var(--color-surface)] text-[var(--color-text)] shadow-xs'
                  : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)]'
              }`}
            >
              Masuk
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('register');
                setErrorMsg(null);
                setInfoMsg(null);
              }}
              className={`rounded-lg py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                tab === 'register'
                  ? 'bg-[var(--color-surface)] text-[var(--color-text)] shadow-xs'
                  : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)]'
              }`}
            >
              Daftar
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('forgot');
                setErrorMsg(null);
                setInfoMsg(null);
              }}
              className={`rounded-lg py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                tab === 'forgot'
                  ? 'bg-[var(--color-surface)] text-[var(--color-text)] shadow-xs'
                  : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)]'
              }`}
            >
              Lupa Sandi
            </button>
          </div>
        ) : null}

        {infoMsg ? (
          <div className="mb-4 flex items-start gap-2.5 rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-300">
            <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />
            <span>{infoMsg}</span>
          </div>
        ) : null}

        {errorMsg ? (
          <div className="mb-4 rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-sm text-rose-700 dark:text-rose-300">
            {errorMsg}
          </div>
        ) : null}

        <form onSubmit={handleSubmit} className="space-y-4">
          {tab === 'verify' ? (
            <>
              <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-muted)] p-4 text-xs text-[var(--color-text-muted)] leading-relaxed space-y-2">
                <div className="flex items-center gap-2 font-semibold text-[var(--color-text)]">
                  <ShieldCheck className="w-4 h-4 text-[var(--color-primary)] shrink-0" />
                  <span>Verifikasi Wajib Sebelum Login Pertama Kali</span>
                </div>
                <p>
                  {sentViaSmtp
                    ? `Masukkan kode verifikasi 6 digit yang telah kami kirim ke ${email || 'email Anda'}.`
                    : `Masukkan kode verifikasi 6 digit untuk mengaktifkan akun ${email || 'Anda'} sebelum masuk.`}
                </p>
                {issuedDemoVerifyCode ? (
                  <div className="mt-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 flex items-center justify-between gap-2">
                    <span className="text-[11px] text-[var(--color-text-muted)]">
                      Kode pratinjau lokal:
                    </span>
                    <span className="font-mono text-sm font-bold tracking-widest text-[var(--color-primary)]">
                      {issuedDemoVerifyCode}
                    </span>
                  </div>
                ) : null}
              </div>

              <div>
                <label className="block text-sm font-medium text-[var(--color-text)] mb-1.5">
                  Alamat Email
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-[var(--color-text-muted)] absolute left-3.5 top-3" />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="nama@domain.com"
                    className="w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] pl-10 pr-4 py-2.5 text-sm text-[var(--color-text)] focus:border-[var(--color-primary)] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-[var(--color-text)] mb-1.5">
                  Kode Verifikasi (6 Digit)
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="\d{6}"
                  maxLength={6}
                  required
                  value={verifyCode}
                  onChange={(e) => setVerifyCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="123456"
                  className="w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] px-4 py-2.5 text-center text-lg font-mono font-bold tracking-[0.4em] text-[var(--color-text)] focus:border-[var(--color-primary)] focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-between text-xs pt-1">
                <button
                  type="button"
                  disabled={resendLoading}
                  onClick={() => void handleResendVerification()}
                  className="font-semibold text-[var(--color-primary)] hover:underline disabled:opacity-50"
                >
                  {resendLoading ? 'Mengirim ulang...' : 'Kirim Ulang Kode'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTab('login');
                    setErrorMsg(null);
                    setInfoMsg(null);
                  }}
                  className="text-[var(--color-text-muted)] hover:text-[var(--color-text)]"
                >
                  Kembali ke Masuk
                </button>
              </div>
            </>
          ) : tab === 'register' ? (
            <>
              <div>
                <label className="block text-sm font-medium text-[var(--color-text)] mb-1.5">
                  Nama Lengkap
                </label>
                <div className="relative">
                  <UserIcon className="w-4 h-4 text-[var(--color-text-muted)] absolute left-3.5 top-3" />
                  <input
                    type="text"
                    required
                    minLength={2}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Contoh: Budi Santoso"
                    className="w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] pl-10 pr-4 py-2.5 text-sm text-[var(--color-text)] focus:border-[var(--color-primary)] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-[var(--color-text)] mb-1.5">
                  Username
                </label>
                <div className="relative">
                  <AtSign className="w-4 h-4 text-[var(--color-text-muted)] absolute left-3.5 top-3" />
                  <input
                    type="text"
                    required={!email.trim()}
                    minLength={3}
                    maxLength={32}
                    value={username}
                    onChange={(e) => setUsername(e.target.value.replace(/\s+/g, ''))}
                    placeholder="Contoh: budi.santoso"
                    className="w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] pl-10 pr-4 py-2.5 text-sm text-[var(--color-text)] focus:border-[var(--color-primary)] focus:outline-none"
                  />
                </div>
                <p className="mt-1 text-[11px] text-[var(--color-text-muted)]">
                  Bisa langsung dipakai untuk masuk tanpa memerlukan Gmail.
                </p>
              </div>

              <div>
                <label className="block text-sm font-medium text-[var(--color-text)] mb-1.5">
                  Email (Opsional &mdash; bebas domain apa saja)
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-[var(--color-text-muted)] absolute left-3.5 top-3" />
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="Opsional: nama@yahoo.com / kantor.id"
                    className="w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] pl-10 pr-4 py-2.5 text-sm text-[var(--color-text)] focus:border-[var(--color-primary)] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-[var(--color-text)] mb-1.5">
                  Kata Sandi
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-[var(--color-text-muted)] absolute left-3.5 top-3" />
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Minimal 8 karakter"
                    className="w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] pl-10 pr-4 py-2.5 text-sm text-[var(--color-text)] focus:border-[var(--color-primary)] focus:outline-none"
                  />
                </div>
              </div>
            </>
          ) : (
            <>
              <div>
                <label className="block text-sm font-medium text-[var(--color-text)] mb-1.5">
                  Username atau Email
                </label>
                <div className="relative">
                  <UserIcon className="w-4 h-4 text-[var(--color-text-muted)] absolute left-3.5 top-3" />
                  <input
                    type="text"
                    required
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="Username atau email apa saja"
                    className="w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] pl-10 pr-4 py-2.5 text-sm text-[var(--color-text)] focus:border-[var(--color-primary)] focus:outline-none"
                  />
                </div>
              </div>

              {tab !== 'forgot' ? (
                <div>
                  <label className="block text-sm font-medium text-[var(--color-text)] mb-1.5">
                    Kata Sandi
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-[var(--color-text-muted)] absolute left-3.5 top-3" />
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Minimal 8 karakter"
                      className="w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] pl-10 pr-4 py-2.5 text-sm text-[var(--color-text)] focus:border-[var(--color-primary)] focus:outline-none"
                    />
                  </div>
                </div>
              ) : null}

              {tab === 'forgot' && resetRequested ? (
                <>
                  {issuedDemoToken ? (
                    <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-muted)] p-3 text-xs text-[var(--color-text-muted)]">
                      Token pemulihan pratinjau lokal:{' '}
                      <span className="font-mono font-semibold text-[var(--color-text)]">
                        {issuedDemoToken}
                      </span>
                    </div>
                  ) : null}
                  <div>
                    <label className="block text-sm font-medium text-[var(--color-text)] mb-1.5">
                      Token Pemulihan
                    </label>
                    <input
                      type="text"
                      required
                      value={resetToken}
                      onChange={(e) => setResetToken(e.target.value)}
                      className="w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] px-4 py-2.5 text-sm font-mono text-[var(--color-text)] focus:border-[var(--color-primary)] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-[var(--color-text)] mb-1.5">
                      Kata Sandi Baru
                    </label>
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Minimal 8 karakter"
                      className="w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] px-4 py-2.5 text-sm text-[var(--color-text)] focus:border-[var(--color-primary)] focus:outline-none"
                    />
                  </div>
                </>
              ) : null}
            </>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full flex items-center justify-center gap-2 rounded-xl bg-[var(--color-primary)] px-4 py-2.5 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-60 transition-opacity"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
            <span>
              {tab === 'login'
                ? 'Masuk Sekarang'
                : tab === 'register'
                  ? 'Daftar Sekarang'
                  : tab === 'verify'
                    ? 'Verifikasi Email'
                    : resetRequested
                      ? 'Simpan Kata Sandi Baru'
                      : 'Kirim Token Pemulihan'}
            </span>
          </button>
        </form>

        {tab !== 'verify' ? (
          <>
            <div className="relative my-5">
              <div className="absolute inset-0 flex items-center">
                <div className="w-full border-t border-[var(--color-border)]" />
              </div>
              <div className="relative flex justify-center text-xs">
                <span className="bg-[var(--color-surface)] px-3 text-[var(--color-text-muted)]">
                  atau masuk dengan Google (opsional)
                </span>
              </div>
            </div>

            <GoogleSignInButton
              loading={googleLoading}
              onClick={() => void handleGoogleSignIn()}
              label="Sign in with Google"
              className="w-full"
            />
          </>
        ) : null}
      </div>
    </div>
  );
}
