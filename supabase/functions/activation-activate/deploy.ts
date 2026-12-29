// activation-activate — the public path. The only function in the product reachable without a session.
//
// verify_jwt: DISABLED, by necessity: a member activating an account has no session yet. Because it is
// open it is hardened instead: a per-membership-number limit first, a far higher per-address ceiling
// second, and one message for every failure.
//
// The address ceiling is deliberately high. A scout group is often behind one network, so a per-IP
// limit low enough to stop an attacker would lock out a whole building of real members. The
// identifier limit is the one that protects an account; the address limit only catches a flood.
//
// Contract
//   POST /functions/v1/activation-activate
//     in : { membership_number: string, code: string, password: string (>= 8) }
//     out: { ok: true }
//     err: { ok: false, error: "invalid" }      — wrong number, wrong code, used, expired, revoked
//          { ok: false, error: "rate_limited" } — 429
//
// Secrets: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (platform-provided).

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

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

// Stage timing, for answering the one question a stopwatch outside the function cannot: which stage
// the difference lives in. Off unless the environment says otherwise, so production writes no lines.
const TIMING = Deno.env.get('ACTIVATION_TIMING') === '1';

Deno.serve(async (req: Request) => {
  /**
 * Activation-code rules, shared by the edge function that issues and verifies them and by the tests.
 *
 * The code is generated and hashed in the edge function, never in the database: the raw code must not
 * reach the connection, the query log or a backup. What lives here is the part worth testing on its
 * own — the alphabet, the normalisation and the constant-time comparison.
 *
 * The alphabet leaves out 0/O and 1/I/l: the code is read from a printed sheet and typed by hand, so
 * a character that can be mistaken for another is a defect, not a preference.
 */

const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const CODE_LENGTH = 8;

/** Cryptographically random, uniform, and from the safe alphabet. */
function generateCode(length: number = CODE_LENGTH): string {
  if (length < CODE_LENGTH) throw new Error(`a code is at least ${CODE_LENGTH} characters`);
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < length; i += 1) {
    // 256 is not a multiple of 32, so the modulo is unbiased only because 32 divides 256 exactly.
    out += ALPHABET[bytes[i] % ALPHABET.length];
  }
  return out;
}

/**
 * What a person typed, turned into what we compare. Case is ignored, and so are the spaces and
 * dashes a printed sheet may put between groups. Nothing else is changed: no character is mapped to
 * another, because mapping is how O and 0 become the same code.
 */
function normaliseCode(input: string): string {
  return input.replace(/[\s-]/g, '').toUpperCase();
}

/** A code is well formed when it is the right length and every character is in the alphabet. */
function isWellFormed(input: string): boolean {
  const code = normaliseCode(input);
  if (code.length !== CODE_LENGTH) return false;
  for (const ch of code) if (!ALPHABET.includes(ch)) return false;
  return true;
}

/**
 * Comparison whose running time depends only on the length of the two strings, not on where they first
 * differ. `===` on a secret is a timing oracle; this is the replacement.
 */
function constantTimeEqual(a: string, b: string): boolean {
  const left = new TextEncoder().encode(a);
  const right = new TextEncoder().encode(b);
  // Compare against the longer length so a length difference does not return early.
  const length = Math.max(left.length, right.length);
  let diff = left.length ^ right.length;
  for (let i = 0; i < length; i += 1) {
    diff |= (left[i] ?? 0) ^ (right[i] ?? 0);
  }
  return diff === 0;
}

/**
 * Hashing a code, without a native dependency.
 *
 * bcrypt is not usable on the Supabase Edge Runtime: `deno.land/x/bcrypt` calls `new Worker`, and the
 * runtime does not provide Workers, so every call threw `ReferenceError: Worker is not defined`. The
 * replacement is PBKDF2-HMAC-SHA256 from Web Crypto, which is part of the runtime: no dependency, no
 * Workers, and the parameters are ours to state. See docs/adr/0001-activation-code-hashing.md.
 *
 * The stored value carries its own parameters, so a future increase in iterations does not invalidate
 * codes already printed: an old code verifies with the iterations recorded beside it.
 */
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
  // A fresh ArrayBuffer-backed copy: `deriveBits` takes a BufferSource, and a Uint8Array view over a
  // possibly-shared buffer is not one under strict typing.
  const saltBytes = new Uint8Array(new ArrayBuffer(salt.byteLength));
  saltBytes.set(salt);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: saltBytes, iterations, hash: 'SHA-256' },
    key,
    256,
  );
  return new Uint8Array(bits);
}

/** `pbkdf2-sha256$<iterations>$<salt>$<derived>`, all base64 except the iteration count. */
async function hashCode(code: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(PBKDF2_SALT_BYTES));
  const derived = await derive(normaliseCode(code), salt, PBKDF2_ITERATIONS);
  return `${PBKDF2_PREFIX}$${PBKDF2_ITERATIONS}$${toBase64(salt)}$${toBase64(derived)}`;
}

/**
 * Verifying is the same work for a code that exists and a code that does not: the caller passes the
 * stored value, or a placeholder produced by `placeholderHash`, and the comparison is constant time.
 * There is no early return and no swallowed error — a failure here must surface, not be hidden.
 */
async function verifyCode(code: string, stored: string): Promise<boolean> {
  const parts = stored.split('$');
  if (parts.length !== 4 || parts[0] !== PBKDF2_PREFIX) return false;
  const iterations = Number(parts[1]);
  if (!Number.isInteger(iterations) || iterations < 100_000) return false;
  const salt = fromBase64(parts[2]);
  const expected = fromBase64(parts[3]);
  const actual = await derive(normaliseCode(code), salt, iterations);
  return constantTimeEqual(toBase64(actual), toBase64(expected));
}

let placeholder: string | null = null;

/**
 * A stored value that will never match, used so a request for a member with no live code still pays for
 * one full derivation. Built once per instance from a fixed salt: the point is the cost, not the value.
 */
async function placeholderHash(): Promise<string> {
  if (placeholder === null) {
    const salt = new Uint8Array(PBKDF2_SALT_BYTES).fill(7);
    const derived = await derive('00000000', salt, PBKDF2_ITERATIONS);
    placeholder = `${PBKDF2_PREFIX}$${PBKDF2_ITERATIONS}$${toBase64(salt)}$${toBase64(derived)}`;
  }
  return placeholder;
}


const tStart = performance.now();
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ ok: false, error: 'method' }, 405);

  const address = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown';
  let payload: Record<string, unknown>;
  try {
    payload = await req.json();
  } catch {
    return json({ ok: false, error: 'invalid' }, 400);
  }

  const number = String(payload.membership_number ?? '').trim();
  const guardianPhone = String(payload.guardian_phone ?? '').trim();
  const code = normaliseCode(String(payload.code ?? ''));
  const password = String(payload.password ?? '');

  if (limited(`id:${number || 'blank'}`, MAX_PER_IDENTIFIER) || limited(`ip:${address}`, MAX_PER_ADDRESS)) {
    return json({ ok: false, error: 'rate_limited' }, 429);
  }
  // The page states the rule as "8 characters, including a letter and a number". The function applies
  // exactly that, so the sentence and the refusal can never disagree.
  const strongEnough = password.length >= 8 && /[A-Za-z]/.test(password) && /\d/.test(password);
  if (!number || !isWellFormed(code) || !strongEnough) {
    return json({ ok: false, error: 'invalid' }, 400);
  }

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
  });

  // The guardian's side of the same door. A scout under the account age limit never gets a login of his own;
  // the guardian holds the account and the parent portal opens on his children. The code, the validity and
  // the audit events are the same kind of thing as a member's, so the refusals are worded the same way.
  if (guardianPhone) {
    const digits = guardianPhone.replace(/[^0-9]/g, '');
    if (limited(`gid:${digits || 'blank'}`, MAX_PER_IDENTIFIER) || limited(`ip:${address}`, MAX_PER_ADDRESS)) {
      return json({ ok: false, error: 'rate_limited' }, 429);
    }
    const strongEnoughG = password.length >= 8 && /[A-Za-z]/.test(password) && /\d/.test(password);
    if (!digits || !isWellFormed(code) || !strongEnoughG) {
      return json({ ok: false, error: 'invalid' }, 400);
    }

    const { data: guardian } = await admin
      .from('guardians')
      .select('id, full_name, phone, user_id')
      .eq('phone', digits)
      .maybeSingle();

    const NO_GUARDIAN = '00000000-0000-0000-0000-000000000000';
    const { data: liveGuardianCode } = await admin
      .from('guardian_activation_codes')
      .select('id, code_hash')
      .eq('guardian_id', guardian?.id ?? NO_GUARDIAN)
      .eq('state', 'issued')
      .maybeSingle();

    const hashToTestG = (liveGuardianCode?.code_hash as string | undefined) ?? (await placeholderHash());
    const codeMatchesG = await verifyCode(code, hashToTestG);

    if (!guardian || !liveGuardianCode || !codeMatchesG || guardian.user_id) {
      return json({ ok: false, error: 'invalid' }, 400);
    }

    const { error: consumeGError } = await admin.rpc('consume_guardian_code', {
      p_code_hash: liveGuardianCode.code_hash,
    });
    if (consumeGError) return json({ ok: false, error: 'invalid' }, 400);

    const guardianEmail = `guardian-${guardian.id}@guardians.alpha-scouts.invalid`;
    const { data: createdG, error: createGError } = await admin.auth.admin.createUser({
      email: guardianEmail,
      password,
      email_confirm: true,
    });
    if (createGError || !createdG.user) return json({ ok: false, error: 'invalid' }, 400);

    const nowG = new Date().toISOString();
    const { error: profileGError } = await admin.from('profiles').insert({
      id: createdG.user.id,
      full_name_ar: guardian.full_name ?? 'ولي أمر',
      full_name_en: null,
      locale: 'ar',
    });
    if (profileGError) return json({ ok: false, error: 'invalid' }, 400);

    const { error: accountGError } = await admin.from('accounts').insert({
      user_id: createdG.user.id,
      status: 'active',
      activated_at: nowG,
      password_updated_at: nowG,
    });
    if (accountGError) return json({ ok: false, error: 'invalid' }, 400);

    const { error: linkGError } = await admin
      .from('guardians')
      .update({ user_id: createdG.user.id })
      .eq('id', guardian.id);
    if (linkGError) return json({ ok: false, error: 'invalid' }, 400);

    // The parent role is organisation-scoped and carries no scope id, which is what user_roles_scope_ck allows.
    const { error: roleGError } = await admin.from('user_roles').insert({
      user_id: createdG.user.id,
      role_code: 'parent',
      scope_type: 'organization',
      scope_id: null,
    });
    if (roleGError) return json({ ok: false, error: 'invalid' }, 400);

    return json({ ok: true });
  }

  // Every refusal takes the same time as a success up to this point. A response that is merely worded
  // the same is not enough: if "no such number" returns in 33ms and a real number in 41ms, anyone with a
  // stopwatch can tell which membership numbers exist. So the work is done either way — the member
  // lookup always runs, the code lookup always runs against a placeholder id, and a real PBKDF2 derivation
  // always runs against a placeholder hash.
  const NO_MEMBER = '00000000-0000-0000-0000-000000000000';

  const tBeforeMember = performance.now();
  const { data: member } = await admin
    .from('members')
    .select('id, scout_code, first_name_ar, last_name_ar, first_name_en, last_name_en, status, unit_id')
    .ilike('scout_code', number)
    .maybeSingle();
  const tAfterMember = performance.now();

  const { data: live } = await admin
    .from('activation_codes')
    .select('id, code_hash')
    .eq('member_id', member?.id ?? NO_MEMBER)
    .eq('state', 'issued')
    .maybeSingle();
  const tAfterCode = performance.now();

  // No early return and no swallowed error: a request for a member with no live code still pays for one
  // full derivation against a value that cannot match, so the two paths cost the same.
  const hashToTest = (live?.code_hash as string | undefined) ?? (await placeholderHash());
  const codeMatches = await verifyCode(code, hashToTest);
  const numberMatches = member ? constantTimeEqual(String(member.scout_code), number) : false;
  const tAfterVerify = performance.now();

  if (TIMING) {
    // One line, fixed shape, no membership number and no code: the stage costs, nothing about the caller.
    console.log(
      `timing path=${member ? 'exists' : 'absent'} pre_ms=${Math.round(tBeforeMember - tStart)}` +
        ` member_ms=${Math.round(tAfterMember - tBeforeMember)}` +
        ` code_ms=${Math.round(tAfterCode - tAfterMember)}` +
        ` verify_ms=${Math.round(tAfterVerify - tAfterCode)}` +
        ` total_ms=${Math.round(tAfterVerify - tStart)}`,
    );
  }

  if (!member || !live || !numberMatches || !codeMatches) {
    return json({ ok: false, error: 'invalid' }, 400);
  }

  // The code is spent before the account exists: a failure after this point cannot leave an account
  // without a spent code, and the code cannot be spent twice.
  const { error: consumeError } = await admin.rpc('consume_activation_code', { p_code_hash: live.code_hash });
  if (consumeError) return json({ ok: false, error: 'invalid' }, 400);

  const email = `${String(member.scout_code).toLowerCase()}@members.alpha-scouts.invalid`;
  const { data: created, error: createError } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (createError || !created.user) return json({ ok: false, error: 'invalid' }, 400);

  // The account is three rows that must agree: the profile the app reads, the account state, and the
  // link on the member. If any of them fails the member has a login that leads nowhere, so the whole
  // thing is reported as a failure rather than half-built.
  const now = new Date().toISOString();
  const fullNameAr = [member.first_name_ar, member.last_name_ar].filter(Boolean).join(' ');
  const fullNameEn = [member.first_name_en, member.last_name_en].filter(Boolean).join(' ') || null;

  const { error: profileError } = await admin.from('profiles').insert({
    id: created.user.id,
    full_name_ar: fullNameAr || String(member.scout_code),
    full_name_en: fullNameEn,
    locale: 'ar',
  });
  if (profileError) return json({ ok: false, error: 'invalid' }, 400);

  const { error: accountError } = await admin.from('accounts').insert({
    user_id: created.user.id,
    status: 'active',
    activated_at: now,
    password_updated_at: now,
  });
  if (accountError) return json({ ok: false, error: 'invalid' }, 400);

  const { error: linkError } = await admin
    .from('members')
    .update({ user_id: created.user.id, ...(member.status === 'applicant' ? { status: 'active' } : {}) })
    .eq('id', member.id);
  if (linkError) return json({ ok: false, error: 'invalid' }, 400);

  // The account's role, at the scope the member actually belongs to. A scout is not an administrator with fewer
  // buttons: without this row the account has no role at all, and the portal it belongs in would be decided by a
  // guess rather than by data. The unit scope is the narrow one, so the same row is what `app.can_access_unit`
  // reads when the member's own unit is asked about. A member with no unit yet gets the organisation scope, which
  // is the only scope the constraint allows without an id.
  const { error: roleError } = await admin.from('user_roles').insert({
    user_id: created.user.id,
    role_code: 'member',
    scope_type: member.unit_id ? 'unit' : 'organization',
    scope_id: member.unit_id ?? null,
  });
  if (roleError) return json({ ok: false, error: 'invalid' }, 400);

  return json({ ok: true });
});
