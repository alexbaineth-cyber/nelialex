import { initializeApp } from 'firebase/app';
import { getAnalytics, isSupported } from 'firebase/analytics';
import {
  browserLocalPersistence,
  browserSessionPersistence,
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  setPersistence,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  User,
} from 'firebase/auth';
import { doc, getDoc, getFirestore, setDoc } from 'firebase/firestore';
import { MediaItem, UserPreferences, WatchProgressEntry } from '../types/media';

const firebaseConfig = {
  apiKey: 'AIzaSyC3eR88QL3bvv03Z502bOzx0cOKbB0ieeE',
  authDomain: 'neliplay.firebaseapp.com',
  databaseURL: 'https://neliplay-default-rtdb.firebaseio.com',
  projectId: 'neliplay',
  storageBucket: 'neliplay.firebasestorage.app',
  messagingSenderId: '39702563643',
  appId: '1:39702563643:web:7dfc69461cbc615483051e',
  measurementId: 'G-TQ78YJDMHW',
};

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);

export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

// Ensure resilient auth persistence across tabs & reloads
setPersistence(auth, browserLocalPersistence).catch(() => {
  setPersistence(auth, browserSessionPersistence).catch(() => {
    // Ignore storage-restricted persistence error
  });
});

// Initialize Firebase Analytics only if gtag.js is not already active to avoid duplicate page_view events
if (typeof window !== 'undefined' && typeof (window as { gtag?: unknown }).gtag !== 'function') {
  isSupported()
    .then((supported) => {
      if (supported) {
        getAnalytics(app);
      }
    })
    .catch(() => {
      // Analytics unavailable in restricted iframe contexts
    });
}

export interface UserCloudData {
  savedIds?: string[];
  downloadedIds?: string[];
  watchProgress?: WatchProgressEntry[];
  adminMovies?: MediaItem[];
  preferences?: UserPreferences;
}

let inFlightGoogleSignIn: Promise<User> | null = null;

export async function resolveGoogleRedirectResult(): Promise<User | null> {
  try {
    const res = await getRedirectResult(auth);
    return res?.user || null;
  } catch {
    return null;
  }
}

export async function signInWithGoogleOnly(): Promise<User> {
  if (auth.currentUser) {
    return auth.currentUser;
  }
  if (inFlightGoogleSignIn) {
    return inFlightGoogleSignIn;
  }

  inFlightGoogleSignIn = (async () => {
    try {
      await setPersistence(auth, browserLocalPersistence).catch(() =>
        setPersistence(auth, browserSessionPersistence).catch(() => {})
      );
      const result = await signInWithPopup(auth, googleProvider);
      return result.user;
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      const insideIframe = (() => {
        try {
          return window.self !== window.top;
        } catch {
          return true;
        }
      })();

      // Fall back to full-page redirect when popup is blocked in standalone top-level tabs
      if (
        !insideIframe &&
        (code === 'auth/popup-blocked' ||
          code === 'auth/operation-not-supported-in-this-environment')
      ) {
        await signInWithRedirect(auth, googleProvider);
        throw Object.assign(new Error('Redirecting to Google Sign-In'), {
          code: 'auth/redirect-initiated',
        });
      }

      // Single retry on transient internal/network error
      if (code === 'auth/internal-error') {
        const retryResult = await signInWithPopup(auth, googleProvider);
        return retryResult.user;
      }

      throw err;
    }
  })().finally(() => {
    inFlightGoogleSignIn = null;
  });

  return inFlightGoogleSignIn;
}

export async function signOutUser(): Promise<void> {
  await signOut(auth);
}

export async function loadUserCloudData(uid: string): Promise<UserCloudData | null> {
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) return null;
    return snap.data() as UserCloudData;
  } catch {
    return null;
  }
}

export async function saveUserCloudData(uid: string, payload: UserCloudData): Promise<void> {
  try {
    await setDoc(
      doc(db, 'users', uid),
      {
        ...payload,
        updatedAt: Date.now(),
      },
      { merge: true }
    );
  } catch {
    // Keep local state resilient if Firestore rules are not yet opened for this collection
  }
}
