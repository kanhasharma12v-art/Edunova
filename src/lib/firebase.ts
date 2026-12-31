import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  browserPopupRedirectResolver,
  signOut as fbSignOut,
  setPersistence,
  browserLocalPersistence,
  browserSessionPersistence,
  inMemoryPersistence,
  User,
} from 'firebase/auth';
import { getFirestore, doc, getDocFromServer } from 'firebase/firestore';
import { getStorage, type FirebaseStorage } from 'firebase/storage';
import defaultFirebaseConfig from '../../firebase-applet-config.json';

type PublicFirebaseConfig = {
  apiKey: string;
  authDomain: string;
  projectId: string;
  firestoreDatabaseId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
  measurementId?: string;
  oAuthClientId?: string;
};

function resolveFirebaseConfig(): PublicFirebaseConfig {
  const runtimeFb =
    typeof window !== 'undefined'
      ? (window as unknown as { __EDUNOVA_RUNTIME_CONFIG__?: { firebase?: Partial<PublicFirebaseConfig> } })
          .__EDUNOVA_RUNTIME_CONFIG__?.firebase
      : undefined;
  const viteEnv = ((import.meta as unknown as { env?: Record<string, string | undefined> }).env || {}) as Record<
    string,
    string | undefined
  >;
  const pick = (runtimeVal: string | undefined, viteKey: string, fallbackVal: string | undefined) => {
    const a = typeof runtimeVal === 'string' ? runtimeVal.trim() : '';
    if (a) return a;
    const b = typeof viteEnv[viteKey] === 'string' ? viteEnv[viteKey]!.trim() : '';
    if (b) return b;
    return typeof fallbackVal === 'string' ? fallbackVal.trim() : '';
  };

  return {
    projectId: pick(runtimeFb?.projectId, 'VITE_FIREBASE_PROJECT_ID', defaultFirebaseConfig.projectId),
    appId: pick(runtimeFb?.appId, 'VITE_FIREBASE_APP_ID', defaultFirebaseConfig.appId),
    apiKey: pick(runtimeFb?.apiKey, 'VITE_FIREBASE_API_KEY', defaultFirebaseConfig.apiKey),
    authDomain: pick(runtimeFb?.authDomain, 'VITE_FIREBASE_AUTH_DOMAIN', defaultFirebaseConfig.authDomain),
    firestoreDatabaseId: pick(
      runtimeFb?.firestoreDatabaseId,
      'VITE_FIREBASE_FIRESTORE_DATABASE_ID',
      defaultFirebaseConfig.firestoreDatabaseId
    ),
    storageBucket: pick(runtimeFb?.storageBucket, 'VITE_FIREBASE_STORAGE_BUCKET', defaultFirebaseConfig.storageBucket),
    messagingSenderId: pick(
      runtimeFb?.messagingSenderId,
      'VITE_FIREBASE_MESSAGING_SENDER_ID',
      defaultFirebaseConfig.messagingSenderId
    ),
    measurementId: pick(runtimeFb?.measurementId, 'VITE_FIREBASE_MEASUREMENT_ID', defaultFirebaseConfig.measurementId),
    oAuthClientId: pick(runtimeFb?.oAuthClientId, 'VITE_FIREBASE_OAUTH_CLIENT_ID', defaultFirebaseConfig.oAuthClientId),
  };
}

const firebaseConfig = resolveFirebaseConfig();

// Initialize Firebase App
const app = !getApps().length ? initializeApp(firebaseConfig) : getApp();

// CRITICAL: Initialize Firestore with the exact database ID from config
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const storage: FirebaseStorage | null = firebaseConfig.storageBucket
  ? getStorage(app)
  : null;
export const auth = getAuth(app);
auth.languageCode = 'en';

export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

let persistencePromise: Promise<void> | null = null;

/**
 * Ensures Firebase Auth persistence is configured with safe fallbacks for
 * private browsing, restricted WebViews, and cross-origin iframes.
 */
export function ensureAuthPersistence(): Promise<void> {
  if (persistencePromise) return persistencePromise;

  persistencePromise = (async () => {
    try {
      await setPersistence(auth, browserLocalPersistence);
      return;
    } catch {
      // fallback silently for restricted iframes/WebViews
    }
    try {
      await setPersistence(auth, browserSessionPersistence);
      return;
    } catch {
      // fallback silently to memory persistence
    }
    try {
      await setPersistence(auth, inMemoryPersistence);
    } catch {
      // ignore
    }
  })();

  return persistencePromise;
}

// Kick off persistence setup early without crashing module evaluation
ensureAuthPersistence();

export function isInIframe(): boolean {
  try {
    return typeof window !== 'undefined' && window.self !== window.top;
  } catch {
    return true;
  }
}

/**
 * Detects Android WebView / Web2APK wrapper environments where Google OAuth popups
 * or redirects can stall on a blank white screen.
 */
export function isEmbeddedWebView(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const isAndroidWV = /; wv\)/i.test(ua) || (/Android/i.test(ua) && /Version\/\d+\.\d+.*Chrome/i.test(ua));
  const isWrapper = /\b(Web2APK|WebIntoApp|Median|GoNative|AppGeyser|Sketchware)\b/i.test(ua);
  return isAndroidWV || isWrapper;
}

const GOOGLE_REDIRECT_PENDING_KEY = 'edunova_google_redirect_pending_ts';

export function markGoogleRedirectPending(): void {
  try {
    localStorage.setItem(GOOGLE_REDIRECT_PENDING_KEY, String(Date.now()));
  } catch {
    // ignore storage errors
  }
}

export function consumeGoogleRedirectPending(): boolean {
  try {
    const raw = localStorage.getItem(GOOGLE_REDIRECT_PENDING_KEY);
    if (!raw) return false;
    localStorage.removeItem(GOOGLE_REDIRECT_PENDING_KEY);
    const ts = Number(raw);
    return Number.isFinite(ts) && Date.now() - ts < 2 * 60 * 1000;
  } catch {
    return false;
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

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null): never {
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

// Optional on-demand server connectivity check (does NOT probe on boot or log offline warnings)
export async function testConnection(): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return false;
  }
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch {
    return false;
  }
}

export function formatGoogleAuthError(err: any): {
  code: string;
  message: string;
  canRetryRedirect: boolean;
} {
  const code = String(err?.code || '');
  const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';

  switch (code) {
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return {
        code,
        canRetryRedirect: !isInIframe(),
        message: isInIframe()
          ? 'The Google Sign-In popup closed before completing. Allow popups or tap "Open in Browser" below to sign in smoothly.'
          : 'The Google Sign-In popup closed before completing. Retry below or use Redirect Sign-In.',
      };
    case 'auth/popup-blocked':
      return {
        code,
        canRetryRedirect: !isInIframe(),
        message: isInIframe()
          ? 'Your browser blocked the Google Sign-In popup. Allow popups for this site or open EduNova in a full browser tab.'
          : 'Your browser blocked the Google Sign-In popup. Allow popups or try Redirect Sign-In below.',
      };
    case 'auth/unauthorized-domain':
      return {
        code,
        canRetryRedirect: false,
        message: `Domain "${host}" is not authorized in Firebase Authentication. Add "${host}" (without https://) under Firebase Console → Authentication → Settings → Authorized domains, then retry.`,
      };
    case 'auth/operation-not-allowed':
      return {
        code,
        canRetryRedirect: false,
        message:
          'Google Sign-In is disabled in Firebase Console. Enable it under Authentication → Sign-in method → Google.',
      };
    case 'auth/operation-not-supported-in-this-environment':
    case 'auth/web-storage-unsupported':
      return {
        code,
        canRetryRedirect: false,
        message:
          'This browser environment restricts popups or storage needed for Google Sign-In. Please open EduNova directly in Chrome or Safari.',
      };
    case 'auth/network-request-failed':
      return {
        code,
        canRetryRedirect: false,
        message: 'Network error while connecting to Google Sign-In. Check your internet connection and try again.',
      };
    case 'auth/user-disabled':
      return {
        code,
        canRetryRedirect: false,
        message: 'This Google account has been disabled in Firebase Authentication.',
      };
    case 'auth/account-exists-with-different-credential':
      return {
        code,
        canRetryRedirect: false,
        message: 'An account already exists with this email using a different sign-in method.',
      };
    default:
      return {
        code: code || 'auth/google-unknown',
        canRetryRedirect: false,
        message: err?.message || 'Google Sign-In failed. Please try again.',
      };
  }
}

export async function loginWithGoogle(): Promise<User> {
  // Fast timeout guard prevents frozen blank popup screens in Android WebView / Web2APK wrappers
  const timeoutMs = isEmbeddedWebView() ? 18000 : 45000;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const popupPromise = signInWithPopup(auth, googleProvider, browserPopupRedirectResolver);
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const err: any = new Error(
        isEmbeddedWebView()
          ? 'Google Sign-In did not finish inside this app window. Tap "Try Redirect Sign-In" below or open EduNova in Chrome.'
          : 'Google Sign-In timed out. Please try again.'
      );
      err.code = isEmbeddedWebView() ? 'auth/popup-blocked' : 'auth/network-request-failed';
      reject(err);
    }, timeoutMs);
  });
  try {
    const result = await Promise.race([popupPromise, timeoutPromise]);
    return result.user;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function loginWithGoogleRedirect(): Promise<void> {
  await ensureAuthPersistence();
  markGoogleRedirectPending();
  await signInWithRedirect(auth, googleProvider, browserPopupRedirectResolver);
}

export async function checkGoogleRedirectResult(): Promise<User | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await ensureAuthPersistence();
    const timeoutPromise = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), 4500);
    });
    const result = await Promise.race([
      getRedirectResult(auth, browserPopupRedirectResolver),
      timeoutPromise,
    ]);
    if (result?.user) {
      consumeGoogleRedirectPending();
      return result.user;
    }
    return null;
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function logoutUser() {
  try {
    consumeGoogleRedirectPending();
    await fbSignOut(auth);
  } catch (error) {
    console.error('Error signing out:', error);
  }
}
