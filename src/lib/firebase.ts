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
import firebaseConfig from '../../firebase-applet-config.json';

// Initialize Firebase App
const app = !getApps().length ? initializeApp(firebaseConfig) : getApp();

// CRITICAL: Initialize Firestore with the exact database ID from config
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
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
    } catch (localErr) {
      console.warn('Local auth persistence unavailable, falling back to session:', localErr);
    }
    try {
      await setPersistence(auth, browserSessionPersistence);
      return;
    } catch (sessionErr) {
      console.warn('Session auth persistence unavailable, falling back to memory:', sessionErr);
    }
    try {
      await setPersistence(auth, inMemoryPersistence);
    } catch (memErr) {
      console.warn('In-memory auth persistence fallback notice:', memErr);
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

// Test connection on boot per Firebase skill guidelines
export async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.warn('Firestore is running in offline/cached mode.');
    }
  }
}
testConnection();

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
        canRetryRedirect: false,
        message: 'Google Sign-In was cancelled. Click "Continue with Google" whenever you are ready.',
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
  await ensureAuthPersistence();
  const result = await signInWithPopup(auth, googleProvider, browserPopupRedirectResolver);
  return result.user;
}

export async function loginWithGoogleRedirect(): Promise<void> {
  await ensureAuthPersistence();
  await signInWithRedirect(auth, googleProvider, browserPopupRedirectResolver);
}

export async function checkGoogleRedirectResult(): Promise<User | null> {
  try {
    await ensureAuthPersistence();
    const result = await getRedirectResult(auth, browserPopupRedirectResolver);
    return result?.user || null;
  } catch (err) {
    console.warn('Redirect sign-in result check notice:', err);
    return null;
  }
}

export async function logoutUser() {
  try {
    await fbSignOut(auth);
  } catch (error) {
    console.error('Error signing out:', error);
  }
}
