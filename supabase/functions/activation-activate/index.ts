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
import * as bcrypt from 'https://deno.land/x/bcrypt@v0.4.1/mod.ts';
import { constantTimeEqual, isWellFormed, normaliseCode } from '../_shared/activation.ts';

// A fixed, valid bcrypt hash used only to spend the same work as a real comparison when there is
// nothing to compare against. Without it, a call for a membership number that does not exist returns
// before any bcrypt work and answers measurably faster, which is an oracle for which numbers exist.
// The cost factor matches the hashes activation-generate writes.
const DUMMY_HASH = '$2b$10$.G.lwSzBi8WfzP1Zmg4hZ.5fO0NpIPEDIEt3mXN58FrY7LR0UagpG';
const burnCompare = async (code: string) => {
  await bcrypt.compare(code, DUMMY_HASH).catch(() => false);
};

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

Deno.serve(async (req: Request) => {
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
  const code = normaliseCode(String(payload.code ?? ''));
  const password = String(payload.password ?? '');

  if (limited(`id:${number || 'blank'}`, MAX_PER_IDENTIFIER) || limited(`ip:${address}`, MAX_PER_ADDRESS)) {
    return json({ ok: false, error: 'rate_limited' }, 429);
  }
  if (!number || !isWellFormed(code) || password.length < 8) {
    return json({ ok: false, error: 'invalid' }, 400);
  }

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
  });

  // Resolve the member, then their live code. Nothing in the response says which step failed.
  const { data: member } = await admin
    .from('members')
    .select('id, scout_code, first_name_ar, last_name_ar, first_name_en, last_name_en, status')
    .ilike('scout_code', number)
    .maybeSingle();
  if (!member || !constantTimeEqual(String(member.scout_code), number)) {
    await burnCompare(code);
    return json({ ok: false, error: 'invalid' }, 400);
  }

  const { data: live } = await admin
    .from('activation_codes')
    .select('id, code_hash')
    .eq('member_id', member.id)
    .eq('state', 'issued')
    .maybeSingle();
  if (!live) {
    await burnCompare(code);
    return json({ ok: false, error: 'invalid' }, 400);
  }

  // bcrypt.compare is constant-time against the hash; the plain comparison above uses constantTimeEqual
  // so a timing difference never distinguishes "wrong number" from "wrong code".
  if (!(await bcrypt.compare(code, live.code_hash as string))) {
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

  return json({ ok: true });
});
