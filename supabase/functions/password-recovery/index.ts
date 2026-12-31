// password-recovery — the two halves of "I forgot my password", for an account that has no real email address.
//
// Why this exists: every code-based account is created with a synthetic address (`c<code>@login.alpha-scouts.invalid`,
// 0171), so the email reset link cannot reach it, and Supabase's default mailer refuses addresses outside the project
// team anyway. The owner's decision (2026-12-31): an administrator issues a one-time code, the person redeems it with a
// password of their own on `#/reset-password`.
//
// THIS FILE IS SELF-CONTAINED ON PURPOSE. The dashboard's Edge Functions editor deploys one function folder, so the
// helpers it shares with the other functions (`supabase/functions/_shared/activation.ts`, `_shared/cors.ts`,
// `_shared/request-address.ts`) are copied below. The originals are the source of truth: a change to the alphabet, the
// hashing parameters, the allowed origins or the address rule must be made in `_shared` AND here, in the same commit.
// The deployed copy and this file are the same text; `supabase functions deploy password-recovery` is equivalent.
//
// Contract
//   POST /functions/v1/password-recovery
//     in : { action: "issue", user_id: uuid }                              — an administrator with a session
//     out: { ok: true, code: string, expires_at: string }                  — shown once, never again
//     in : { action: "redeem", login_code: string, code: string, password: string }
//     out: { ok: true }
//     err: { ok: false, error: "invalid" | "rate_limited" | "not_allowed" | "password_too_short" | "server_error" }
//
// The code is generated and hashed here, never in the database (the rule 0029 set for activation codes). The password
// is set through GoTrue's admin API: this function never writes `auth.users` from SQL, and never keeps a hash it made.
//
// verify_jwt is DISABLED because redeeming happens with no session. The public half is therefore hardened instead: a
// per-login-code limit first, a far higher per-address ceiling second, and one message for every failure. Issuing
// carries its own gate — the caller's own JWT is used to call the permission-checked database function, so a request
// with no session, or with a session that lacks the permission, is refused by the database, not by this file.
//
// Secrets: SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY (platform-provided; never in this file).

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

// ------------------------------------------------------------------ copied from _shared/activation.ts

const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const CODE_LENGTH = 8;

function generateCode(length: number = CODE_LENGTH): string {
  if (length < CODE_LENGTH) throw new Error(`a code is at least ${CODE_LENGTH} characters`);
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < length; i += 1) out += ALPHABET[bytes[i] % ALPHABET.length];
  return out;
}

function normaliseCode(input: string): string {
  return input.replace(/[\s-]/g, '').toUpperCase();
}

function isWellFormed(input: string, length: number = CODE_LENGTH): boolean {
  const code = normaliseCode(input);
  if (code.length !== length) return false;
  for (const ch of code) if (!ALPHABET.includes(ch)) return false;
  return true;
}

const PBKDF2_ITERATIONS = 210_000;
const PBKDF2_SALT_BYTES = 16;
const PBKDF2_PREFIX = 'pbkdf2-sha256';
const encoder = new TextEncoder();

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

function fromBase64(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function derive(code: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', encoder.encode(code), 'PBKDF2', false, ['deriveBits']);
  const saltBytes = new Uint8Array(new ArrayBuffer(salt.byteLength));
  saltBytes.set(salt);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: saltBytes, iterations, hash: 'SHA-256' },
    key,
    256,
  );
  return new Uint8Array(bits);
}

async function hashCode(code: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(PBKDF2_SALT_BYTES));
  const derived = await derive(normaliseCode(code), salt, PBKDF2_ITERATIONS);
  return `${PBKDF2_PREFIX}$${PBKDF2_ITERATIONS}$${toBase64(salt)}$${toBase64(derived)}`;
}

async function verifyCode(code: string, stored: string): Promise<boolean> {
  const parts = stored.split('$');
  if (parts.length !== 4 || parts[0] !== PBKDF2_PREFIX) return false;
  const iterations = Number(parts[1]);
  if (!Number.isFinite(iterations) || iterations <= 0) return false;
  const derived = await derive(normaliseCode(code), fromBase64(parts[2]), iterations);
  const expected = fromBase64(parts[3]);
  if (derived.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < derived.length; i += 1) diff |= derived[i] ^ expected[i];
  return diff === 0;
}

// ------------------------------------------------------------------ copied from _shared/cors.ts

const PUBLISHED_ORIGIN = 'https://mostafaatteef-eng.github.io';
const LOCAL_DEV_ORIGINS = ['http://localhost:5173', 'http://127.0.0.1:5173'];

interface CorsOptions {
  allowLocalDev?: boolean;
}

function corsHeaders(request: Request, options: CorsOptions = {}): Record<string, string> {
  const headers: Record<string, string> = {
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
  const allowed = options.allowLocalDev ? [PUBLISHED_ORIGIN, ...LOCAL_DEV_ORIGINS] : [PUBLISHED_ORIGIN];
  const origin = request.headers.get('origin');
  if (origin && allowed.includes(origin)) headers['Access-Control-Allow-Origin'] = origin;
  return headers;
}

function jsonResponder(request: Request, options: CorsOptions = {}) {
  return (payload: unknown, status = 200): Response =>
    new Response(JSON.stringify(payload), {
      status,
      headers: { ...corsHeaders(request, options), 'Content-Type': 'application/json' },
    });
}

// ------------------------------------------------------------------ copied from _shared/request-address.ts

function clientAddress(request: Request): string | null {
  const cloudflare = request.headers.get('cf-connecting-ip')?.trim();
  if (cloudflare) return cloudflare;

  const chain = request.headers.get('x-forwarded-for');
  if (chain) {
    const hops = chain.split(',').map((hop) => hop.trim()).filter((hop) => hop.length > 0);
    // The last hop is the address the edge added. It is the only entry in the list the caller did not write.
    if (hops.length > 0) return hops[hops.length - 1];
  }

  const realIp = request.headers.get('x-real-ip')?.trim();
  return realIp && realIp.length > 0 ? realIp : null;
}

// ------------------------------------------------------------------ the function

/** Long enough that guessing is hopeless inside thirty minutes, short enough to read out over the phone. */
const RECOVERY_CODE_LENGTH = 10;
const TTL_MINUTES = 30;
const MIN_PASSWORD = 12;
const WINDOW_MS = 10 * 60 * 1000;
const MAX_PER_IDENTIFIER = 5;   // the limit that protects an account
const MAX_PER_ADDRESS = 200;    // a flood ceiling, not a per-person limit: a whole group shares one address
const hits = new Map<string, number[]>();

function limited(key: string, max: number): boolean {
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((t) => now - t < WINDOW_MS);
  recent.push(now);
  hits.set(key, recent);
  if (hits.size > 10000) for (const [k, v] of hits) if (v.every((t) => now - t > WINDOW_MS)) hits.delete(k);
  return recent.length > max;
}

const GENERIC = { ok: false, error: 'invalid' } as const;

Deno.serve(async (req: Request) => {
  const cors = { allowLocalDev: Deno.env.get('ALLOW_LOCAL_DEV_ORIGIN') === '1' };
  const json = jsonResponder(req, cors);
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(req, cors) });
  if (req.method !== 'POST') return json({ ok: false, error: 'method' }, 405);

  const url = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !anonKey || !serviceKey) {
    console.error('password-recovery: missing platform secrets');
    return json({ ok: false, error: 'server_error' }, 500);
  }

  let payload: Record<string, unknown>;
  try {
    payload = await req.json();
  } catch {
    return json(GENERIC, 400);
  }

  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });

  // ---------------------------------------------------------------- issue
  if (payload.action === 'issue') {
    const authorization = req.headers.get('authorization') ?? '';
    if (!authorization.toLowerCase().startsWith('bearer ')) return json({ ok: false, error: 'not_allowed' }, 401);
    const userId = typeof payload.user_id === 'string' ? payload.user_id.trim() : '';
    if (!userId) return json({ ok: false, error: 'invalid' }, 400);

    const code = generateCode(RECOVERY_CODE_LENGTH);
    const codeHash = await hashCode(code);
    const expiresAt = new Date(Date.now() + TTL_MINUTES * 60 * 1000).toISOString();

    // Called as the caller, not as the service role: the permission check inside the function is then the caller's.
    const asCaller = createClient(url, anonKey, {
      auth: { persistSession: false },
      global: { headers: { Authorization: authorization } },
    });
    const { error } = await asCaller.rpc('issue_password_recovery_code', {
      p_user_id: userId,
      p_code_hash: codeHash,
      p_expires_at: expiresAt,
    });
    if (error) {
      const refused = error.code === '42501';
      if (!refused) console.error('password-recovery: issue failed', error.message);
      return json({ ok: false, error: refused ? 'not_allowed' : 'invalid' }, refused ? 403 : 400);
    }
    return json({ ok: true, code, expires_at: expiresAt });
  }

  // ---------------------------------------------------------------- redeem
  if (payload.action === 'redeem') {
    const address = clientAddress(req) ?? 'unknown';
    const loginCode = typeof payload.login_code === 'string' ? payload.login_code.trim() : '';
    const code = typeof payload.code === 'string' ? payload.code.trim() : '';
    const password = typeof payload.password === 'string' ? payload.password : '';

    if (limited(`address:${address}`, MAX_PER_ADDRESS)) return json({ ok: false, error: 'rate_limited' }, 429);
    if (!loginCode || !isWellFormed(code, RECOVERY_CODE_LENGTH) || password.length < MIN_PASSWORD) {
      // A malformed code and a wrong one answer the same way; a short password is the one thing worth naming, because
      // the person can fix it without burning an attempt.
      if (password && password.length < MIN_PASSWORD) return json({ ok: false, error: 'password_too_short' }, 400);
      return json(GENERIC, 401);
    }
    if (limited(`code:${normaliseCode(loginCode)}`, MAX_PER_IDENTIFIER)) {
      return json({ ok: false, error: 'rate_limited' }, 429);
    }

    const { data: found, error: findError } = await admin.rpc('find_password_recovery', { p_login_code: loginCode });
    if (findError) {
      console.error('password-recovery: lookup failed', findError.message);
      return json({ ok: false, error: 'server_error' }, 500);
    }
    const row = Array.isArray(found) ? found[0] : null;
    if (!row) return json(GENERIC, 401);

    const matches = await verifyCode(code, row.code_hash as string);
    const expired = new Date(row.expires_at as string).getTime() <= Date.now();
    if (!matches || expired) {
      await admin.rpc('settle_password_recovery', { p_code_id: row.code_id, p_ok: false });
      return json(GENERIC, 401);
    }

    const { error: updateError } = await admin.auth.admin.updateUserById(row.user_id as string, { password });
    if (updateError) {
      console.error('password-recovery: password update failed', updateError.message);
      return json({ ok: false, error: 'server_error' }, 500);
    }

    const { error: settleError } = await admin.rpc('settle_password_recovery', { p_code_id: row.code_id, p_ok: true });
    if (settleError) {
      // The password is already changed; failing here would tell the person it did not happen. Record and report ok.
      console.error('password-recovery: settle failed after a successful reset', settleError.message);
    }
    return json({ ok: true });
  }

  return json(GENERIC, 400);
});
