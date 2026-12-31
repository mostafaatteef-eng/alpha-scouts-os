import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from 'react-router-dom';
import './styles/index.css';
import { initI18n } from './app/i18n';
import { router } from './app/routes';
import { installDevSession } from './app/devSession';
import { installChunkRecovery } from './app/chunkRecovery';

// Development harnesses that need the signed-in shell ask for it in the URL. Nothing here exists
// in a production build: `import.meta.env.DEV` is false there, so the branch never runs and the
// module behind the dynamic import is not shipped.
// The call is dead code in a production build (`import.meta.env.DEV` is replaced with false), so
// neither it nor the stub it lives in reaches the shipped bundle.
// A harness that names an identity in the URL (`?account=...`) needs the signed-in shell to draw it.
if (import.meta.env.DEV && (window.location.hash.startsWith('#/dev/signed-in') || window.location.hash.includes('account='))) {
  installDevSession();
}

declare const __BUILD_ID__: string;

/**
 * A deploy has to reach the browser on the next load, not ten minutes later.
 *
 * GitHub Pages sends index.html with a ten-minute cache and the repository cannot change that header, so the
 * page that arrives can be the previous build. There is no cache layer here: `version.json` is fetched with
 * `cache: 'no-store'` and compared with the id compiled into this bundle. If they differ, the page reloads
 * once — a stale page is then at most one load old — and the reload is guarded so a mismatch that somehow
 * persists cannot loop.
 *
 * Nothing is stored, nothing is served from a cache, and if the fetch fails (offline, blocked) the page simply
 * carries on: the worst case is that the stale copy lives until the next load, which is where it started.
 */
if (import.meta.env.PROD && typeof __BUILD_ID__ === 'string') {
  const RELOADED = 'asos:build-reload';
  const check = async () => {
    try {
      const response = await fetch(`${import.meta.env.BASE_URL}version.json`, { cache: 'no-store' });
      if (!response.ok) return;
      const { build } = (await response.json()) as { build?: string };
      if (!build) return;
      if (build === __BUILD_ID__) {
        sessionStorage.removeItem(RELOADED);
        return;
      }
      if (sessionStorage.getItem(RELOADED)) return;
      sessionStorage.setItem(RELOADED, '1');
      window.location.reload();
    } catch {
      // Offline, or the file is unreachable: the page works, and the next load checks again.
    }
  };
  // A page that is already open when the next deploy lands must not keep the previous build until somebody reloads it.
  // Checking only on `load` was not enough: a tab parked on a screen with no session — `/no-access`, the sign-in
  // screen, the public page — never loads again, and the in-app watcher lives inside the signed-in shell, which those
  // screens do not draw. So the check repeats on a timer and whenever the tab comes back to the front, and the guard
  // above keeps a mismatch that somehow persists from looping.
  const CHECK_MS = 60_000;
  void check();
  window.addEventListener('load', () => {
    void check();
  });
  window.setInterval(() => void check(), CHECK_MS);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void check();
  });
}

// A deploy removes the chunk files the open page still names. Vite announces that one case before it throws, and
// `installChunkRecovery` reloads the page once so the current names arrive with it; a repeat inside its window is
// left to throw, and the router's `RouteError` explains it in Arabic with a button. Production only: a development
// server that restarts should not reload the page under the person editing it.
if (import.meta.env.PROD) installChunkRecovery();

/**
 * Nothing in this product registers a service worker, and nothing should: a worker outlives the tab and can serve a
 * previous build after every deploy, which is exactly the "blank screen after a hard refresh" that cannot be explained
 * by the bundle check above. But a browser that once had one keeps it, and no later build can talk it out of the way
 * from the outside — so the page clears them itself, once, on boot: any registration is unregistered and any cache
 * storage is deleted. It is a no-op on a browser that never had one.
 */
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  void (async () => {
    try {
      const registrations = await navigator.serviceWorker.getRegistrations();
      for (const registration of registrations) await registration.unregister();
      if (typeof caches !== 'undefined') {
        const names = await caches.keys();
        for (const name of names) await caches.delete(name);
      }
    } catch {
      // A browser that refuses is no worse off than before.
    }
  })();
}

const rootElement = document.getElementById('root');
if (!rootElement) throw new Error('Root element #root is missing from index.html');

// The page is alive: the inline guard in index.html can be armed again for the next deploy. If this never runs,
// the bundle did not load — and the guard is what reloads the page, once.
try {
  sessionStorage.removeItem('asos:asset-reload');
} catch {
  // A browser with storage disabled still works; the guard simply cannot repeat, which is the safe direction.
}

void initI18n('ar').then(() => {
  // The first-paint loader is plain HTML in `index.html` so it can draw before this file is parsed. Once React owns the
  // page the loader and its stylesheet are removed: leaving the stylesheet behind would keep its `html` background
  // winning over the app's own for the rest of the session.
  requestAnimationFrame(() => {
    document.getElementById('boot')?.remove();
    document.getElementById('boot-css')?.remove();
  });

  createRoot(rootElement).render(
    <StrictMode>
      <RouterProvider router={router} />
    </StrictMode>,
  );
});
