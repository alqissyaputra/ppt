import { initializeApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  updateProfile,
  type User as FirebaseUser,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  getDocFromServer,
  getFirestore,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

export const WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/drive',
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/drive.readonly',
  'https://www.googleapis.com/auth/presentations',
  'https://www.googleapis.com/auth/presentations.readonly',
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/spreadsheets.readonly',
] as const;

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();

for (const scope of WORKSPACE_SCOPES) {
  googleProvider.addScope(scope);
}
googleProvider.setCustomParameters({ prompt: 'consent select_account' });

// Cache access token OAuth hanya di memori JS (tidak pernah di localStorage/sessionStorage)
let cachedGoogleAccessToken: string | null = null;
let isSigningIn = false;

export function getGoogleAccessToken(): string | null {
  return cachedGoogleAccessToken;
}

export function clearGoogleAccessToken(): void {
  cachedGoogleAccessToken = null;
}

export function subscribeFirebaseWorkspaceAuth(
  onUpdate: (user: FirebaseUser | null, accessToken: string | null) => void
): () => void {
  return onAuthStateChanged(auth, (fbUser) => {
    if (!fbUser) {
      cachedGoogleAccessToken = null;
      onUpdate(null, null);
      return;
    }
    if (!isSigningIn && !cachedGoogleAccessToken) {
      onUpdate(fbUser, null);
      return;
    }
    onUpdate(fbUser, cachedGoogleAccessToken);
  });
}

export async function signInWithGoogleWorkspace(): Promise<{
  user: FirebaseUser;
  accessToken: string | null;
}> {
  isSigningIn = true;
  try {
    const result = await signInWithPopup(auth, googleProvider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    cachedGoogleAccessToken = credential?.accessToken || null;
    if (result.user) {
      await syncFirebaseUserProfile(result.user);
    }
    return {
      user: result.user,
      accessToken: cachedGoogleAccessToken,
    };
  } catch (err) {
    throw new Error(mapFirebaseAuthError(err));
  } finally {
    isSigningIn = false;
  }
}

export function firebaseEmailFromIdentifier(identifier: string): string {
  const clean = identifier.trim().toLowerCase();
  if (!clean) return '';
  if (clean.includes('@')) return clean;
  const sanitized = clean.replace(/[^a-zA-Z0-9._-]/g, '');
  return sanitized ? `${sanitized}@akun.lokal` : '';
}

export function isFirebaseProviderUnavailableError(err: unknown): boolean {
  const code =
    err && typeof err === 'object' && 'code' in err ? String((err as { code?: unknown }).code) : '';
  return (
    code === 'auth/operation-not-allowed' ||
    code === 'auth/admin-restricted-operation' ||
    code === 'auth/unauthorized-domain'
  );
}

class FirebaseFriendlyError extends Error {
  code: string;
  constructor(message: string, code: string) {
    super(message);
    this.code = code;
  }
}

export function mapFirebaseAuthError(err: unknown): string {
  const code =
    err && typeof err === 'object' && 'code' in err ? String((err as { code?: unknown }).code) : '';
  const host = typeof window !== 'undefined' ? window.location.hostname : '';
  switch (code) {
    case 'auth/unauthorized-domain':
      return `Domain "${host || 'ini'}" belum diizinkan untuk login Google di Firebase Console (Authentication → Settings → Authorized domains). Anda tetap bisa masuk tanpa Google menggunakan Username atau Email & Kata Sandi.`;
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return 'Jendela login Google ditutup sebelum proses masuk selesai.';
    case 'auth/popup-blocked':
      return 'Pop-up login Google diblokir peramban. Izinkan pop-up atau masuk dengan Username/Email & Kata Sandi.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Username/email atau kata sandi salah.';
    case 'auth/email-already-in-use':
      return 'Username atau alamat email tersebut sudah terdaftar.';
    case 'auth/weak-password':
      return 'Kata sandi terlalu lemah. Gunakan minimal 8 karakter.';
    case 'auth/invalid-email':
      return 'Format username atau email tidak valid.';
    case 'auth/operation-not-allowed':
    case 'auth/admin-restricted-operation':
      return 'Metode Email/Sandi belum diaktifkan di Firebase Console.';
    case 'auth/too-many-requests':
      return 'Terlalu banyak percobaan. Silakan tunggu beberapa saat lalu coba lagi.';
    case 'auth/network-request-failed':
      return 'Koneksi jaringan ke layanan autentikasi terputus.';
    default:
      return err instanceof Error ? err.message : 'Autentikasi gagal.';
  }
}

function wrapFirebaseError(err: unknown): FirebaseFriendlyError {
  const code =
    err && typeof err === 'object' && 'code' in err ? String((err as { code?: unknown }).code) : '';
  return new FirebaseFriendlyError(mapFirebaseAuthError(err), code);
}

export async function loginWithFirebaseEmailPassword(
  identifier: string,
  password: string
): Promise<FirebaseUser> {
  const targetEmail = firebaseEmailFromIdentifier(identifier);
  if (!targetEmail) {
    throw new Error('Masukkan username atau alamat email yang valid.');
  }
  try {
    const cred = await signInWithEmailAndPassword(auth, targetEmail, password);
    if (cred.user.emailVerified) {
      void syncFirebaseUserProfile(cred.user).catch(() => {});
    }
    return cred.user;
  } catch (err) {
    throw wrapFirebaseError(err);
  }
}

export async function registerWithFirebaseEmailPassword(
  name: string,
  username: string,
  email: string,
  password: string
): Promise<FirebaseUser> {
  const cleanName = name.trim();
  const cleanUsername = username.trim().toLowerCase().replace(/\s+/g, '');
  const cleanEmail = email.trim().toLowerCase();
  if (cleanName.length < 2) {
    throw new Error('Nama lengkap minimal 2 karakter.');
  }
  if (!cleanUsername && !cleanEmail) {
    throw new Error('Isi minimal username atau alamat email.');
  }
  if (cleanUsername && !/^[a-zA-Z0-9._-]{3,32}$/.test(cleanUsername)) {
    throw new Error('Username harus 3–32 karakter (huruf, angka, titik, garis bawah, atau strip).');
  }
  const targetEmail = cleanEmail || `${cleanUsername}@akun.lokal`;
  try {
    const cred = await createUserWithEmailAndPassword(auth, targetEmail, password);
    await updateProfile(cred.user, { displayName: cleanName });
    return cred.user;
  } catch (err) {
    throw wrapFirebaseError(err);
  }
}

export async function resetPasswordWithFirebaseEmail(identifier: string): Promise<string> {
  const clean = identifier.trim().toLowerCase();
  if (!clean.includes('@') || clean.endsWith('@akun.lokal')) {
    throw new Error(
      'Pemulihan kata sandi pada host statis memerlukan alamat email aktif (bukan username saja).'
    );
  }
  try {
    await sendPasswordResetEmail(auth, clean);
    return `Tautan pemulihan kata sandi telah dikirim ke ${clean}.`;
  } catch (err) {
    throw wrapFirebaseError(err);
  }
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

// Uji konektivitas awal ke Firestore
export async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();

// Sinkronisasi profil pengguna Google ke Firestore sesuai batasan blueprint & aturan keamanan
export async function syncFirebaseUserProfile(fbUser: FirebaseUser): Promise<void> {
  if (!fbUser.emailVerified) return;

  const uid = fbUser.uid.slice(0, 128);
  const rawName = (fbUser.displayName || fbUser.email?.split('@')[0] || 'Pengguna').trim();
  const displayName = rawName.length >= 2 ? rawName.slice(0, 80) : `${rawName} User`.slice(0, 80);
  const photoUrl = fbUser.photoURL ? fbUser.photoURL.slice(0, 500) : undefined;
  const email = (fbUser.email || '').slice(0, 254);

  const publicPath = `users/${uid}`;
  const publicRef = doc(db, 'users', uid);

  try {
    const snap = await getDoc(publicRef);
    if (!snap.exists()) {
      await setDoc(publicRef, {
        uid,
        displayName,
        ...(photoUrl ? { photoUrl } : {}),
        role: 'user',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(publicRef, {
        displayName,
        ...(photoUrl ? { photoUrl } : {}),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, publicPath);
  }

  if (email) {
    const privatePath = `users/${uid}/private/info`;
    const privateRef = doc(db, 'users', uid, 'private', 'info');
    try {
      const privSnap = await getDoc(privateRef);
      if (!privSnap.exists()) {
        await setDoc(privateRef, {
          uid,
          email,
          updatedAt: serverTimestamp(),
        });
      } else {
        await updateDoc(privateRef, {
          email,
          updatedAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, privatePath);
    }
  }
}
