import { useEffect, useState } from 'react';
import { MediaItem } from '../types/media';

export const ADULT_THEME_LABEL = 'Adult Theme (18+)';
const AGE_STORAGE_KEY = 'neliplay_age_verification_v1';
const AGE_EVENT_NAME = 'neliplay-age-verification-changed';

export interface AgeVerificationState {
  verified: boolean;
  verifiedAt?: number;
  birthYear?: number;
  pinCode?: string | null;
}

const DEFAULT_STATE: AgeVerificationState = {
  verified: false,
  pinCode: null,
};

export function loadAgeVerificationState(): AgeVerificationState {
  try {
    const raw = window.localStorage.getItem(AGE_STORAGE_KEY);
    if (!raw) return DEFAULT_STATE;
    const parsed = JSON.parse(raw) as Partial<AgeVerificationState>;
    return {
      verified: Boolean(parsed.verified),
      verifiedAt: typeof parsed.verifiedAt === 'number' ? parsed.verifiedAt : undefined,
      birthYear: typeof parsed.birthYear === 'number' ? parsed.birthYear : undefined,
      pinCode: typeof parsed.pinCode === 'string' && /^\d{4}$/.test(parsed.pinCode) ? parsed.pinCode : null,
    };
  } catch {
    return DEFAULT_STATE;
  }
}

function saveAgeVerificationState(next: AgeVerificationState): void {
  try {
    window.localStorage.setItem(AGE_STORAGE_KEY, JSON.stringify(next));
    window.dispatchEvent(new CustomEvent(AGE_EVENT_NAME, { detail: next }));
  } catch {
    // Ignore storage errors in restricted environments
  }
}

export function subscribeAgeVerification(cb: (state: AgeVerificationState) => void): () => void {
  const handler = () => cb(loadAgeVerificationState());
  window.addEventListener(AGE_EVENT_NAME, handler);
  window.addEventListener('storage', handler);
  return () => {
    window.removeEventListener(AGE_EVENT_NAME, handler);
    window.removeEventListener('storage', handler);
  };
}

export function calculateAgeFromDob(day: number, month: number, year: number): number | null {
  if (!Number.isInteger(day) || !Number.isInteger(month) || !Number.isInteger(year)) return null;
  if (year < 1900 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const dob = new Date(year, month - 1, day);
  if (
    dob.getFullYear() !== year ||
    dob.getMonth() !== month - 1 ||
    dob.getDate() !== day
  ) {
    return null;
  }
  const now = new Date();
  let age = now.getFullYear() - year;
  const mDiff = now.getMonth() + 1 - month;
  if (mDiff < 0 || (mDiff === 0 && now.getDate() < day)) {
    age -= 1;
  }
  return age;
}

export function verifyAgeWithDob(
  day: number,
  month: number,
  year: number,
  pinIfSetting?: string
): { ok: boolean; error?: string; age?: number } {
  const age = calculateAgeFromDob(day, month, year);
  if (age === null || age < 0 || age > 120) {
    return { ok: false, error: 'invalid_date' };
  }
  if (age < 18) {
    lockAgeAccess();
    return { ok: false, error: 'underage', age };
  }

  const prev = loadAgeVerificationState();
  const cleanPin =
    pinIfSetting && /^\d{4}$/.test(pinIfSetting) ? pinIfSetting : prev.pinCode || null;

  saveAgeVerificationState({
    verified: true,
    verifiedAt: Date.now(),
    birthYear: year,
    pinCode: cleanPin,
  });
  return { ok: true, age };
}

export function verifyWithParentalPin(pin: string): boolean {
  const state = loadAgeVerificationState();
  if (!state.pinCode || !/^\d{4}$/.test(pin) || pin !== state.pinCode) {
    return false;
  }
  saveAgeVerificationState({
    ...state,
    verified: true,
    verifiedAt: Date.now(),
  });
  return true;
}

export function setParentalPin(pin: string | null): void {
  const state = loadAgeVerificationState();
  saveAgeVerificationState({
    ...state,
    pinCode: pin && /^\d{4}$/.test(pin) ? pin : null,
  });
}

export function lockAgeAccess(): void {
  const state = loadAgeVerificationState();
  saveAgeVerificationState({
    ...state,
    verified: false,
  });
}

export function isAdultThemeItem(
  item: Pick<MediaItem, 'ageRating' | 'genres' | 'providerOriginalCategory' | 'categoryLabel'>
): boolean {
  const rating = String(item.ageRating || '').trim().toUpperCase();
  if (rating === '18+' || rating === 'NC-17' || rating === 'TV-MA' || rating === 'R') {
    return true;
  }
  if (
    item.providerOriginalCategory === '伦理片' ||
    item.providerOriginalCategory === '伦理' ||
    item.categoryLabel === 'Mature Drama'
  ) {
    return true;
  }
  return (item.genres || []).some((g) =>
    /^(adult theme|adult theme \(18\+\)|mature drama|18\+)$/i.test(String(g).trim())
  );
}

export function isAdultGenreLabel(label?: string | null): boolean {
  if (!label) return false;
  const norm = String(label).trim().toLowerCase();
  return (
    norm.includes('adult theme') ||
    norm === 'adult' ||
    norm === '18+' ||
    norm === 'mature drama' ||
    norm === 'tv-ma'
  );
}

export function useAgeVerification(): AgeVerificationState {
  const [state, setState] = useState<AgeVerificationState>(() => loadAgeVerificationState());

  useEffect(() => {
    setState(loadAgeVerificationState());
    return subscribeAgeVerification(setState);
  }, []);

  return state;
}
