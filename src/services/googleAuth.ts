import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  Auth,
  browserLocalPersistence,
  browserPopupRedirectResolver,
  getAuth,
  GoogleAuthProvider,
  initializeAuth,
  onAuthStateChanged,
  setPersistence,
  signInWithPopup,
  User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

export const SCOPES = [
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/drive.metadata.readonly',
];

const TOKEN_STORAGE_KEY = 'google_oauth_token_cache_v1';
const USER_PROFILE_KEY = 'google_user_hint_v1';
const DEFAULT_TOKEN_TTL_SEC = 3600;
const EXPIRY_SAFETY_BUFFER_MS = 60 * 1000;

export interface StoredOAuthToken {
  accessToken: string;
  expiresAt: number;
  uid?: string;
  displayName?: string | null;
  email?: string | null;
}

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);

let auth: Auth;
try {
  auth = initializeAuth(app, {
    persistence: browserLocalPersistence,
    popupRedirectResolver: browserPopupRedirectResolver,
  });
} catch {
  auth = getAuth(app);
  setPersistence(auth, browserLocalPersistence).catch((err) => {
    console.error('Failed to enforce browserLocalPersistence:', err);
  });
}

let isSigningIn = false;
let cachedAccessToken: string | null = null;
let cachedExpiresAt = 0;
let silentRefreshInFlight: Promise<string | null> | null = null;

export function isIOSStandaloneMode(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  const ua = nav.userAgent || '';
  const isIOS =
    /iPad|iPhone|iPod/i.test(ua) ||
    (/Macintosh/i.test(ua) && (nav.maxTouchPoints || 0) > 1);
  if (!isIOS) return false;
  return Boolean(
    nav.standalone === true ||
      window.matchMedia?.('(display-mode: standalone)').matches
  );
}

function saveTokenToStorage(
  accessToken: string,
  expiresAt: number,
  user?: User | null
) {
  cachedAccessToken = accessToken;
  cachedExpiresAt = expiresAt;
  try {
    const payload: StoredOAuthToken = {
      accessToken,
      expiresAt,
      uid: user?.uid,
      displayName: user?.displayName ?? null,
      email: user?.email ?? null,
    };
    localStorage.setItem(TOKEN_STORAGE_KEY, JSON.stringify(payload));
    if (user?.email) {
      localStorage.setItem(
        USER_PROFILE_KEY,
        JSON.stringify({
          uid: user.uid,
          email: user.email,
          displayName: user.displayName ?? null,
        })
      );
    }
  } catch {
    // ignore storage quota errors
  }
}

export function loadTokenFromStorage(expectedUid?: string): StoredOAuthToken | null {
  try {
    const raw = localStorage.getItem(TOKEN_STORAGE_KEY);
    if (!raw) return null;
    const parsed: StoredOAuthToken = JSON.parse(raw);
    if (
      !parsed ||
      typeof parsed.accessToken !== 'string' ||
      typeof parsed.expiresAt !== 'number'
    ) {
      localStorage.removeItem(TOKEN_STORAGE_KEY);
      return null;
    }
    if (Date.now() >= parsed.expiresAt) {
      localStorage.removeItem(TOKEN_STORAGE_KEY);
      return null;
    }
    if (expectedUid && parsed.uid && parsed.uid !== expectedUid) {
      localStorage.removeItem(TOKEN_STORAGE_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function removeTokenFromStorage() {
  cachedAccessToken = null;
  cachedExpiresAt = 0;
  try {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    // ignore
  }
}

// Hydrate in-memory cache immediately on module load if a non-expired token exists
const initialStored = loadTokenFromStorage();
if (initialStored) {
  cachedAccessToken = initialStored.accessToken;
  cachedExpiresAt = initialStored.expiresAt;
}

function loadUserHintFromStorage(): {
  uid?: string;
  email: string | null;
  displayName: string | null;
} | null {
  try {
    const raw = localStorage.getItem(USER_PROFILE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.email === 'string') {
      return {
        uid: parsed.uid,
        email: parsed.email,
        displayName: parsed.displayName ?? null,
      };
    }
  } catch {
    // ignore
  }
  return null;
}

export const getStoredUserProfile = (): {
  displayName: string | null;
  email: string | null;
} | null => {
  const stored = loadTokenFromStorage();
  if (stored) {
    return {
      displayName: stored.displayName ?? null,
      email: stored.email ?? null,
    };
  }
  if (auth.currentUser) {
    return {
      displayName: auth.currentUser.displayName ?? null,
      email: auth.currentUser.email ?? null,
    };
  }
  const hint = loadUserHintFromStorage();
  if (hint) {
    return {
      displayName: hint.displayName,
      email: hint.email,
    };
  }
  return null;
};

export const subscribeTokenStorageSync = (
  onTokenChange: (token: string | null) => void
): (() => void) => {
  const handleStorage = (e: StorageEvent) => {
    if (e.key !== TOKEN_STORAGE_KEY) return;
    const stored = loadTokenFromStorage(auth.currentUser?.uid);
    if (stored) {
      cachedAccessToken = stored.accessToken;
      cachedExpiresAt = stored.expiresAt;
      onTokenChange(stored.accessToken);
    } else {
      cachedAccessToken = null;
      cachedExpiresAt = 0;
      onTokenChange(null);
    }
  };
  window.addEventListener('storage', handleStorage);
  return () => window.removeEventListener('storage', handleStorage);
};

/**
 * Checks whether a valid non-expired Google OAuth2 access token is available in
 * memory or shared browser storage without triggering background popups
 * (GIS token requests always invoke window.open and are blocked outside clicks).
 */
export const refreshAccessTokenSilently = async (
  _hintEmail?: string | null
): Promise<string | null> => {
  if (silentRefreshInFlight) {
    return silentRefreshInFlight;
  }

  silentRefreshInFlight = Promise.resolve().then(() => {
    if (cachedAccessToken && Date.now() < cachedExpiresAt) {
      return cachedAccessToken;
    }
    const stored = loadTokenFromStorage(auth.currentUser?.uid);
    if (stored) {
      cachedAccessToken = stored.accessToken;
      cachedExpiresAt = stored.expiresAt;
      return stored.accessToken;
    }
    return null;
  });

  try {
    return await silentRefreshInFlight;
  } finally {
    silentRefreshInFlight = null;
  }
};

export const getTokenRemainingMs = (): number => {
  if (cachedAccessToken && cachedExpiresAt > Date.now()) {
    return cachedExpiresAt - Date.now();
  }
  const stored = loadTokenFromStorage(auth.currentUser?.uid);
  if (stored && stored.expiresAt > Date.now()) {
    return stored.expiresAt - Date.now();
  }
  return 0;
};

export const getCurrentAuthUser = (): User | null => auth.currentUser;

export const ensureFreshAccessToken = async (): Promise<string | null> => {
  const existing = getAccessToken();
  if (existing && getTokenRemainingMs() > 60 * 1000) {
    return existing;
  }
  return refreshAccessTokenSilently();
};

export const initAuth = (
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: (user: User | null) => void
) => {
  let cancelled = false;

  const unsubscribe = onAuthStateChanged(auth, async (user: User | null) => {
    await auth.authStateReady();
    if (cancelled) return;

    const currentUser = user ?? auth.currentUser;

    if (currentUser) {
      if (currentUser.email) {
        try {
          localStorage.setItem(
            USER_PROFILE_KEY,
            JSON.stringify({
              uid: currentUser.uid,
              email: currentUser.email,
              displayName: currentUser.displayName ?? null,
            })
          );
        } catch {
          // ignore
        }
      }

      if (cachedAccessToken && Date.now() < cachedExpiresAt) {
        onAuthSuccess?.(currentUser, cachedAccessToken);
        return;
      }

      const stored = loadTokenFromStorage(currentUser.uid);
      if (stored) {
        cachedAccessToken = stored.accessToken;
        cachedExpiresAt = stored.expiresAt;
        onAuthSuccess?.(currentUser, stored.accessToken);
        return;
      }

      if (!isSigningIn) {
        removeTokenFromStorage();
        onAuthFailure?.(currentUser);
      }
    } else if (!isSigningIn) {
      removeTokenFromStorage();
      onAuthFailure?.(null);
    }
  });

  return () => {
    cancelled = true;
    unsubscribe();
  };
};

export const googleSignIn = async (): Promise<{
  user: User;
  accessToken: string;
}> => {
  let cleanups: Array<() => void> = [];
  try {
    isSigningIn = true;
    await setPersistence(auth, browserLocalPersistence);

    const activeProvider = new GoogleAuthProvider();
    SCOPES.forEach((scope) => activeProvider.addScope(scope));
    const hintEmail =
      auth.currentUser?.email ?? loadUserHintFromStorage()?.email;
    if (hintEmail) {
      activeProvider.setCustomParameters({
        login_hint: hintEmail,
      });
    } else {
      activeProvider.setCustomParameters({
        prompt: 'select_account',
      });
    }

    const iosStandalone = isIOSStandaloneMode();
    const result = await new Promise<Awaited<ReturnType<typeof signInWithPopup>>>(
      (resolve, reject) => {
        let settled = false;
        let sawBackground = false;
        let returnTimer: ReturnType<typeof setTimeout> | null = null;

        const maxTimer = setTimeout(
          () => {
            if (settled) return;
            settled = true;
            reject(
              new Error(
                iosStandalone
                  ? 'การเข้าสู่ระบบในโหมดแอปเต็มจอบน iPhone ไม่ตอบสนอง กรุณากดปุ่มแชร์ → "เปิดใน Safari" แล้วเพิ่มลงหน้าจอโฮมใหม่อีกครั้ง'
                  : 'หมดเวลาการเข้าสู่ระบบ Google กรุณาลองใหม่อีกครั้ง'
              )
            );
          },
          iosStandalone ? 45000 : 120000
        );
        cleanups.push(() => clearTimeout(maxTimer));

        const handleVisibility = () => {
          if (settled) return;
          if (document.visibilityState === 'hidden') {
            sawBackground = true;
            if (returnTimer) {
              clearTimeout(returnTimer);
              returnTimer = null;
            }
          } else if (document.visibilityState === 'visible' && sawBackground && iosStandalone) {
            // In iOS standalone mode, returning from Safari sheet without resolving means opener communication failed
            if (returnTimer) clearTimeout(returnTimer);
            returnTimer = setTimeout(() => {
              if (settled) return;
              settled = true;
              reject(
                new Error(
                  'ระบบไม่สามารถรับผลการล็อกอินกลับเข้าโหมดเต็มจอบน iPhone ได้ กรุณากดปุ่มแชร์ → "เปิดใน Safari" แล้วเพิ่มลงหน้าจอโฮมใหม่อีกครั้ง'
                )
              );
            }, 2500);
          }
        };
        document.addEventListener('visibilitychange', handleVisibility);
        cleanups.push(() => {
          document.removeEventListener('visibilitychange', handleVisibility);
          if (returnTimer) clearTimeout(returnTimer);
        });

        signInWithPopup(auth, activeProvider)
          .then((res) => {
            if (settled) return;
            settled = true;
            resolve(res);
          })
          .catch((err) => {
            if (settled) return;
            settled = true;
            reject(err);
          });
      }
    );

    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error(
        'ไม่สามารถรับสิทธิ์เข้าถึง Google Sheets ได้ กรุณาลองใหม่อีกครั้ง'
      );
    }

    const tokenRespExpiresIn = Number(
      (result as any)?._tokenResponse?.oauthExpireIn ||
        (result as any)?._tokenResponse?.expiresIn
    );
    const ttlSeconds =
      Number.isFinite(tokenRespExpiresIn) && tokenRespExpiresIn > 120
        ? tokenRespExpiresIn
        : DEFAULT_TOKEN_TTL_SEC;

    const expiresAt =
      Date.now() + ttlSeconds * 1000 - EXPIRY_SAFETY_BUFFER_MS;

    saveTokenToStorage(credential.accessToken, expiresAt, result.user);
    return { user: result.user, accessToken: credential.accessToken };
  } catch (err: unknown) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code || '')
        : '';
    if (code === 'auth/popup-closed-by-user') {
      throw new Error('ยกเลิกการเข้าสู่ระบบ Google (ปิดหน้าต่างก่อนเสร็จสิ้น)');
    }
    if (code === 'auth/popup-blocked') {
      throw new Error(
        'เบราว์เซอร์บล็อกหน้าต่างเข้าสู่ระบบ Google กรุณาอนุญาตป๊อปอัปหรือเปิดใน Safari แล้วลองใหม่'
      );
    }
    throw err;
  } finally {
    cleanups.forEach((fn) => fn());
    isSigningIn = false;
  }
};

export const getAccessToken = (): string | null => {
  if (cachedAccessToken && Date.now() < cachedExpiresAt) {
    return cachedAccessToken;
  }
  const stored = loadTokenFromStorage(auth.currentUser?.uid);
  if (stored) {
    cachedAccessToken = stored.accessToken;
    cachedExpiresAt = stored.expiresAt;
    return stored.accessToken;
  }
  removeTokenFromStorage();
  return null;
};

export const clearCachedToken = () => {
  removeTokenFromStorage();
};

export const logout = async (): Promise<void> => {
  await auth.signOut();
  removeTokenFromStorage();
  try {
    localStorage.removeItem(USER_PROFILE_KEY);
  } catch {
    // ignore
  }
};
