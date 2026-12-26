import { afterEach, describe, expect, it } from 'vitest';
import { setSupabaseClient } from '../../src/core/supabase/client';
import {
  SupabaseRolesRepository,
  UnconfiguredRolesRepository,
  getRolesRepository,
  setRolesRepository,
  type RolesRepository,
} from '../../src/core/roles';
import type { AuthEnv } from '../../src/core/auth/env';

/**
 * The repository half of the roles screen: which call it makes, and what a refusal becomes.
 *
 * The rules themselves — the last holder, the person's own ability, a role people hold — are enforced by the
 * database and are tested there (`db/scripts/verify-schema.mjs`, the 0049 block). This file checks the part that
 * only exists in TypeScript: the call shape, the row mapping, and that a refusal is reported as a refusal instead of
 * being retyped as a generic error.
 */

const env: AuthEnv = { VITE_SUPABASE_URL: 'https://example.supabase.co', VITE_SUPABASE_ANON_KEY: 'anon' };

type Reply = { data?: unknown; error?: { code?: string; message?: string } | null };

/** A client that answers `rpc` from a table, and records what it was asked. */
function fakeClient(replies: Record<string, Reply>, signedIn = true) {
  const calls: { fn: string; args?: Record<string, unknown> }[] = [];
  const client = {
    auth: { getSession: async () => ({ data: { session: signedIn ? { access_token: 't' } : null } }) },
    rpc: async (fn: string, args?: Record<string, unknown>) => {
      calls.push({ fn, args });
      const reply = replies[fn] ?? { data: null, error: null };
      return { data: reply.data ?? null, error: reply.error ?? null };
    },
  };
  setSupabaseClient(client as never);
  return calls;
}

afterEach(() => {
  setSupabaseClient(null);
  setRolesRepository(null);
});

describe('roles repository', () => {
  it('reads the list from the one call the server exposes', async () => {
    const calls = fakeClient({
      list_roles: {
        data: [
          {
            code: 'gsl',
            name_ar: 'قائد المجموعة',
            name_en: 'Group scout leader',
            description_ar: null,
            description_en: null,
            sort_order: 20,
            section_id: null,
            section_name_ar: null,
            is_system: true,
            archived: false,
            permission_count: 45,
            holder_count: 2,
          },
        ],
      },
    });
    const result = await new SupabaseRolesRepository(env).list();
    expect(calls.map((c) => c.fn)).toEqual(['list_roles']);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.roles[0]).toMatchObject({ code: 'gsl', nameEn: 'Group scout leader', isSystem: true, holderCount: 2 });
  });

  it('turns the impact into the shape the panel draws, including who holds the role', async () => {
    fakeClient({
      role_impact: {
        data: {
          code: 'gsl',
          name_ar: 'قائد المجموعة',
          is_system: true,
          archived: false,
          permissions: 2,
          permission_codes: ['members.view', 'activities.create'],
          active_assignments: 1,
          total_assignments: 1,
          holders: [{ id: 'u-2', name: 'سارة محمود', expires_on: null }],
          raci_tasks: 12,
          covering_roles: ['admin'],
          can_manage_roles: false,
        },
      },
    });
    const result = await new SupabaseRolesRepository(env).impact('gsl');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.impact.holders[0].name).toBe('سارة محمود');
    expect(result.impact.coveringRoles).toEqual(['admin']);
    expect(result.impact.canManageRoles).toBe(false);
  });

  it('sends the whole permission set with the save, in one call', async () => {
    const calls = fakeClient({ save_role: { data: { code: 'unit_editor', permissions: 2 } } });
    const result = await new SupabaseRolesRepository(env).save({
      code: 'unit_editor',
      nameAr: 'محرر وحدة',
      nameEn: 'Unit editor',
      descriptionAr: null,
      descriptionEn: null,
      sortOrder: 20,
      sectionId: null,
      permissionCodes: ['members.view', 'activities.create'],
    });
    expect(result.ok).toBe(true);
    expect(calls).toHaveLength(1);
    expect(calls[0].args?.p_permission_codes).toEqual(['members.view', 'activities.create']);
  });

  it('reports the database refusal as locked, not as a generic failure', async () => {
    // 42501 is the server saying "this would take away the ability to manage roles". The screen must not turn that
    // into "something went wrong": the person needs to know the database refused it, and why.
    fakeClient({ save_role: { error: { code: '42501', message: 'this change would remove your own ability' } } });
    const result = await new SupabaseRolesRepository(env).save({
      code: 'admin', nameAr: 'x', nameEn: 'x', descriptionAr: null, descriptionEn: null,
      sortOrder: 1, sectionId: null, permissionCodes: [],
    });
    expect(result).toMatchObject({ ok: false, reason: 'locked', message: 'roles.errors.locked' });
  });

  it('reports a role people hold as held, so the screen can ask before forcing', async () => {
    fakeClient({ archive_role: { error: { code: '22023', message: 'this role is held by 6 people right now' } } });
    const result = await new SupabaseRolesRepository(env).archive('unit_leader', false);
    expect(result).toMatchObject({ ok: false, reason: 'held', message: 'roles.errors.held' });
  });

  it('keeps the server message when the refusal is not one of the two known ones', async () => {
    fakeClient({ save_role: { error: { code: '23505', message: 'duplicate key value violates unique constraint' } } });
    const result = await new SupabaseRolesRepository(env).save({
      code: 'admin', nameAr: 'x', nameEn: 'x', descriptionAr: null, descriptionEn: null,
      sortOrder: 1, sectionId: null, permissionCodes: [],
    });
    expect(result).toMatchObject({ ok: false, reason: 'error' });
    if (result.ok) return;
    expect(result.message).toContain('duplicate key');
  });

  it('reads nothing at all when there is no session', async () => {
    const calls = fakeClient({}, false);
    const result = await new SupabaseRolesRepository(env).list();
    expect(result).toMatchObject({ ok: false, reason: 'no_session' });
    expect(calls).toHaveLength(0);
  });

  it('says the build has no database instead of pretending the list is empty', async () => {
    const repository = new UnconfiguredRolesRepository();
    expect(repository.isConfigured).toBe(false);
    expect(await repository.list()).toMatchObject({ ok: false, reason: 'not_configured' });
    expect(await repository.permissions()).toMatchObject({ ok: false, reason: 'not_configured' });
  });

  it('can be replaced, which is how the development harness shows the screen without a database', () => {
    const stub: RolesRepository = {
      isConfigured: true,
      list: async () => ({ ok: true, roles: [] }),
      permissions: async () => ({ ok: true, permissions: [] }),
      impact: async () => ({ ok: false, reason: 'error', messageKey: 'roles.states.error' }),
      save: async () => ({ ok: false, reason: 'error', message: 'roles.errors.error' }),
      archive: async () => ({ ok: true }),
      explain: async () => ({ ok: false, reason: 'error', messageKey: 'roles.states.error' }),
    };
    setRolesRepository(stub);
    expect(getRolesRepository()).toBe(stub);
  });
});
