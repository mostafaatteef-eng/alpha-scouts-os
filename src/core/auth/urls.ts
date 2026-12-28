/**
 * URLs the auth flow needs, built from the deployment base — never from the origin alone.
 *
 * The application is served from `/` locally and from `/alpha-scouts-os/` on GitHub Pages.
 * `window.location.origin` drops that path, so an OAuth return built from the origin lands on
 * the domain root and 404s. `import.meta.env.BASE_URL` carries the base Vite built with.
 */
export function appBaseUrl(): string {
  const base = import.meta.env.BASE_URL || '/';
  return new URL(base, window.location.origin).toString();
}

const RETURN_KEY = 'asos.returnTo';

/**
 * True when the page was loaded by the identity provider coming back: PKCE returns `?code=`, the
 * implicit flow returns tokens in the fragment. On that load the gate must NOT overwrite the
 * remembered route with wherever the router happened to land first.
 */
export function isProviderReturn(search = window.location.search, hash = window.location.hash): boolean {
  return /(?:^|[?&])code=/.test(search) || /access_token=|error_description=/.test(hash);
}

/** Remembers the route the visitor was on, so the gate can put them back after sign-in. */
export function rememberReturnRoute(route: string): void {
  try {
    if (route.startsWith('#/')) sessionStorage.setItem(RETURN_KEY, route);
  } catch {
    /* storage can be unavailable; the flow then simply returns to the portal home */
  }
}

/**
 * True when a route is already remembered. The gate must not overwrite it on its first pass: after
 * an OAuth return the router lands on /admin before the session exists, and overwriting there is
 * exactly what lost the visitor's page.
 */
export function hasReturnRoute(): boolean {
  try {
    return Boolean(sessionStorage.getItem(RETURN_KEY));
  } catch {
    return false;
  }
}

/**
 * Forgets the remembered route. Signing out is the one moment it must go: it belongs to the session that was
 * interrupted, not to the browser. Left behind, it sent the next person to sign in on that machine — the backup
 * administrator, in the measurement — into the portal the previous account had been reading (measured 2026-12-28).
 */
export function forgetReturnRoute(): void {
  try {
    sessionStorage.removeItem(RETURN_KEY);
  } catch {
    /* storage can be unavailable; nothing to forget then */
  }
}

/** Returns the remembered route as a router path, or null. Clears it as it reads. */
export function takeReturnRoute(): string | null {
  try {
    const value = sessionStorage.getItem(RETURN_KEY);
    sessionStorage.removeItem(RETURN_KEY);
    return toRouterPath(value);
  } catch {
    return null;
  }
}

/**
 * Converts a stored hash route to a router path, and refuses anything that is not an in-app
 * route: a value that could redirect elsewhere is an open redirect, so it is dropped.
 */
export function toRouterPath(value: string | null): string | null {
  if (!value || !value.startsWith('#/')) return null;
  const path = value.slice(1);
  return path.startsWith('/') && !path.startsWith('//') ? path : null;
}
