import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { User, onAuthStateChanged } from 'firebase/auth';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import {
  auth,
  db,
  ensureAuthPersistence,
  isInIframe,
  loginWithGoogle,
  loginWithGoogleRedirect,
  checkGoogleRedirectResult,
  formatGoogleAuthError,
  logoutUser,
} from '../lib/firebase';
import { UserProfile, UserRole, TeacherAssignment } from '../types';

export type TeacherPermissionStatus = 'active' | 'unassigned' | 'suspended' | 'revoked' | 'expired';

interface AuthContextType {
  currentUser: User | null;
  userProfile: UserProfile | null;
  loading: boolean;
  role: UserRole | null;
  isAuthenticated: boolean;
  needsOnboarding: boolean;
  authError: string | null;
  authErrorCode: string | null;
  canUseRedirectFallback: boolean;
  sessionToken: string | null;
  teacherAssignments: TeacherAssignment[];
  activeAssignment: TeacherAssignment | null;
  permissionStatus: TeacherPermissionStatus;
  hasSelectedClass: boolean;
  openClassPicker: () => void;
  clearAuthError: () => void;
  signInWithGoogle: () => Promise<{ success: boolean; needsOnboarding?: boolean; error?: string; code?: string }>;
  signInWithGoogleRedirect: () => Promise<{ success: boolean; error?: string; code?: string }>;
  completeStudentOnboarding: (data: {
    displayName: string;
    grade: string;
    stream?: 'PCM' | 'PCB' | 'PCMB';
    photoURL?: string;
  }) => Promise<{ success: boolean; error?: string }>;
  loginWithRoleCode: (
    role: 'teacher' | 'admin',
    code: string
  ) => Promise<{ success: boolean; error?: string; remainingAttempts?: number; needsSetup?: boolean }>;
  setupAdminPassword: (
    password: string,
    confirmPassword: string
  ) => Promise<{ success: boolean; error?: string }>;
  verifyAssignmentCode: (
    code: string,
    teacherName?: string
  ) => Promise<{ success: boolean; error?: string; message?: string; assignment?: TeacherAssignment; codeStatus?: string }>;
  selectAssignment: (assignmentId: string) => Promise<{ success: boolean; error?: string }>;
  refreshAssignments: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const SESSION_TOKEN_KEY = 'edunova_session_token';
const SESSION_ROLE_KEY = 'edunova_session_role';
const SESSION_CLASS_PICKED_KEY = 'edunova_teacher_class_picked';

function safeSessionGet(key: string): string | null {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSessionSet(key: string, value: string): void {
  try {
    sessionStorage.setItem(key, value);
  } catch {
    // ignore
  }
}

function safeSessionRemove(key: string): void {
  try {
    sessionStorage.removeItem(key);
  } catch {
    // ignore
  }
}

function safeStorageGet(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeStorageSet(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Restricted browser / WebView storage; continue with in-memory session
  }
}

function safeStorageRemove(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    // ignore storage access restrictions
  }
}

async function safeReadJson(res: Response): Promise<{ okJson: boolean; data: any; rawText: string }> {
  const rawText = await res.text().catch(() => '');
  if (!rawText) return { okJson: false, data: null, rawText: '' };
  try {
    return { okJson: true, data: JSON.parse(rawText), rawText };
  } catch {
    return { okJson: false, data: null, rawText };
  }
}

async function fetchWithRetry(
  url: string,
  options: RequestInit,
  retries = 1,
  timeoutMs = 12000
): Promise<Response> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        ...options,
        credentials: options.credentials ?? 'same-origin',
        signal: controller.signal,
      });
      clearTimeout(timer);
      if ((res.status === 502 || res.status === 503 || res.status === 504) && attempt < retries) {
        await new Promise((r) => setTimeout(r, 600));
        continue;
      }
      return res;
    } catch (err) {
      clearTimeout(timer);
      lastError = err;
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 600));
        continue;
      }
    }
  }
  throw lastError;
}

function withTimeout<T>(promise: Promise<T>, ms = 4500, label = 'operation'): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      reject(new Error(`${label} timed out after ${ms}ms`));
    }, ms);
    promise.then(
      (val) => {
        window.clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        window.clearTimeout(timer);
        reject(err);
      }
    );
  });
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [role, setRole] = useState<UserRole | null>(null);
  const [loading, setLoading] = useState(true);
  const [needsOnboarding, setNeedsOnboarding] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authErrorCode, setAuthErrorCode] = useState<string | null>(null);
  const [sessionToken, setSessionToken] = useState<string | null>(() => safeStorageGet(SESSION_TOKEN_KEY));
  const [teacherAssignments, setTeacherAssignments] = useState<TeacherAssignment[]>([]);
  const [activeAssignment, setActiveAssignment] = useState<TeacherAssignment | null>(null);
  const [permissionStatus, setPermissionStatus] = useState<TeacherPermissionStatus>('unassigned');
  const [hasSelectedClass, setHasSelectedClass] = useState<boolean>(() => safeSessionGet(SESSION_CLASS_PICKED_KEY) === '1');
  const roleLoginInProgressRef = useRef(false);
  const googleLoginInProgressRef = useRef(false);
  const canUseRedirectFallback = !isInIframe();

  const openClassPicker = () => {
    setHasSelectedClass(false);
    safeSessionRemove(SESSION_CLASS_PICKED_KEY);
  };

  const clearAuthError = () => {
    setAuthError(null);
    setAuthErrorCode(null);
  };

  const applyAssignmentSnapshot = (
    assignmentsList: TeacherAssignment[] | undefined,
    preferredId: string | null | undefined,
    status: TeacherPermissionStatus | undefined,
    forcePickerIfMultiple = false
  ) => {
    const safeList = Array.isArray(assignmentsList) ? assignmentsList : [];
    setTeacherAssignments(safeList);
    if (status) {
      setPermissionStatus(status);
    } else {
      setPermissionStatus(safeList.length > 0 ? 'active' : 'unassigned');
    }
    if (safeList.length === 0) {
      setActiveAssignment(null);
      setHasSelectedClass(false);
      safeSessionRemove(SESSION_CLASS_PICKED_KEY);
      return;
    }
    const found = preferredId ? safeList.find((a) => a.id === preferredId) : undefined;
    setActiveAssignment(found || safeList[0]);

    if (safeList.length === 1) {
      setHasSelectedClass(true);
      safeSessionSet(SESSION_CLASS_PICKED_KEY, '1');
    } else if (forcePickerIfMultiple) {
      setHasSelectedClass(false);
      safeSessionRemove(SESSION_CLASS_PICKED_KEY);
    }
  };

  const refreshAssignments = async () => {
    const token = safeStorageGet(SESSION_TOKEN_KEY) || sessionToken;
    if (!token) return;
    try {
      const res = await fetchWithRetry(
        '/api/teacher/me/assignments',
        {
          method: 'GET',
          headers: {
            Accept: 'application/json',
            Authorization: `Bearer ${token}`,
          },
        },
        0,
        8000
      );
      const { okJson, data } = await safeReadJson(res);
      if (res.ok && okJson && data && data.role === 'teacher') {
        const nextList: TeacherAssignment[] = Array.isArray(data.assignments) ? data.assignments : [];
        const nextStatus: TeacherPermissionStatus = data.permissionStatus || (nextList.length > 0 ? 'active' : 'unassigned');
        applyAssignmentSnapshot(nextList, data.activeAssignmentId, nextStatus);
        setUserProfile((prev) =>
          prev
            ? {
                ...prev,
                subjects: Array.from(new Set(nextList.map((a) => a.subjectName))),
                assignedSubjects: Array.from(new Set(nextList.map((a) => a.subjectName))),
                activeAssignmentId: data.activeAssignmentId || nextList[0]?.id || null,
                assignmentPermissionStatus: nextStatus,
              }
            : prev
        );
      }
    } catch {
      // Keep current state on transient network glitch; next poll retries
    }
  };

  // Initialize and restore authenticated sessions
  useEffect(() => {
    let isMounted = true;
    let initialResolved = false;

    // Safety timeout so the loading screen can never stay stuck indefinitely
    const safetyTimer = window.setTimeout(() => {
      if (isMounted && !initialResolved) {
        console.warn('Auth initialization timed out; showing entry screen.');
        initialResolved = true;
        setLoading(false);
      }
    }, 6500);

    // Check if returning from a Google redirect sign-in flow
    let persistenceSettled = false;
    ensureAuthPersistence()
      .then(() => {
        if (!isInIframe()) {
          return checkGoogleRedirectResult();
        }
        return null;
      })
      .finally(() => {
        persistenceSettled = true;
      });

    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      if (!initialResolved) {
        setLoading(true);
      }

      if (!firebaseUser && !persistenceSettled) {
        // Wait briefly for persisted IndexedDB/localStorage auth session to hydrate after refresh
        await ensureAuthPersistence();
        if (auth.currentUser) {
          firebaseUser = auth.currentUser;
        }
      }

      if (firebaseUser) {
        if (!isMounted) return;
        // Avoid racing while Google login is actively resolving profile/onboarding
        if (googleLoginInProgressRef.current) {
          initialResolved = true;
          return;
        }
        setCurrentUser(firebaseUser);

        // First check local cache for instantaneous restoration without flicker
        const cachedRaw = safeStorageGet(`edunova_cached_profile_${firebaseUser.uid}`);
        let cachedProfile: UserProfile | null = null;
        if (cachedRaw) {
          try {
            cachedProfile = JSON.parse(cachedRaw) as UserProfile;
            setUserProfile(cachedProfile);
            setRole('student');
            setNeedsOnboarding(!cachedProfile.onboarded);
          } catch {
            cachedProfile = null;
          }
        }

        try {
          const userRef = doc(db, 'users', firebaseUser.uid);
          const snap = await withTimeout(getDoc(userRef), 4500, 'Firestore profile lookup');

          if (!isMounted || googleLoginInProgressRef.current) return;

          if (snap.exists()) {
            const data = snap.data() as UserProfile;
            if (data.onboarded) {
              setUserProfile(data);
              setRole('student');
              setNeedsOnboarding(false);
              safeStorageSet(`edunova_cached_profile_${firebaseUser.uid}`, JSON.stringify(data));
            } else {
              // Exists in Firestore but incomplete onboarding
              const partial: UserProfile = {
                id: firebaseUser.uid,
                email: firebaseUser.email || '',
                displayName: data.displayName || firebaseUser.displayName || '',
                photoURL: data.photoURL || firebaseUser.photoURL || undefined,
                role: 'student',
                createdAt: data.createdAt || new Date().toISOString(),
                onboarded: false,
              };
              setUserProfile(partial);
              setRole('student');
              setNeedsOnboarding(true);
            }
          } else if (cachedProfile?.onboarded) {
            setUserProfile(cachedProfile);
            setRole('student');
            setNeedsOnboarding(false);
          } else {
            // New student user - profile does not exist yet in Firestore
            const initial: UserProfile = {
              id: firebaseUser.uid,
              email: firebaseUser.email || '',
              displayName: firebaseUser.displayName || '',
              photoURL: firebaseUser.photoURL || undefined,
              role: 'student',
              createdAt: new Date().toISOString(),
              onboarded: false,
            };
            setUserProfile(initial);
            setRole('student');
            setNeedsOnboarding(true);
          }
        } catch (err: any) {
          console.warn('Failed to load student profile from Firestore, using fallback:', err);
          if (!cachedProfile) {
            setUserProfile({
              id: firebaseUser.uid,
              email: firebaseUser.email || '',
              displayName: firebaseUser.displayName || 'EduNova Scholar',
              photoURL: firebaseUser.photoURL || undefined,
              role: 'student',
              createdAt: new Date().toISOString(),
              onboarded: false,
            });
            setRole('student');
            setNeedsOnboarding(true);
          }
        }

        initialResolved = true;
        if (isMounted) setLoading(false);
      } else {
        // Avoid racing with an active teacher/admin login transition
        if (roleLoginInProgressRef.current) {
          initialResolved = true;
          if (isMounted) setLoading(false);
          return;
        }

        // No Firebase Google user active. Check for verified server-side Teacher/Admin session
        const storedToken = safeStorageGet(SESSION_TOKEN_KEY);

        if (storedToken) {
          try {
            const res = await fetchWithRetry(
              '/api/auth/verify-session',
              {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  Accept: 'application/json',
                  Authorization: `Bearer ${storedToken}`,
                },
                body: JSON.stringify({ token: storedToken }),
              },
              1,
              10000
            );

            const { okJson, data } = await safeReadJson(res);
            if (res.ok && okJson && data?.valid && (data.role === 'teacher' || data.role === 'admin')) {
              if (isMounted && !roleLoginInProgressRef.current) {
                setCurrentUser(null);
                setSessionToken(storedToken);
                setUserProfile(data.userProfile);
                setRole(data.role);
                setNeedsOnboarding(false);
                if (data.role === 'teacher') {
                  applyAssignmentSnapshot(data.assignments, data.activeAssignmentId, data.permissionStatus);
                } else {
                  setTeacherAssignments([]);
                  setActiveAssignment(null);
                  setPermissionStatus('active');
                }
              }
            } else if (res.status === 401 || res.status === 403 || (okJson && data?.valid === false)) {
              // Explicitly expired or invalid on server
              safeStorageRemove(SESSION_TOKEN_KEY);
              safeStorageRemove(SESSION_ROLE_KEY);
              if (isMounted && !roleLoginInProgressRef.current) {
                setCurrentUser(null);
                setSessionToken(null);
                setUserProfile(null);
                setRole(null);
                setNeedsOnboarding(false);
                setTeacherAssignments([]);
                setActiveAssignment(null);
                setPermissionStatus('unassigned');
              }
            }
            // On transient 5xx / non-JSON proxy response, preserve token so refresh recovers
          } catch (err) {
            console.warn('Error verifying server session (will retry on next load):', err);
          }
        } else {
          if (isMounted && !roleLoginInProgressRef.current) {
            setCurrentUser(null);
            setSessionToken(null);
            setUserProfile(null);
            setRole(null);
            setNeedsOnboarding(false);
            setTeacherAssignments([]);
            setActiveAssignment(null);
            setPermissionStatus('unassigned');
          }
        }

        initialResolved = true;
        if (isMounted) setLoading(false);
      }
    });

    return () => {
      isMounted = false;
      window.clearTimeout(safetyTimer);
      unsubscribe();
    };
  }, []);

  // Real-time permission sync for logged-in teachers (immediate revoke / suspend / reassign)
  useEffect(() => {
    if (role !== 'teacher') return;
    const interval = setInterval(() => {
      refreshAssignments();
    }, 5000);
    const onFocus = () => {
      refreshAssignments();
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, [role, sessionToken]);

  // Student Google Sign-In (Popup with optional Redirect fallback on top-level windows)
  const signInWithGoogle = async (): Promise<{
    success: boolean;
    needsOnboarding?: boolean;
    error?: string;
    code?: string;
  }> => {
    if (googleLoginInProgressRef.current) {
      return { success: false, error: 'Google Sign-In is already in progress.' };
    }
    googleLoginInProgressRef.current = true;
    try {
      setAuthError(null);
      setAuthErrorCode(null);

      const user = await loginWithGoogle();

      safeStorageRemove(SESSION_TOKEN_KEY);
      safeStorageRemove(SESSION_ROLE_KEY);
      setSessionToken(null);
      setCurrentUser(user);

      const cachedRaw = safeStorageGet(`edunova_cached_profile_${user.uid}`);
      let cachedProfile: UserProfile | null = null;
      if (cachedRaw) {
        try {
          cachedProfile = JSON.parse(cachedRaw) as UserProfile;
        } catch {
          cachedProfile = null;
        }
      }

      try {
        const userRef = doc(db, 'users', user.uid);
        const snap = await withTimeout(getDoc(userRef), 4500, 'Firestore profile lookup');
        if (snap.exists() && (snap.data() as UserProfile).onboarded) {
          const existingProfile = snap.data() as UserProfile;
          safeStorageSet(`edunova_cached_profile_${user.uid}`, JSON.stringify(existingProfile));
          setUserProfile(existingProfile);
          setRole('student');
          setNeedsOnboarding(false);
          setLoading(false);
          return { success: true, needsOnboarding: false };
        }
      } catch (firestoreErr) {
        console.warn('Firestore profile lookup after Google sign-in fell back:', firestoreErr);
        if (cachedProfile?.onboarded) {
          setUserProfile(cachedProfile);
          setRole('student');
          setNeedsOnboarding(false);
          setLoading(false);
          return { success: true, needsOnboarding: false };
        }
      }

      const initialProfile: UserProfile = {
        id: user.uid,
        email: user.email || '',
        displayName: user.displayName || cachedProfile?.displayName || '',
        ...(user.photoURL || cachedProfile?.photoURL
          ? { photoURL: user.photoURL || cachedProfile?.photoURL }
          : {}),
        role: 'student',
        createdAt: cachedProfile?.createdAt || new Date().toISOString(),
        onboarded: false,
      };
      setUserProfile(initialProfile);
      setRole('student');
      setNeedsOnboarding(true);
      setLoading(false);
      return { success: true, needsOnboarding: true };
    } catch (err: any) {
      const formatted = formatGoogleAuthError(err);
      console.warn('Google Sign-In error:', formatted.code, err);
      setAuthError(formatted.message);
      setAuthErrorCode(formatted.code);
      return { success: false, error: formatted.message, code: formatted.code };
    } finally {
      googleLoginInProgressRef.current = false;
    }
  };

  const signInWithGoogleRedirect = async (): Promise<{ success: boolean; error?: string; code?: string }> => {
    if (!canUseRedirectFallback) {
      const msg = 'Redirect sign-in is only supported outside embedded preview frames. Please open EduNova directly in a browser tab.';
      setAuthError(msg);
      return { success: false, error: msg };
    }
    try {
      setAuthError(null);
      setAuthErrorCode(null);
      await loginWithGoogleRedirect();
      return { success: true };
    } catch (err: any) {
      const formatted = formatGoogleAuthError(err);
      setAuthError(formatted.message);
      setAuthErrorCode(formatted.code);
      return { success: false, error: formatted.message, code: formatted.code };
    }
  };

  // Complete Student Onboarding
  const completeStudentOnboarding = async (data: {
    displayName: string;
    grade: string;
    stream?: 'PCM' | 'PCB' | 'PCMB';
    photoURL?: string;
  }): Promise<{ success: boolean; error?: string }> => {
    if (!currentUser) {
      return { success: false, error: 'No active signed-in account found. Please sign in.' };
    }

    try {
      const resolvedPhoto = data.photoURL || currentUser.photoURL || '';
      const studentProfile: UserProfile = {
        id: currentUser.uid,
        email: currentUser.email || '',
        displayName: data.displayName.trim() || currentUser.displayName || 'Student',
        ...(resolvedPhoto ? { photoURL: resolvedPhoto } : {}),
        role: 'student',
        grade: data.grade,
        ...(data.stream ? { stream: data.stream } : {}),
        onboarded: true,
        createdAt: userProfile?.createdAt || new Date().toISOString(),
      };

      // Cache locally first so reloads never trap the student in onboarding
      safeStorageSet(`edunova_cached_profile_${currentUser.uid}`, JSON.stringify(studentProfile));

      // Persist to Firestore with timeout so network hiccups never freeze onboarding
      try {
        const userRef = doc(db, 'users', currentUser.uid);
        await withTimeout(setDoc(userRef, studentProfile, { merge: true }), 6000, 'Save student profile');
      } catch (firestoreErr: any) {
        console.warn('Firestore onboarding save notice (cached locally):', firestoreErr?.message || firestoreErr);
      }

      setUserProfile(studentProfile);
      setRole('student');
      setNeedsOnboarding(false);

      return { success: true };
    } catch (err: any) {
      console.error('Failed to save student onboarding profile:', err);
      const message = err?.message || 'Failed to save student profile. Please try again.';
      setAuthError(message);
      return { success: false, error: message };
    }
  };

  // Teacher / Admin Login via Secure Backend Role Verification
  const loginWithRoleCode = async (
    targetRole: 'teacher' | 'admin',
    code: string
  ): Promise<{ success: boolean; error?: string; remainingAttempts?: number; needsSetup?: boolean }> => {
    roleLoginInProgressRef.current = true;
    try {
      setAuthError(null);

      // Verify credentials with the server FIRST before clearing any active session
      const res = await fetchWithRetry(
        '/api/auth/verify-role-code',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({ role: targetRole, code: code.trim() }),
        },
        1,
        12000
      );

      const { okJson, data } = await safeReadJson(res);

      if (!okJson || !data) {
        let errMsg = 'Authentication server returned an unexpected response. Please try again.';
        if (res.status === 404 || res.status === 405 || res.status === 302) {
          errMsg =
            'Admin code login needs the published full-stack app URL (preview links do not run the passcode server). Please sign in with Google or open the published app URL.';
        } else if (res.status === 502 || res.status === 503 || res.status === 504) {
          errMsg = 'Authentication server is restarting. Please wait a moment and try again.';
        } else {
          errMsg =
            'Could not reach the passcode verification server on this link. Please use Google Sign-In or open the published app URL.';
        }
        console.error('Role code verification non-JSON response:', res.status);
        setAuthError(errMsg);
        return { success: false, error: errMsg };
      }

      if (!res.ok || !data.success || !data.token || !data.userProfile || !data.role) {
        const errorMsg = data.error || 'Access verification failed. Incomplete response from server.';
        setAuthError(errorMsg);
        return {
          success: false,
          error: errorMsg,
          remainingAttempts: data.remainingAttempts,
          needsSetup: Boolean(data.needsSetup),
        };
      }

      // Sign out any active Firebase student user only after role code succeeded
      if (currentUser) {
        try {
          await logoutUser();
        } catch {
          // ignore
        }
        setCurrentUser(null);
      }

      // Persist verified session token safely (won't throw if storage is restricted)
      safeStorageSet(SESSION_TOKEN_KEY, data.token);
      safeStorageSet(SESSION_ROLE_KEY, data.role);
      setSessionToken(data.token);

      setUserProfile(data.userProfile);
      setRole(data.role);
      setNeedsOnboarding(false);
      if (data.role === 'teacher') {
        applyAssignmentSnapshot(data.assignments, data.activeAssignmentId, data.permissionStatus);
      } else {
        setTeacherAssignments([]);
        setActiveAssignment(null);
        setPermissionStatus('active');
      }

      // Synchronize teacher/admin profile document to Firestore in the background
      setDoc(doc(db, 'users', data.userProfile.id), data.userProfile, { merge: true }).catch((e) => {
        console.warn('Notice syncing role document to Firestore:', e);
      });
      if (data.role === 'admin') {
        setDoc(doc(db, 'admins', data.userProfile.id), { role: 'admin', active: true }, { merge: true }).catch(() => {});
      }

      return { success: true };
    } catch (err: any) {
      const isTimeout = err?.name === 'AbortError';
      const errMsg = isTimeout
        ? 'Authentication request timed out. Please check your connection and try again.'
        : 'Unable to reach the authentication server. Please check your internet connection and try again.';
      console.error('Role code verification error:', err?.name || err?.message || err);
      setAuthError(errMsg);
      return { success: false, error: errMsg };
    } finally {
      roleLoginInProgressRef.current = false;
    }
  };

  // First-run one-time Admin password setup (only active when ADMIN_ACCESS_CODE is unset and no hash exists)
  const setupAdminPassword = async (
    password: string,
    confirmPassword: string
  ): Promise<{ success: boolean; error?: string }> => {
    roleLoginInProgressRef.current = true;
    try {
      setAuthError(null);
      const res = await fetchWithRetry(
        '/api/auth/admin-setup',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({ password: password.trim(), confirmPassword: confirmPassword.trim() }),
        },
        0,
        12000
      );

      const { okJson, data } = await safeReadJson(res);
      if (!okJson || !data) {
        const msg =
          res.status === 404 || res.status === 405
            ? 'Backend API (/api) is not running on this host.'
            : 'Unable to reach admin setup service. Please try again.';
        setAuthError(msg);
        return { success: false, error: msg };
      }

      if (!res.ok || !data.success || !data.token || !data.userProfile) {
        const msg = data.error || 'Failed to save admin password.';
        setAuthError(msg);
        return { success: false, error: msg };
      }

      if (currentUser) {
        try {
          await logoutUser();
        } catch {
          // ignore
        }
        setCurrentUser(null);
      }

      safeStorageSet(SESSION_TOKEN_KEY, data.token);
      safeStorageSet(SESSION_ROLE_KEY, 'admin');
      setSessionToken(data.token);
      setUserProfile(data.userProfile);
      setRole('admin');
      setNeedsOnboarding(false);
      setTeacherAssignments([]);
      setActiveAssignment(null);
      setPermissionStatus('active');

      setDoc(doc(db, 'users', data.userProfile.id), data.userProfile, { merge: true }).catch(() => {});
      setDoc(doc(db, 'admins', data.userProfile.id), { role: 'admin', active: true }, { merge: true }).catch(() => {});

      return { success: true };
    } catch (err: any) {
      const msg =
        err?.name === 'AbortError'
          ? 'Setup request timed out. Please try again.'
          : 'Unable to reach the authentication server. Please try again.';
      setAuthError(msg);
      return { success: false, error: msg };
    } finally {
      roleLoginInProgressRef.current = false;
    }
  };

  // Verify unique Admin-issued Teacher Assignment Code (backend scrypt verification)
  const verifyAssignmentCode = async (
    code: string,
    teacherName?: string
  ): Promise<{ success: boolean; error?: string; message?: string; assignment?: TeacherAssignment; codeStatus?: string }> => {
    roleLoginInProgressRef.current = true;
    try {
      setAuthError(null);
      const token = safeStorageGet(SESSION_TOKEN_KEY) || sessionToken;
      const res = await fetchWithRetry(
        '/api/teacher-assignments/verify-code',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({ code: code.trim(), teacherName: teacherName?.trim() || undefined }),
        },
        1,
        12000
      );

      const { okJson, data } = await safeReadJson(res);
      if (!okJson || !data) {
        const msg =
          res.status === 404 || res.status === 405 || res.status === 302
            ? 'Teacher code login needs the published full-stack app URL (preview links do not run the passcode server). Use Google Sign-In or open the published app URL.'
            : 'Could not reach the teacher verification server on this link. Please use Google Sign-In or try again on the published URL.';
        setAuthError(msg);
        return { success: false, error: msg };
      }

      if (!res.ok || !data.success || !data.token || !data.userProfile) {
        const msg = data.error || 'Unable to verify assignment code.';
        setAuthError(msg);
        return { success: false, error: msg, codeStatus: data.codeStatus };
      }

      if (currentUser) {
        try {
          await logoutUser();
        } catch {
          // ignore
        }
        setCurrentUser(null);
      }

      safeStorageSet(SESSION_TOKEN_KEY, data.token);
      safeStorageSet(SESSION_ROLE_KEY, 'teacher');
      setSessionToken(data.token);
      setUserProfile(data.userProfile);
      setRole('teacher');
      setNeedsOnboarding(false);
      // Fresh teacher login: if assigned to multiple classes, open the Class Picker landing page first
      applyAssignmentSnapshot(data.assignments, data.activeAssignment?.id, data.permissionStatus || 'active', true);

      return {
        success: true,
        assignment: data.activeAssignment,
        message: data.message,
      };
    } catch (err: any) {
      const msg =
        err?.name === 'AbortError'
          ? 'Verification request timed out. Please try again.'
          : 'Network connection failed. Please try again.';
      setAuthError(msg);
      return { success: false, error: msg };
    } finally {
      roleLoginInProgressRef.current = false;
    }
  };

  // Switch active subject assignment (only authorized assignments allowed by backend)
  const selectAssignment = async (assignmentId: string): Promise<{ success: boolean; error?: string }> => {
    const token = safeStorageGet(SESSION_TOKEN_KEY) || sessionToken;
    if (!token) return { success: false, error: 'Session expired. Please sign in again.' };
    try {
      const res = await fetch('/api/teacher/me/select-assignment', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ assignmentId }),
      });
      const { okJson, data } = await safeReadJson(res);
      if (!res.ok || !okJson || !data?.success) {
        await refreshAssignments();
        return { success: false, error: data?.error || 'Unable to switch assignment.' };
      }
      setActiveAssignment(data.activeAssignment);
      setHasSelectedClass(true);
      safeSessionSet(SESSION_CLASS_PICKED_KEY, '1');
      return { success: true };
    } catch {
      return { success: false, error: 'Network error while switching assignment.' };
    }
  };

  // Secure Sign Out
  const handleSignOut = async () => {
    try {
      setLoading(true);

      // Invalidate server session if token exists
      const token = safeStorageGet(SESSION_TOKEN_KEY);
      if (token) {
        try {
          await fetch('/api/auth/logout', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({ token }),
          });
        } catch {
          // ignore network failure on logout
        }
      }

      // Sign out of Firebase Auth
      if (currentUser) {
        await logoutUser();
      }

      // Clear storage safely
      safeStorageRemove(SESSION_TOKEN_KEY);
      safeStorageRemove(SESSION_ROLE_KEY);
      safeStorageRemove('studyflow_persona');
      safeStorageRemove('studyflow_auth_entered');
      safeSessionRemove(SESSION_CLASS_PICKED_KEY);

      // Reset state
      setCurrentUser(null);
      setSessionToken(null);
      setUserProfile(null);
      setRole(null);
      setNeedsOnboarding(false);
      setAuthError(null);
      setAuthErrorCode(null);
      setTeacherAssignments([]);
      setActiveAssignment(null);
      setPermissionStatus('unassigned');
      setHasSelectedClass(false);
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthContext.Provider
      value={{
        currentUser,
        userProfile,
        loading,
        role,
        isAuthenticated: (!!currentUser && !!role) || (!!userProfile && (role === 'teacher' || role === 'admin')),
        needsOnboarding,
        authError,
        authErrorCode,
        canUseRedirectFallback,
        sessionToken,
        teacherAssignments,
        activeAssignment,
        permissionStatus,
        hasSelectedClass,
        openClassPicker,
        clearAuthError,
        signInWithGoogle,
        signInWithGoogleRedirect,
        completeStudentOnboarding,
        loginWithRoleCode,
        setupAdminPassword,
        verifyAssignmentCode,
        selectAssignment,
        refreshAssignments,
        signOut: handleSignOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
