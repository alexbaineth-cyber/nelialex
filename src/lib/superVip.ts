import { User } from 'firebase/auth';

const OWNER_SUPER_VIP_EMAIL = 'alexbaineth@gmail.com';
const ADMIN_TOKEN_STORAGE_KEY = 'neliplay_admin_session_token';
const VIP_CHANGED_EVENT = 'neliplay:vip-changed';

export function getSuperVipEmails(): string[] {
  const envAdmin =
    typeof import.meta !== 'undefined' &&
    typeof import.meta.env?.VITE_ADMIN_EMAIL === 'string'
      ? import.meta.env.VITE_ADMIN_EMAIL.trim().toLowerCase()
      : '';
  return Array.from(new Set([OWNER_SUPER_VIP_EMAIL, envAdmin].filter(Boolean)));
}

export function isSuperVipEmail(email?: string | null): boolean {
  const normalized = (email || '').trim().toLowerCase();
  if (!normalized) return false;
  return getSuperVipEmails().includes(normalized);
}

export function getStoredAdminSessionToken(): string {
  if (typeof window === 'undefined') return '';
  try {
    return window.sessionStorage.getItem(ADMIN_TOKEN_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

export function setStoredAdminSessionToken(token: string): void {
  if (typeof window === 'undefined') return;
  try {
    if (token) {
      window.sessionStorage.setItem(ADMIN_TOKEN_STORAGE_KEY, token);
    } else {
      window.sessionStorage.removeItem(ADMIN_TOKEN_STORAGE_KEY);
    }
    window.dispatchEvent(new Event(VIP_CHANGED_EVENT));
  } catch {
    // Ignore storage failures
  }
}

export function subscribeVipSessionChange(callback: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener(VIP_CHANGED_EVENT, callback);
  return () => window.removeEventListener(VIP_CHANGED_EVENT, callback);
}

export function isSuperVipUser(email?: string | null, hasAdminToken = false): boolean {
  return Boolean(hasAdminToken || isSuperVipEmail(email));
}

export async function getSuperVipAuthToken(user?: User | null): Promise<string> {
  const adminTok = getStoredAdminSessionToken();
  if (adminTok) return adminTok;
  if (user && isSuperVipEmail(user.email)) {
    try {
      return await user.getIdToken();
    } catch {
      return '';
    }
  }
  return '';
}
