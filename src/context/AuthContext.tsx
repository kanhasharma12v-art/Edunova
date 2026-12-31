import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { User, onAuthStateChanged, updateProfile } from 'firebase/auth';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import {
  auth,
  db,
  ensureAuthPersistence,
  isInIframe,
  isEmbeddedWebView,
  consumeGoogleRedirectPending,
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
  isAndroidWebView: boolean;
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
  continueWithCode: (
    code: string
  ) => Promise<{ success: boolean; role?: UserRole; error?: string; remainingAttempts?: number }>;
  loginWithRoleCode: (
    role: 'teacher' | 'admin',
    code: string
  ) => Promise<{ success: boolean; error?: string; remainingAttempts?: number; needsSetup?: boolean }>;
  setupAdminPassword: (
    password: string,
    confirmPassword: string
  ) => Promise<{ success: boolean; error?: string; message?: string }>;
  enterAdminAsOwner: () => Promise<{ success: boolean; error?: string }>;
  updateUserProfile: (updates: {
    displayName?: string;
    grade?: string;
    stream?: string;
    photoURL?: string;
    bio?: string;
  }) => Promise<{ success: boolean; error?: string }>;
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
const STUDENT_NAME_BACKUP_PREFIX = 'edunova_student_name_backup_';

function isRealStudentDisplayName(name?: string | null): boolean {
  if (typeof name !== 'string') return false;
  const trimmed = name.trim();
  if (!trimmed) return false;
  const lower = trimmed.toLowerCase();
  return lower !== 'student' && lower !== 'edunova scholar' && lower !== 'guest' && lower !== 'unknown';
}

function rememberStudentName(uid: string | undefined | null, name: string | undefined | null): void {
  if (!uid || !isRealStudentDisplayName(name)) return;
  safeStorageSet(`${STUDENT_NAME_BACKUP_PREFIX}${uid}`, name!.trim().slice(0, 80));
}

function getRememberedStudentName(uid: string | undefined | null): string {
  if (!uid) return '';
  const saved = safeStorageGet(`${STUDENT_NAME_BACKUP_PREFIX}${uid}`);
  return saved && isRealStudentDisplayName(saved) ? saved.trim() : '';
}

function pickBestStudentName(uid: string | undefined | null, ...candidates: Array<string | undefined | null>): string {
  for (const cand of candidates) {
    if (isRealStudentDisplayName(cand)) return cand!.trim();
  }
  const backup = getRememberedStudentName(uid);
  if (backup) return backup;
  for (const cand of candidates) {
    if (typeof cand === 'string' && cand.trim()) return cand.trim();
  }
  return '';
}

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
  const isAndroidWebView = isEmbeddedWebView();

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
      if (res.status === 401) {
        safeStorageRemove(SESSION_TOKEN_KEY);
        safeStorageRemove(SESSION_ROLE_KEY);
        safeSessionRemove(SESSION_CLASS_PICKED_KEY);
        setSessionToken(null);
        setTeacherAssignments([]);
        setActiveAssignment(null);
        setHasSelectedClass(false);
        setPermissionStatus('unassigned');
        if (!currentUser && !auth.currentUser) {
          setUserProfile(null);
          setRole(null);
        }
        return;
      }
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

    // Check if returning from a Google redirect sign-in flow and hydrate immediately (prevents white-screen hangs in APK/WebView)
    let persistenceSettled = false;
    const hadPendingRedirect = consumeGoogleRedirectPending();
    ensureAuthPersistence()
      .then(() => {
        if (!isInIframe()) {
          return checkGoogleRedirectResult();
        }
        return null;
      })
      .then((redirectUser) => {
        if (!isMounted) return;
        if (redirectUser && !googleLoginInProgressRef.current) {
          setCurrentUser(redirectUser);
          const cachedRaw = safeStorageGet(`edunova_cached_profile_${redirectUser.uid}`);
          let cachedProfile: UserProfile | null = null;
          if (cachedRaw) {
            try {
              cachedProfile = JSON.parse(cachedRaw) as UserProfile;
            } catch {
              cachedProfile = null;
            }
          }
          const bestName = pickBestStudentName(redirectUser.uid, cachedProfile?.displayName, redirectUser.displayName);
          const immediateProfile: UserProfile = cachedProfile
            ? { ...cachedProfile, displayName: bestName || cachedProfile.displayName }
            : {
                id: redirectUser.uid,
                email: redirectUser.email || '',
                displayName: bestName,
                ...(redirectUser.photoURL ? { photoURL: redirectUser.photoURL } : {}),
                role: 'student',
                createdAt: new Date().toISOString(),
                onboarded: false,
              };
          rememberStudentName(redirectUser.uid, immediateProfile.displayName);
          setUserProfile(immediateProfile);
          setRole('student');
          setNeedsOnboarding(!immediateProfile.onboarded);
          initialResolved = true;
          setLoading(false);
        } else if (hadPendingRedirect && !auth.currentUser) {
          setAuthError(
            'Google Sign-In could not return to this app window. Please retry or open EduNova in Chrome.'
          );
          setAuthErrorCode('auth/popup-blocked');
        }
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

        // Instant optimistic hydration so users NEVER stare at a loading screen
        const cachedRaw = safeStorageGet(`edunova_cached_profile_${firebaseUser.uid}`);
        let cachedProfile: UserProfile | null = null;
        if (cachedRaw) {
          try {
            cachedProfile = JSON.parse(cachedRaw) as UserProfile;
          } catch {
            cachedProfile = null;
          }
        }

        if (cachedProfile) {
          setUserProfile(cachedProfile);
          setRole('student');
          setNeedsOnboarding(!cachedProfile.onboarded);
          initialResolved = true;
          if (isMounted) setLoading(false);
        }

        // Sync authoritative profile from Firestore in the background (never blocks UI when cached!)
        const userRef = doc(db, 'users', firebaseUser.uid);
        withTimeout(getDoc(userRef), 3500, 'Firestore profile lookup')
          .then((snap) => {
            if (!isMounted || googleLoginInProgressRef.current) return;

            if (snap.exists()) {
              const data = snap.data() as UserProfile;
              const bestName = pickBestStudentName(
                firebaseUser.uid,
                data.displayName,
                cachedProfile?.displayName,
                firebaseUser.displayName
              );
              if (data.onboarded) {
                const merged: UserProfile = {
                  ...(cachedProfile || {}),
                  ...data,
                  displayName: bestName || data.displayName,
                  role: 'student',
                  onboarded: true,
                };
                rememberStudentName(firebaseUser.uid, merged.displayName);
                setUserProfile(merged);
                setRole('student');
                setNeedsOnboarding(false);
                safeStorageSet(`edunova_cached_profile_${firebaseUser.uid}`, JSON.stringify(merged));
              } else {
                const partial: UserProfile = {
                  id: firebaseUser.uid,
                  email: firebaseUser.email || '',
                  displayName: bestName,
                  photoURL: data.photoURL || cachedProfile?.photoURL || firebaseUser.photoURL || undefined,
                  role: 'student',
                  createdAt: data.createdAt || cachedProfile?.createdAt || new Date().toISOString(),
                  onboarded: false,
                };
                rememberStudentName(firebaseUser.uid, partial.displayName);
                setUserProfile(partial);
                setRole('student');
                setNeedsOnboarding(true);
              }
            } else if (!cachedProfile?.onboarded) {
              const initial: UserProfile = {
                id: firebaseUser.uid,
                email: firebaseUser.email || '',
                displayName: pickBestStudentName(firebaseUser.uid, cachedProfile?.displayName, firebaseUser.displayName),
                photoURL: firebaseUser.photoURL || undefined,
                role: 'student',
                createdAt: new Date().toISOString(),
                onboarded: false,
              };
              rememberStudentName(firebaseUser.uid, initial.displayName);
              setUserProfile(initial);
              setRole('student');
              setNeedsOnboarding(true);
            }
          })
          .catch((err: any) => {
            console.warn('Background Firestore profile sync notice:', err?.message || err);
            if (!isMounted || cachedProfile) return;
            const fallbackName = pickBestStudentName(firebaseUser.uid, firebaseUser.displayName) || 'EduNova Scholar';
            setUserProfile({
              id: firebaseUser.uid,
              email: firebaseUser.email || '',
              displayName: fallbackName,
              photoURL: firebaseUser.photoURL || undefined,
              role: 'student',
              createdAt: new Date().toISOString(),
              onboarded: false,
            });
            setRole('student');
            setNeedsOnboarding(true);
          })
          .finally(() => {
            initialResolved = true;
            if (isMounted) setLoading(false);
          });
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
            if (res.ok && okJson && data?.valid && (data.role === 'teacher' || data.role === 'admin' || data.role === 'student')) {
              if (isMounted && !roleLoginInProgressRef.current) {
                setCurrentUser(null);
                setSessionToken(storedToken);
                if (data.role === 'student') {
                  const uid = data.userProfile?.id || '';
                  let cached: Partial<UserProfile> | null = null;
                  if (uid) {
                    const raw = safeStorageGet(`edunova_cached_profile_${uid}`);
                    if (raw) {
                      try { cached = JSON.parse(raw) as UserProfile; } catch { cached = null; }
                    }
                  }
                  const bestName = pickBestStudentName(uid, data.userProfile?.displayName, cached?.displayName);
                  const merged: UserProfile = {
                    ...(cached || {}),
                    ...data.userProfile,
                    ...(bestName ? { displayName: bestName } : {}),
                    grade: data.userProfile?.grade || cached?.grade || undefined,
                    stream: data.userProfile?.stream || cached?.stream || undefined,
                    role: 'student',
                  };
                  const isOnboarded = Boolean(merged.grade && (data.userProfile?.onboarded || cached?.onboarded));
                  merged.onboarded = isOnboarded;
                  if (uid) {
                    rememberStudentName(uid, merged.displayName);
                    safeStorageSet(`edunova_cached_profile_${uid}`, JSON.stringify(merged));
                  }
                  setUserProfile(merged);
                  setRole('student');
                  setNeedsOnboarding(!isOnboarded);
                  setTeacherAssignments([]);
                  setActiveAssignment(null);
                  setPermissionStatus('active');
                } else {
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

      // Ensure any prior Firebase Auth session is cleanly settled before opening a new popup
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

      // Immediately enter the app with cached profile (or fresh Google profile) — ZERO Firestore blocking wait!
      const bestName = pickBestStudentName(user.uid, cachedProfile?.displayName, user.displayName);
      const immediateProfile: UserProfile = cachedProfile
        ? { ...cachedProfile, displayName: bestName || cachedProfile.displayName }
        : {
            id: user.uid,
            email: user.email || '',
            displayName: bestName,
            ...(user.photoURL ? { photoURL: user.photoURL } : {}),
            role: 'student',
            createdAt: new Date().toISOString(),
            onboarded: false,
          };
      rememberStudentName(user.uid, immediateProfile.displayName);
      const immediateNeedsOnboarding = !immediateProfile.onboarded;

      setUserProfile(immediateProfile);
      setRole('student');
      setNeedsOnboarding(immediateNeedsOnboarding);
      setLoading(false);

      // Background Firestore profile sync so returning users on a new device skip onboarding smoothly
      const userRef = doc(db, 'users', user.uid);
      withTimeout(getDoc(userRef), 3500, 'Firestore profile lookup')
        .then((snap) => {
          if (snap.exists() && (snap.data() as UserProfile).onboarded) {
            const existingProfile = snap.data() as UserProfile;
            const resolvedName = pickBestStudentName(user.uid, existingProfile.displayName, cachedProfile?.displayName, user.displayName);
            const mergedExisting: UserProfile = {
              ...existingProfile,
              displayName: resolvedName || existingProfile.displayName,
            };
            rememberStudentName(user.uid, mergedExisting.displayName);
            safeStorageSet(`edunova_cached_profile_${user.uid}`, JSON.stringify(mergedExisting));
            setUserProfile(mergedExisting);
            setRole('student');
            setNeedsOnboarding(false);
          }
        })
        .catch(() => {
          // Offline or slow network; immediateProfile remains active
        });

      return { success: true, needsOnboarding: immediateNeedsOnboarding };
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
    const activeToken = sessionToken || safeStorageGet(SESSION_TOKEN_KEY);
    const activeUid = currentUser?.uid || userProfile?.id || '';
    if (!currentUser && !(role === 'student' && activeToken && activeUid)) {
      return { success: false, error: 'No active signed-in account found. Please sign in.' };
    }

    try {
      const resolvedPhoto = data.photoURL || currentUser?.photoURL || userProfile?.photoURL || '';
      const studentProfile: UserProfile = {
        id: activeUid,
        email: currentUser?.email || userProfile?.email || '',
        displayName: data.displayName.trim() || currentUser?.displayName || userProfile?.displayName || 'Student',
        ...(resolvedPhoto ? { photoURL: resolvedPhoto } : {}),
        role: 'student',
        grade: data.grade,
        ...(data.stream ? { stream: data.stream } : {}),
        onboarded: true,
        createdAt: userProfile?.createdAt || new Date().toISOString(),
      };

      // Cache locally first so reloads never trap the student in onboarding or lose their name
      rememberStudentName(activeUid, studentProfile.displayName);
      safeStorageSet(`edunova_cached_profile_${activeUid}`, JSON.stringify(studentProfile));

      // Persist permanently to Firebase Auth + Firestore when signed in via Firebase Auth
      if (currentUser) {
        if (isRealStudentDisplayName(studentProfile.displayName)) {
          await updateProfile(currentUser, { displayName: studentProfile.displayName }).catch(() => {});
        }
        const userRef = doc(db, 'users', currentUser.uid);
        let savedToCloud = false;
        for (let attempt = 0; attempt < 2 && !savedToCloud; attempt++) {
          try {
            await withTimeout(setDoc(userRef, studentProfile, { merge: true }), 6000, 'Save student profile');
            savedToCloud = true;
          } catch (firestoreErr: any) {
            if (attempt === 1) {
              console.warn('Firestore onboarding save notice (cached locally):', firestoreErr?.message || firestoreErr);
            } else {
              await new Promise((r) => setTimeout(r, 400));
            }
          }
        }
      }

      // Persist to server session store whenever a valid handoff session token exists
      if (activeToken) {
        try {
          const res = await fetch('/api/auth/student-profile', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${activeToken}`,
            },
            body: JSON.stringify({
              displayName: studentProfile.displayName,
              grade: studentProfile.grade,
              stream: studentProfile.stream,
              photoURL: studentProfile.photoURL,
              onboarded: true,
            }),
          });
          const respData = await res.json().catch(() => ({}));
          if (!currentUser && (!res.ok || !respData?.success)) {
            return { success: false, error: respData?.error || 'Could not save your profile to the server. Please try again.' };
          }
        } catch (netErr: any) {
          if (!currentUser) {
            return { success: false, error: netErr?.message || 'Network error while saving profile.' };
          }
        }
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

  // Unified Fast Access Code Login ("Continue") — server strictly determines role (admin / teacher / student)
  const continueWithCode = async (
    code: string
  ): Promise<{ success: boolean; role?: UserRole; error?: string; remainingAttempts?: number }> => {
    const cleanCode = code.trim();
    if (!cleanCode) {
      return { success: false, error: 'Please enter your access code.' };
    }
    roleLoginInProgressRef.current = true;
    try {
      setAuthError(null);
      const res = await fetchWithRetry(
        '/api/auth/continue-code',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({ code: cleanCode }),
        },
        0,
        10000
      );

      const { okJson, data } = await safeReadJson(res);
      if (!okJson || !data) {
        const errMsg =
          res.status === 502 || res.status === 503 || res.status === 504
            ? 'Server is restarting. Please try again in a moment.'
            : 'Unable to verify code right now. Please try again.';
        setAuthError(errMsg);
        return { success: false, error: errMsg };
      }

      if (
        !res.ok ||
        !data.success ||
        !data.token ||
        !data.userProfile ||
        (data.role !== 'admin' && data.role !== 'teacher' && data.role !== 'student')
      ) {
        const errMsg = data.error || 'Invalid access code.';
        setAuthError(errMsg);
        return { success: false, error: errMsg, remainingAttempts: data.remainingAttempts };
      }

      if (currentUser) {
        void logoutUser().catch(() => {});
        setCurrentUser(null);
      }

      const verifiedRole: UserRole = data.role;
      safeStorageSet(SESSION_TOKEN_KEY, data.token);
      safeStorageSet(SESSION_ROLE_KEY, verifiedRole);
      if (verifiedRole === 'student' && data.userProfile?.id) {
        rememberStudentName(data.userProfile.id, data.userProfile.displayName);
        safeStorageSet(`edunova_cached_profile_${data.userProfile.id}`, JSON.stringify(data.userProfile));
      }
      setSessionToken(data.token);
      setUserProfile(data.userProfile);
      setRole(verifiedRole);
      setNeedsOnboarding(false);

      if (verifiedRole === 'teacher') {
        applyAssignmentSnapshot(data.assignments, data.activeAssignmentId, data.permissionStatus);
      } else {
        setTeacherAssignments([]);
        setActiveAssignment(null);
        setPermissionStatus('active');
      }

      // Background Firestore sync only when a Firebase Auth user is active and owns the profile doc
      if (auth.currentUser && auth.currentUser.uid === data.userProfile.id) {
        setDoc(doc(db, 'users', data.userProfile.id), data.userProfile, { merge: true }).catch(() => {});
      }

      return { success: true, role: verifiedRole };
    } catch (err: any) {
      const errMsg =
        err?.name === 'AbortError'
          ? 'Verification timed out. Please check your connection and try again.'
          : 'Unable to reach verification server. Please try again.';
      setAuthError(errMsg);
      return { success: false, error: errMsg };
    } finally {
      roleLoginInProgressRef.current = false;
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

      // Background Firestore sync only when a matching Firebase Auth user is active
      if (auth.currentUser && auth.currentUser.uid === data.userProfile.id) {
        setDoc(doc(db, 'users', data.userProfile.id), data.userProfile, { merge: true }).catch((e) => {
          console.warn('Notice syncing role document to Firestore:', e);
        });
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

  // Owner/Admin-only Admin Access Code setup or rotation (sends Admin session token + Firebase ID token if available)
  const setupAdminPassword = async (
    password: string,
    confirmPassword: string
  ): Promise<{ success: boolean; error?: string; message?: string }> => {
    try {
      setAuthError(null);
      const bearer = safeStorageGet(SESSION_TOKEN_KEY) || sessionToken || '';
      const fbUser = currentUser || auth.currentUser;
      let fbIdToken = '';
      if (fbUser) {
        try {
          fbIdToken = await fbUser.getIdToken();
        } catch {
          fbIdToken = '';
        }
      }
      const res = await fetchWithRetry(
        '/api/auth/admin-setup',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            ...(bearer || fbIdToken ? { Authorization: `Bearer ${bearer || fbIdToken}` } : {}),
            ...(fbIdToken ? { 'X-Firebase-Id-Token': fbIdToken } : {}),
          },
          body: JSON.stringify({ password: password.trim(), confirmPassword: confirmPassword.trim() }),
        },
        0,
        12000
      );

      const { okJson, data } = await safeReadJson(res);
      if (!okJson || !data) {
        const msg = 'Unable to reach admin configuration service. Please try again.';
        setAuthError(msg);
        return { success: false, error: msg };
      }

      if (!res.ok || !data.success) {
        const msg = data.error || 'Failed to save admin access code.';
        setAuthError(msg);
        return { success: false, error: msg };
      }

      if (data.token && role === 'admin') {
        safeStorageSet(SESSION_TOKEN_KEY, data.token);
        setSessionToken(data.token);
      }

      return { success: true, message: data.message };
    } catch (err: any) {
      const msg =
        err?.name === 'AbortError'
          ? 'Request timed out. Please try again.'
          : 'Unable to reach the server. Please try again.';
      setAuthError(msg);
      return { success: false, error: msg };
    }
  };

  // Verified Owner Google Account -> Admin Console direct sign-in
  const enterAdminAsOwner = async (): Promise<{ success: boolean; error?: string }> => {
    const fbUser = currentUser || auth.currentUser;
    if (!fbUser) {
      return { success: false, error: 'Please sign in with your owner Google account first.' };
    }
    roleLoginInProgressRef.current = true;
    try {
      const idToken = await fbUser.getIdToken();
      const res = await fetchWithRetry(
        '/api/auth/owner-admin-login',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
        },
        0,
        10000
      );
      const { okJson, data } = await safeReadJson(res);
      if (!res.ok || !okJson || !data?.success || !data?.token || !data?.userProfile) {
        return { success: false, error: data?.error || 'Access Denied.' };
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
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Unable to verify owner admin session.' };
    } finally {
      roleLoginInProgressRef.current = false;
    }
  };

  // Edit User Profile with Annual Limits:
  // - Name: max 2 changes per calendar year
  // - Class (grade/stream): max 2 changes per calendar year
  // - Photo: unlimited changes anytime
  const updateUserProfile = async (updates: {
    displayName?: string;
    grade?: string;
    stream?: string;
    photoURL?: string;
    bio?: string;
  }): Promise<{ success: boolean; error?: string }> => {
    if (!userProfile) {
      return { success: false, error: 'No active profile found.' };
    }

    const currentYear = new Date().getFullYear();
    const filterThisYear = (dates?: string[]) =>
      Array.isArray(dates)
        ? dates.filter((iso) => {
            const yr = new Date(iso).getFullYear();
            return Number.isFinite(yr) && yr === currentYear;
          })
        : [];

    const existingNameDates = filterThisYear(userProfile.nameChangeDates);
    const existingClassDates = filterThisYear(userProfile.classChangeDates);

    const nextName = updates.displayName !== undefined ? updates.displayName.trim() : userProfile.displayName;
    const nextGrade = updates.grade !== undefined ? updates.grade.trim() : userProfile.grade;
    const nextStream = updates.stream !== undefined ? updates.stream.trim() : userProfile.stream;

    const nameChanged = updates.displayName !== undefined && nextName !== (userProfile.displayName || '').trim();
    const classChanged =
      (updates.grade !== undefined && nextGrade !== (userProfile.grade || '').trim()) ||
      (updates.stream !== undefined && nextStream !== (userProfile.stream || '').trim());

    if (nameChanged && !nextName) {
      return { success: false, error: 'Name cannot be empty.' };
    }
    if (nameChanged && existingNameDates.length >= 2) {
      return {
        success: false,
        error: `You have already changed your name 2 times in ${currentYear}. You can change it again in ${currentYear + 1}.`,
      };
    }
    if (classChanged && existingClassDates.length >= 2) {
      return {
        success: false,
        error: `You have already changed your class 2 times in ${currentYear}. You can change it again in ${currentYear + 1}.`,
      };
    }

    const nowIso = new Date().toISOString();
    const updatedNameDates = nameChanged ? [...existingNameDates, nowIso] : existingNameDates;
    const updatedClassDates = classChanged ? [...existingClassDates, nowIso] : existingClassDates;

    const nextProfile: UserProfile = {
      ...userProfile,
      displayName: nextName,
      ...(nextGrade !== undefined ? { grade: nextGrade } : {}),
      ...(nextStream !== undefined ? { stream: nextStream } : {}),
      ...(updates.photoURL !== undefined ? { photoURL: updates.photoURL } : {}),
      ...(updates.bio !== undefined ? { bio: updates.bio.trim() } : {}),
      nameChangeDates: updatedNameDates,
      classChangeDates: updatedClassDates,
    };

    // Optimistic local save so UI reflects changes immediately and name is backed up permanently
    setUserProfile(nextProfile);
    if (currentUser?.uid || userProfile.id) {
      const targetUid = currentUser?.uid || userProfile.id;
      rememberStudentName(targetUid, nextProfile.displayName);
      safeStorageSet(`edunova_cached_profile_${targetUid}`, JSON.stringify(nextProfile));
    }

    const activeToken = sessionToken || safeStorageGet(SESSION_TOKEN_KEY);
    if (currentUser?.uid) {
      if (nameChanged && isRealStudentDisplayName(nextProfile.displayName)) {
        await updateProfile(currentUser, { displayName: nextProfile.displayName }).catch(() => {});
      }
      let cloudSaved = false;
      for (let attempt = 0; attempt < 2 && !cloudSaved; attempt++) {
        try {
          await setDoc(doc(db, 'users', currentUser.uid), nextProfile, { merge: true });
          cloudSaved = true;
        } catch (err: any) {
          if (attempt === 1) {
            console.warn('Profile Firestore sync notice:', err?.message || err);
          } else {
            await new Promise((r) => setTimeout(r, 400));
          }
        }
      }
    }

    if (role === 'student' && activeToken) {
      try {
        const res = await fetch('/api/auth/student-profile', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${activeToken}`,
          },
          body: JSON.stringify({
            displayName: nextProfile.displayName,
            grade: nextProfile.grade,
            stream: nextProfile.stream,
            photoURL: nextProfile.photoURL,
            bio: nextProfile.bio,
          }),
        });
        const respData = await res.json().catch(() => ({}));
        if (!currentUser?.uid && (!res.ok || !respData?.success)) {
          return { success: false, error: respData?.error || 'Could not save profile changes to the server.' };
        }
        if (respData?.userProfile) {
          setUserProfile(respData.userProfile);
          rememberStudentName(respData.userProfile.id, respData.userProfile.displayName);
          safeStorageSet(`edunova_cached_profile_${respData.userProfile.id}`, JSON.stringify(respData.userProfile));
        }
      } catch (err: any) {
        if (!currentUser?.uid) {
          return { success: false, error: err?.message || 'Network error while saving profile.' };
        }
      }
    }

    return { success: true };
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

      // Always sign out of Firebase Auth even if React state had drifted
      if (currentUser || auth.currentUser) {
        await logoutUser();
      }
      googleLoginInProgressRef.current = false;

      // Clear storage safely
      safeStorageRemove(SESSION_TOKEN_KEY);
      safeStorageRemove(SESSION_ROLE_KEY);
      safeStorageRemove('edunova_google_redirect_pending_ts');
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
        isAuthenticated: (!!currentUser && !!role) || (!!userProfile && !!role && !!sessionToken),
        needsOnboarding,
        authError,
        authErrorCode,
        canUseRedirectFallback,
        isAndroidWebView,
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
        continueWithCode,
        loginWithRoleCode,
        setupAdminPassword,
        enterAdminAsOwner,
        updateUserProfile,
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
