/**
 * A deploy replaces every chunk file, and a page that is already open still holds the old names.
 *
 * The first click after a deploy then asks the host for a file the deploy removed: the answer is 404 and the
 * route cannot be drawn. The screen that shows is the router's own English error, which tells the person nothing
 * they can act on. The inline guard in `index.html` cannot help here — it only watches the page's first load, and
 * this happens minutes later inside a running application.
 *
 * Vite answers this one case: before it lets the failed import throw, it dispatches `vite:preloadError` with
 * `cancelable: true`. So the page reloads itself once, which is what the person would have done, and the reload
 * brings the current HTML and the current chunk names with it. If the same failure comes back inside the window
 * below, the file is not stale, it is missing: reloading again would only loop, so the event is left to throw and
 * the router's `errorElement` says what to do in Arabic, with a button.
 */

/** Where the last automatic reload is recorded, so the next failure knows whether it is a repeat. */
export const CHUNK_RELOAD_KEY = 'asos:chunk-reload';

/** How long after an automatic reload a second failure is treated as a real one rather than a stale file. */
export const CHUNK_RELOAD_WINDOW_MS = 20_000;

type Options = {
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
  now?: () => number;
  reload?: () => void;
};

/** Forgets the last automatic reload: the person asked for it, so the next failure may reload again. */
export function clearChunkRecovery(storage: Pick<Storage, 'removeItem'> | undefined = safeStorage()) {
  try {
    storage?.removeItem(CHUNK_RELOAD_KEY);
  } catch {
    // Storage disabled: nothing was recorded, and nothing needs forgetting.
  }
}

function safeStorage(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | undefined {
  try {
    return window.sessionStorage;
  } catch {
    return undefined;
  }
}

/**
 * Whether the failure in front of us came from a deploy, rather than from the screen itself.
 *
 * `installChunkRecovery` records the moment it reloads for a stale chunk. Inside the same window, a second failure is
 * that stale file again — the deploy is the cause. Outside it, nothing was reloaded, so whatever broke is the page's
 * own bug, and telling the person "a new version is live, press reload" would be false: reloading cannot fix a render
 * error, it only hides it. The error screen asks this before it chooses its words.
 */
export function isStaleChunkFailure(
  storage: Pick<Storage, 'getItem'> | undefined = safeStorage(),
  now: () => number = Date.now,
): boolean {
  try {
    const last = Number(storage?.getItem(CHUNK_RELOAD_KEY) ?? 0);
    return Number.isFinite(last) && last > 0 && now() - last < CHUNK_RELOAD_WINDOW_MS;
  } catch {
    return false;
  }
}

/**
 * Reloads the page on the first stale chunk, and stays out of the way on the second.
 *
 * Returns a function that removes the listener, so a test can install it without leaking into the next one.
 */
export function installChunkRecovery(options: Options = {}) {
  const storage = options.storage ?? safeStorage();
  const now = options.now ?? Date.now;
  const reload = options.reload ?? (() => window.location.reload());

  const onPreloadError = (event: Event) => {
    let last = 0;
    try {
      last = Number(storage?.getItem(CHUNK_RELOAD_KEY) ?? 0);
    } catch {
      last = 0;
    }
    if (Number.isFinite(last) && last > 0 && now() - last < CHUNK_RELOAD_WINDOW_MS) {
      // The reload already happened and the file is still missing. Let it throw: the route's error screen
      // is the honest answer, and reloading again would spin.
      return;
    }
    try {
      storage?.setItem(CHUNK_RELOAD_KEY, String(now()));
    } catch {
      // Storage disabled: the reload still runs, and a loop is the risk this guard cannot remove.
    }
    event.preventDefault?.();
    reload();
  };

  window.addEventListener('vite:preloadError', onPreloadError);
  return () => window.removeEventListener('vite:preloadError', onPreloadError);
}
