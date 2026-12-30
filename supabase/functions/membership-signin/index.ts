// membership-signin — server-side membership-number sign-in.
//
// The browser must never be able to ask "does membership number X exist?".
// The number is resolved here with the service role, and every credential failure returns
// the same 401 with the same body. A 500 from this function means the infrastructure is
// broken, never that someone typed the wrong password: otherwise every failed attempt looks
// like an outage and a real outage hides among them.
//
// PostgREST exposes only the `public` schema, and widening that exposure to `app` would hand the
// whole helper surface to every client. Migration 0019 therefore publishes two narrow wrappers in
// `public`, executable by service_role alone; this function calls those.
//
// Deploy: supabase functions deploy membership-signin
// Required secrets (set in the Supabase dashboard, never in this repository):
//   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_ANON_KEY

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.121.0';
import { clientAddress } from '../_shared/request-address.ts';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const GENERIC = { error: 'invalid_credentials' };

Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') return json({}, 200);
  if (request.method !== 'POST') return json(GENERIC, 405);

  let body: { membershipNumber?: string; password?: string };
  try {
    body = await request.json();
  } catch {
    return json(GENERIC, 401);
  }

  const membershipNumber = (body.membershipNumber ?? '').trim();
  const password = body.password ?? '';
  // A malformed request is indistinguishable from wrong credentials to the caller.
  if (membershipNumber.length < 3 || password.length < 8) return json(GENERIC, 401);

  const url = Deno.env.get('SUPABASE_URL')!;
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
  // The address the edge recorded, never the first entry of a header the caller wrote: see _shared/request-address.ts.
  const ip = clientAddress(request);

  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });

  // 1. Rate limit and resolve server-side. Null for an unknown number, a
  //    suspended account and an exhausted attempt budget alike.
  const { data: resolved, error: resolveError } = await admin.rpc('resolve_membership_login', {
    p_code: membershipNumber,
    p_ip: ip,
  });
  if (resolveError) {
    // Not a credential problem: the resolution itself failed. Log it here, and tell the
    // caller only that the server failed, so no attempt reveals why it failed.
    console.error('membership-signin: resolve failed', resolveError.message);
    return json({ error: 'server_error' }, 500);
  }

  const userId = resolved as string | null;

  // 1b. Not a membership number: the same field accepts the login code an administrator generated for a staff
  //     account (0171). It is resolved with the service role exactly like a membership number, so the browser still
  //     cannot ask whether a code exists, and a wrong code is answered with the same generic 401.
  //     `app.resolve_code_login` records its own attempt (succeeded or not), so the unknown-code branch must not
  //     record a second one: two rows per typo would spend a legitimate user's attempt budget twice as fast.
  let email: string | null = null;
  if (!userId) {
    const { data: codeEmail, error: codeError } = await admin.rpc('resolve_code_login', {
      p_code: membershipNumber,
      p_ip: ip,
    });
    if (codeError) {
      console.error('membership-signin: code resolve failed', codeError.message);
      return json({ error: 'server_error' }, 500);
    }
    if (!codeEmail) return json(GENERIC, 401);
    email = codeEmail as string;
  }

  // 2. The password is verified by GoTrue; this function never sees a hash.
  if (userId) {
    const { data: userData, error: userError } = await admin.auth.admin.getUserById(userId);
    email = userData?.user?.email ?? null;
    if (userError || !email) {
      await admin.rpc('record_login_attempt', {
        p_identifier: membershipNumber,
        p_ip: ip,
        p_succeeded: false,
      });
      return json(GENERIC, 401);
    }
  }

  const tokenResponse = await fetch(`${url}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: anonKey },
    body: JSON.stringify({ email, password }),
  });

  if (!tokenResponse.ok) {
    await admin.rpc('record_login_attempt', {
      p_identifier: membershipNumber,
      p_ip: ip,
      p_succeeded: false,
    });
    return json(GENERIC, 401);
  }

  const session = (await tokenResponse.json()) as { access_token: string; refresh_token: string };
  await admin.rpc('record_login_attempt', {
    p_identifier: membershipNumber,
    p_ip: ip,
    p_succeeded: true,
  });

  return json({ access_token: session.access_token, refresh_token: session.refresh_token }, 200);
});

function json(payload: unknown, status: number): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json' },
  });
}
