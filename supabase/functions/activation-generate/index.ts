// activation-generate — issuing codes. Staff only.
//
// verify_jwt: ENABLED. The platform refuses a caller with no session before this code runs, and the
// permission check inside `issue_activation_code` is the second layer. This function hands out codes
// that become accounts, so it is the last place that should depend on a single condition.
//
// Contract
//   POST /functions/v1/activation-generate
//     in : { members: string[], valid_days?: number (1..30, default 7), delivery?: "printed_slip" }
//     out: { ok: true, codes: [{ member_id, code, expires_at }] }
//     err: { ok: false, error: "unauthorized" | "members must be 1 to 200 ids" | "issue_failed", ... }
//   The codes exist in this response and nowhere else: not stored, not logged. Calling again issues
//   new codes and revokes the previous ones — that is the "new code" control.
//
// Secrets: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (platform-provided).

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { generateCode, hashCode } from '../_shared/activation.ts';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ ok: false, error: 'method' }, 405);

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
  });

  const token = req.headers.get('Authorization')?.replace('Bearer ', '') ?? '';
  if (!token) return json({ ok: false, error: 'unauthorized' }, 401);
  const { data: caller, error: callerError } = await admin.auth.getUser(token);
  if (callerError || !caller.user) return json({ ok: false, error: 'unauthorized' }, 401);

  // The service-role client above is used for exactly one thing: resolving the caller's identity. Every
  // database call below runs as the caller, because `issue_activation_code` decides with
  // `app.current_user_id()` and the service role has no `sub` — it would be refused, correctly.
  const asCaller = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    auth: { persistSession: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });

  let payload: Record<string, unknown>;
  try {
    payload = await req.json();
  } catch {
    return json({ ok: false, error: 'bad_request' }, 400);
  }

  const members = Array.isArray(payload.members) ? (payload.members as string[]).filter(Boolean) : [];
  if (members.length === 0 || members.length > 200) {
    return json({ ok: false, error: 'members must be 1 to 200 ids' }, 400);
  }
  const validDays = typeof payload.valid_days === 'number' ? payload.valid_days : 7;
  const delivery = typeof payload.delivery === 'string' ? payload.delivery : 'printed_slip';

  const codes: { member_id: string; code: string; expires_at: string }[] = [];
  for (const memberId of members) {
    const code = generateCode();
    const hash = await hashCode(code);
    const { data, error } = await asCaller.rpc('issue_activation_code', {
      p_member: memberId,
      p_code_hash: hash,
      p_delivery: delivery,
      p_valid_days: validDays,
    });
    if (error) {
      // detailed for a staff call: the operator needs to know which member and why. No code echoed.
      return json({ ok: false, error: 'issue_failed', member_id: memberId, detail: error.message }, 400);
    }
    const row = Array.isArray(data) ? data[0] : data;
    codes.push({ member_id: memberId, code, expires_at: row?.expires_at ?? '' });
  }
  return json({ ok: true, codes });
});
