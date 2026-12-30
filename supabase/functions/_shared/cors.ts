/**
 * Which origins may call these functions from a browser.
 *
 * All four functions answered `Access-Control-Allow-Origin: *`. On the two credential endpoints that meant any page on
 * the internet could make its visitors' browsers post sign-in and activation attempts, which spreads a flood across
 * the visitors' own addresses — the exact dimension the address limits count. A public endpoint does not have to be a
 * public proxy for every origin.
 *
 * The answer is now the origin that asked, and only when it is ours. An origin that is not on the list gets no
 * `Access-Control-Allow-Origin` at all, rather than the asking origin echoed back: with no header the browser refuses
 * the response, and the page that was never ours learns nothing.
 *
 * `allowLocalDev` is passed in rather than read from the environment here, so this file stays importable by the unit
 * tests (no Deno global) and the flag is visible at each call site.
 */
const PUBLISHED_ORIGIN = 'https://mostafaatteef-eng.github.io';

/** The Vite dev server. Only reachable from the machine running it. */
const LOCAL_DEV_ORIGINS = ['http://localhost:5173', 'http://127.0.0.1:5173'];

export interface CorsOptions {
  allowLocalDev?: boolean;
}

function allowedOrigins(options: CorsOptions): string[] {
  return options.allowLocalDev ? [PUBLISHED_ORIGIN, ...LOCAL_DEV_ORIGINS] : [PUBLISHED_ORIGIN];
}

export function corsHeaders(request: Request, options: CorsOptions = {}): Record<string, string> {
  const headers: Record<string, string> = {
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    // One origin now answers differently from another, so a shared cache must not serve one answer to the other.
    Vary: 'Origin',
  };
  const origin = request.headers.get('origin');
  if (origin && allowedOrigins(options).includes(origin)) headers['Access-Control-Allow-Origin'] = origin;
  return headers;
}

/** The JSON responder for one request: the same body and status, with the headers that request may have. */
export function jsonResponder(request: Request, options: CorsOptions = {}) {
  return (payload: unknown, status = 200): Response =>
    new Response(JSON.stringify(payload), {
      status,
      headers: { ...corsHeaders(request, options), 'Content-Type': 'application/json' },
    });
}
