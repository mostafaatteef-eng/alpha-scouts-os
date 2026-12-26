import { afterEach, describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { SupabaseMediaRepository, type MediaRow } from '../../src/core/media';
import { resetSupabaseClient, setSupabaseClient } from '../../src/core/supabase/client';

/**
 * The order of operations in publishing is the whole point: a copy that is written but not referenced, or a row
 * that is published before its file exists, both put a broken picture in front of a visitor. These tests drive
 * the repository against a fake client and read the calls it made, in order.
 */

const env = { VITE_SUPABASE_URL: 'https://example.supabase.co', VITE_SUPABASE_ANON_KEY: 'anon' } as never;

const row = (over: Partial<MediaRow> = {}): MediaRow => ({
  id: 'row-1',
  privatePath: 'photo.jpg',
  byteSize: 4096,
  storagePath: null,
  publicUrl: '',
  kind: 'image',
  titleAr: 'صورة',
  titleEn: null,
  descriptionAr: null,
  descriptionEn: null,
  altAr: 'صورة',
  altEn: null,
  displayOrder: 10,
  status: 'draft',
  consentBasis: 'organization_owner',
  consentGivenBy: 'Mostafa Atef',
  consentRecordedOn: '2026-12-26',
  publishedAt: null,
  unpublishedReason: null,
  ...over,
});

interface Calls {
  log: string[];
  client: SupabaseClient;
}

function fakeClient(
  options: { status?: number; body?: Record<string, unknown> } = {},
): Calls {
  const log: string[] = [];
  const client = {
    functions: {
      invoke: async (name: string, init: { body: Record<string, unknown> }) => {
        log.push(`invoke:${name}:${JSON.stringify(init.body)}`);
        if (options.status && options.status >= 400) {
          return { data: options.body ?? null, error: { message: 'failed', context: { status: options.status } } };
        }
        return { data: options.body ?? { ok: true }, error: null };
      },
    },
  } as unknown as SupabaseClient;
  return { log, client };
}

afterEach(() => resetSupabaseClient());

describe('publishing a picture', () => {
  it('is one call to the server-side function, not a sequence the browser runs', async () => {
    const { log, client } = fakeClient();
    setSupabaseClient(client);

    const result = await new SupabaseMediaRepository(env).publish(row());

    expect(result.ok).toBe(true);
    expect(log).toEqual(['invoke:media-publish:{"action":"publish","id":"row-1"}']);
  });

  it('does not touch storage from the browser at all', async () => {
    const { log, client } = fakeClient();
    setSupabaseClient(client);

    await new SupabaseMediaRepository(env).publish(row());

    expect(log.some((call) => call.startsWith('upload:') || call.startsWith('move:') || call.startsWith('remove:'))).toBe(false);
  });

  it('turns a refusal into something the person can read, not a raw status', async () => {
    const { client } = fakeClient({ status: 409, body: { error: 'publish_refused' } });
    setSupabaseClient(client);

    const result = await new SupabaseMediaRepository(env).publish(row());

    expect(result.ok).toBe(false);
    expect(result.ok === false && result.message).toBe('media.errors.publishCopy');
  });

  it('reports a missing original as a refusal rather than a generic failure', async () => {
    const { client } = fakeClient({ status: 409, body: { error: 'no_original' } });
    setSupabaseClient(client);

    const result = await new SupabaseMediaRepository(env).publish(row({ privatePath: null }));

    expect(result.ok).toBe(false);
    expect(result.ok === false && result.message).toBe('media.errors.noOriginal');
  });

  it('reports a permission refusal as forbidden', async () => {
    const { client } = fakeClient({ status: 403 });
    setSupabaseClient(client);

    const result = await new SupabaseMediaRepository(env).publish(row());

    expect(result.ok).toBe(false);
    expect(result.ok === false && result.reason).toBe('forbidden');
  });
});

describe('withdrawing a picture', () => {
  it('is the same call with the reason attached', async () => {
    const { log, client } = fakeClient();
    setSupabaseClient(client);

    const result = await new SupabaseMediaRepository(env).unpublish(
      row({ status: 'published', storagePath: 'published/photo.jpg' }),
      'طلب ولي أمر',
    );

    expect(result.ok).toBe(true);
    expect(log).toEqual(['invoke:media-publish:{"action":"withdraw","id":"row-1","reason":"طلب ولي أمر"}']);
  });

  it('refuses locally when the row has no recorded original', async () => {
    const { log, client } = fakeClient();
    setSupabaseClient(client);

    const result = await new SupabaseMediaRepository(env).unpublish(
      row({ status: 'published', storagePath: 'bazaar-alpha.jpg', privatePath: null }),
      'طلب ولي أمر',
    );

    expect(result.ok).toBe(false);
    expect(log).toEqual([]);
  });
});
