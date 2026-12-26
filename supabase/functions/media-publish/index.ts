// media-publish — publishing and withdrawing a picture, as one operation each.
//
// This used to be orchestrated by the browser: sign a URL, download the original, upload a copy, move it, then ask
// the database to publish. Every review of that found another way for it to fail halfway — a copy without a row, a
// row without a copy, a file left in a public bucket. The reason is structural: the browser cannot make a
// transaction across Storage and the database, so any sequence it runs has a state in the middle that nothing
// owns.
//
// So the sequence lives here, where both halves are reachable and a failure can be undone before the caller is
// answered:
//
//   publish   copy the original to the final public path, then publish the row; if the row is refused, delete the
//             copy that was just written. No temporary key: the copy is written straight to its final path, and
//             nothing is left behind when it fails.
//   withdraw  delete the public copy, confirm it is gone, then mark the row withdrawn; if the row update fails,
//             write the copy back from the original, which is why the original is never deleted.
//
// The caller's own token is used for every permission decision and for the database calls, so the audit trail
// names the person who did it. The service role is used only for Storage, which has no per-row permissions of its
// own to check.
//
// Deploy: supabase functions deploy media-publish
// Secrets: SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY (dashboard, never this repository)

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.121.0';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const PRIVATE_BUCKET = 'media-private';
const PUBLIC_BUCKET = 'media-public';

interface Body {
  action?: 'publish' | 'withdraw';
  id?: string;
  reason?: string;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') return json({}, 200);
  if (request.method !== 'POST') return json({ error: 'method' }, 405);

  let body: Body;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'invalid_body' }, 400);
  }

  const id = (body.id ?? '').trim();
  const action = body.action;
  if (!id || (action !== 'publish' && action !== 'withdraw')) return json({ error: 'invalid_body' }, 400);
  if (action === 'withdraw' && !(body.reason ?? '').trim()) return json({ error: 'reason_required' }, 400);

  const url = Deno.env.get('SUPABASE_URL')!;
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
  const authorization = request.headers.get('Authorization') ?? '';

  // The caller's client: every permission decision and every database call runs as them.
  const caller = createClient(url, anonKey, {
    auth: { persistSession: false },
    global: { headers: { Authorization: authorization } },
  });
  // Storage only. It has no row-level permissions to respect, and the caller's token is checked before it is used.
  const storage = createClient(url, serviceKey, { auth: { persistSession: false } });

  const allowed = await caller.rpc('media_may_publish');
  if (allowed.error || allowed.data !== true) return json({ error: 'forbidden' }, 403);

  const row = await caller
    .from('media_publications')
    .select('id, status, private_path, storage_path, byte_size, title_ar')
    .eq('id', id)
    .maybeSingle();
  if (row.error) return json({ error: 'read_failed', detail: row.error.message }, 500);
  if (!row.data) return json({ error: 'not_found' }, 404);

  const target = await caller.rpc('media_public_target', { p_id: id });
  if (target.error || typeof target.data !== 'string' || target.data === '') {
    return json({ error: 'no_target', detail: target.error?.message ?? null }, 500);
  }
  const publicPath = target.data as string;

  if (action === 'publish') {
    if (!row.data.private_path) return json({ error: 'no_original' }, 409);

    const original = await storage.storage.from(PRIVATE_BUCKET).download(row.data.private_path);
    if (original.error || !original.data) {
      return json({ error: 'original_unreadable', detail: original.error?.message ?? null }, 500);
    }
    const bytes = await original.data.arrayBuffer();
    // The object's own type, not a guess: a PNG served as image/jpeg is a broken picture in some browsers and a
    // wrong Content-Type for everyone else.
    const contentType = original.data.type || 'application/octet-stream';

    // Written straight to the final path: there is no temporary key, so there is no half-written file in a public
    // bucket to clean up afterwards.
    const written = await storage.storage
      .from(PUBLIC_BUCKET)
      .upload(publicPath, bytes, { contentType, upsert: true });
    if (written.error) return json({ error: 'copy_failed', detail: written.error.message }, 500);

    const published = await caller.rpc('publish_media', { p_id: id });
    if (published.error) {
      // The copy exists and the row does not: take it back out, so the state is what it was before the call.
      const undone = await storage.storage.from(PUBLIC_BUCKET).remove([publicPath]);
      if (undone.error) {
        // It would not go. A public file with nothing pointing at it is a state someone has to clear, so it is
        // recorded and the answer says so — a generic failure here would hide a public object.
        const recorded = await caller.rpc('record_media_orphan', {
          p_path: publicPath,
          p_reason: `publish refused: ${published.error.message}`,
        });
        return json(
          {
            error: 'copy_left_behind',
            detail: publicPath,
            recorded: !recorded.error,
            code: published.error.code ?? null,
          },
          500,
        );
      }
      return json({ error: 'publish_refused', code: published.error.code ?? null, detail: published.error.message, rolled_back: true }, 409);
    }

    return json({ ok: true, action, public_path: publicPath });
  }

  // withdraw: the file goes first, and the row is marked only once it is really gone.
  if (!row.data.private_path) return json({ error: 'no_original' }, 409);
  const currentPublic = (row.data.storage_path as string | null) ?? publicPath;
  const removed = await storage.storage.from(PUBLIC_BUCKET).remove([currentPublic]);
  if (removed.error) return json({ error: 'remove_failed', detail: removed.error.message }, 500);

  const stillThere = await caller.rpc('media_public_copy_exists', { p_path: currentPublic });
  if (stillThere.data === true) return json({ error: 'copy_still_there' }, 500);

  const withdrawn = await caller.rpc('unpublish_media', { p_id: id, p_reason: body.reason!.trim() });
  if (withdrawn.error) {
    // The row is still published but its file is gone. Put the file back from the original — the original is kept
    // for exactly this reason — so the page and the row agree again.
    const restore = await storage.storage.from(PRIVATE_BUCKET).download(row.data.private_path);
    let restored = false;
    if (!restore.error && restore.data) {
      const back = await storage.storage
        .from(PUBLIC_BUCKET)
        .upload(currentPublic, await restore.data.arrayBuffer(), {
          contentType: restore.data.type || 'application/octet-stream',
          upsert: true,
        });
      restored = !back.error;
    }
    return json({ error: 'withdraw_refused', detail: withdrawn.error.message, restored }, 409);
  }

  return json({ ok: true, action, removed: currentPublic });
});
