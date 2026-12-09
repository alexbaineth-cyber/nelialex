import { initializeApp } from 'firebase/app';
import { getAnalytics, isSupported } from 'firebase/analytics';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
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
  measurementId: 'G-ZXL5195YHY',
};

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);

export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

// Initialize Analytics safely in supported browser contexts
isSupported()
  .then((supported) => {
    if (supported) {
      getAnalytics(app);
    }
  })
  .catch(() => {
    // Analytics unavailable in restricted iframe contexts
  });

export interface UserCloudData {
  savedIds?: string[];
  downloadedIds?: string[];
  watchProgress?: WatchProgressEntry[];
  adminMovies?: MediaItem[];
  preferences?: UserPreferences;
}

export async function signInWithGoogleOnly(): Promise<User> {
  const result = await signInWithPopup(auth, googleProvider);
  return result.user;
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
