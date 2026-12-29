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
import { constantTimeEqual, isWellFormed, normaliseCode, placeholderHash, verifyCode } from '../_shared/activation.ts';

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
