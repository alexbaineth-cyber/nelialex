import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

const BUILD_CHECK_INTERVAL_MS = 3 * 60 * 1000;
const RELOADED_BUILD_KEY = 'neliplay_reloaded_build_id';
const PRELOAD_RELOAD_KEY = 'neliplay_preload_reload_at';

const currentBuildId =
  typeof __APP_BUILD_ID__ === 'string' && __APP_BUILD_ID__ ? __APP_BUILD_ID__ : 'dev';

let isReloadingForUpdate = false;

async function clearStaleCachesAndReload(nextBuildId?: string): Promise<void> {
  if (isReloadingForUpdate || typeof window === 'undefined') return;
  try {
    if (nextBuildId && window.sessionStorage.getItem(RELOADED_BUILD_KEY) === nextBuildId) {
      return;
    }
    if (nextBuildId) {
      window.sessionStorage.setItem(RELOADED_BUILD_KEY, nextBuildId);
    }
  } catch {
    // Ignore storage issues
  }
  isReloadingForUpdate = true;

  try {
    if ('caches' in window) {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((k) => !k.includes('google-fonts') && !k.includes('gstatic-fonts') && !k.includes('tmdb-posters'))
          .map((k) => caches.delete(k))
      );
    }
  } catch {
    // Ignore cache clear failures
  }

  try {
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.update().catch(() => {})));
    }
  } catch {
    // Ignore SW update failures
  }

  window.location.reload();
}

async function checkForNewBuild(): Promise<void> {
  if (!import.meta.env.PROD || typeof window === 'undefined') return;
  try {
    const res = await fetch(`/version.json?t=${Date.now()}`, {
      cache: 'no-store',
      headers: { 'Cache-Control': 'no-cache', Pragma: 'no-cache' },
    });
    if (!res.ok) return;
    const data = (await res.json()) as { buildId?: string };
    const remoteBuildId = typeof data?.buildId === 'string' ? data.buildId.trim() : '';
    if (remoteBuildId && remoteBuildId !== currentBuildId) {
      await clearStaleCachesAndReload(remoteBuildId);
    }
  } catch {
    // Offline or transient network error — try again on next focus/interval
  }
}

if (typeof window !== 'undefined') {
  // Automatically recover once if an older cached tab requests a replaced JS/CSS chunk after deploy
  window.addEventListener('vite:preloadError', (event) => {
    event.preventDefault();
    try {
      const last = Number(window.sessionStorage.getItem(PRELOAD_RELOAD_KEY) || '0');
      if (Date.now() - last < 30_000) return;
      window.sessionStorage.setItem(PRELOAD_RELOAD_KEY, String(Date.now()));
    } catch {
      // Ignore storage errors
    }
    void clearStaleCachesAndReload();
  });

  if ('serviceWorker' in navigator) {
    if (import.meta.env.PROD) {
      let hadController = Boolean(navigator.serviceWorker.controller);

      // Only reload when an existing SW is replaced by a newer deployed SW
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (!hadController) {
          hadController = true;
          return;
        }
        if (isReloadingForUpdate) return;
        isReloadingForUpdate = true;
        window.location.reload();
      });

      const updateSW = registerSW({
        immediate: true,
        onNeedRefresh() {
          void updateSW(true);
        },
        onRegisteredSW(_swUrl, registration) {
          if (!registration) return;
          const runCheck = () => {
            registration.update().catch(() => {});
            void checkForNewBuild();
          };
          runCheck();
          window.setInterval(runCheck, BUILD_CHECK_INTERVAL_MS);
          window.addEventListener('focus', runCheck);
          document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible') runCheck();
          });
        },
      });
    } else {
      navigator.serviceWorker.getRegistrations().then((regs) => {
        regs.forEach((reg) => {
          if (reg.active?.scriptURL.includes('dev-sw.js') || reg.installing?.scriptURL.includes('dev-sw.js')) {
            reg.unregister().catch(() => {});
          }
        });
      }).catch(() => {});
    }
  } else if (import.meta.env.PROD) {
    void checkForNewBuild();
    window.setInterval(() => void checkForNewBuild(), BUILD_CHECK_INTERVAL_MS);
    window.addEventListener('focus', () => void checkForNewBuild());
  }
}

createRoot(document.getElementById('root')!).render(<App />);
