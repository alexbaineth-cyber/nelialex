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
import {
  doc,
  type Firestore,
  getDoc,
  getFirestore,
  initializeFirestore,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { UserPreferences, WatchProgressEntry } from '../types/media';

export const FIREBASE_ACTIVE_PROJECT_ID = firebaseConfig.projectId;
export const FIREBASE_ACTIVE_DATABASE_ID = firebaseConfig.firestoreDatabaseId || '(default)';

const normalizedFirebaseOptions = {
  apiKey: firebaseConfig.apiKey,
  authDomain: firebaseConfig.authDomain,
  projectId: firebaseConfig.projectId,
  storageBucket: firebaseConfig.storageBucket,
  messagingSenderId: firebaseConfig.messagingSenderId,
  ...((firebaseConfig as { databaseURL?: string }).databaseURL
    ? { databaseURL: (firebaseConfig as { databaseURL?: string }).databaseURL }
    : {}),
  ...(firebaseConfig.appId ? { appId: firebaseConfig.appId } : {}),
  ...(firebaseConfig.measurementId ? { measurementId: firebaseConfig.measurementId } : {}),
};

export const app = initializeApp(normalizedFirebaseOptions);
export const auth = getAuth(app);
function createFirestoreInstance(): Firestore {
  const databaseId =
    firebaseConfig.firestoreDatabaseId && firebaseConfig.firestoreDatabaseId !== '(default)'
      ? firebaseConfig.firestoreDatabaseId
      : undefined;
  try {
    return initializeFirestore(
      app,
      {
        experimentalForceLongPolling: true,
        ignoreUndefinedProperties: true,
      },
      databaseId
    );
  } catch {
    return databaseId ? getFirestore(app, databaseId) : getFirestore(app);
  }
}

export const db = createFirestoreInstance();

export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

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

// Ensure resilient auth persistence across tabs & reloads
setPersistence(auth, browserLocalPersistence).catch(() => {
  setPersistence(auth, browserSessionPersistence).catch(() => {
    // Ignore storage-restricted persistence error
  });
});

// Initialize Firebase Analytics only if gtag.js is not already active and web appId + measurementId exist
if (
  typeof window !== 'undefined' &&
  typeof (window as { gtag?: unknown }).gtag !== 'function' &&
  Boolean(firebaseConfig.appId) &&
  Boolean(firebaseConfig.measurementId)
) {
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
  preferences?: UserPreferences;
}

export interface AppAnalyticsSnapshotPayload {
  packageName: string;
  realUsersNow: number;
  past24Hours: number;
  past7Days: number;
  past30Days: number;
  past3Months: number;
  past6Months: number;
  past1Year: number;
  totalAppUsers: number;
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
  const current = auth.currentUser;
  if (!current || current.uid !== uid || !current.emailVerified) return null;
  const path = `users/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) return null;
    return snap.data() as UserCloudData;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveUserCloudData(uid: string, payload: UserCloudData): Promise<void> {
  const current = auth.currentUser;
  if (!current || current.uid !== uid || !current.emailVerified) return;

  const docRef = doc(db, 'users', uid);
  const path = `users/${uid}`;
  const sanitized: Record<string, unknown> = {};

  if (Array.isArray(payload.savedIds)) {
    sanitized.savedIds = payload.savedIds.slice(0, 500).map((id) => String(id).slice(0, 128));
  }
  if (Array.isArray(payload.downloadedIds)) {
    sanitized.downloadedIds = payload.downloadedIds
      .slice(0, 500)
      .map((id) => String(id).slice(0, 128));
  }
  if (Array.isArray(payload.watchProgress)) {
    sanitized.watchProgress = payload.watchProgress.slice(0, 200);
  }
  if (payload.preferences && typeof payload.preferences === 'object') {
    sanitized.preferences = payload.preferences;
  }

  try {
    const existingSnap = await getDoc(docRef);
    if (!existingSnap.exists()) {
      await setDoc(docRef, {
        uid,
        ...sanitized,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(docRef, {
        ...sanitized,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function syncAppAnalyticsSnapshotToFirestore(
  snapshot: AppAnalyticsSnapshotPayload
): Promise<void> {
  const current = auth.currentUser;
  if (!current || !current.emailVerified) return;

  const docId = snapshot.packageName.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  const path = `appAnalytics/${docId}`;
  const docRef = doc(db, 'appAnalytics', docId);

  const numericMetrics = {
    realUsersNow: Math.max(0, Math.round(snapshot.realUsersNow)),
    past24Hours: Math.max(0, Math.round(snapshot.past24Hours)),
    past7Days: Math.max(0, Math.round(snapshot.past7Days)),
    past30Days: Math.max(0, Math.round(snapshot.past30Days)),
    past3Months: Math.max(0, Math.round(snapshot.past3Months)),
    past6Months: Math.max(0, Math.round(snapshot.past6Months)),
    past1Year: Math.max(0, Math.round(snapshot.past1Year)),
    totalAppUsers: Math.max(0, Math.round(snapshot.totalAppUsers)),
    updatedByUid: current.uid,
  };

  try {
    const existingSnap = await getDoc(docRef);
    if (!existingSnap.exists()) {
      await setDoc(docRef, {
        packageName: snapshot.packageName.slice(0, 120),
        ...numericMetrics,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(docRef, {
        ...numericMetrics,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}
