import { describe, expect, it } from 'vitest';
import { permissionSetFrom, type PermissionGrant } from '../../src/core/permissions';

const unit = 'u-1';
const other = 'u-2';
const section = 's-1';

const grants: PermissionGrant[] = [
  { code: 'organization.assign', type: 'unit', id: unit, source: 'appointment' },
  { code: 'members.view', type: 'organization', id: null, source: 'role' },
  { code: 'attendance.update', type: 'section', id: section, source: 'role' },
  { code: 'activities.update', type: 'activity', id: 'a-1', source: 'override' },
];

const permissions = permissionSetFrom(grants);

describe('scoped permissions', () => {
  it('answers the real question: this permission on this node', () => {
    expect(permissions.can('organization.assign', { type: 'unit', id: unit })).toBe(true);
    expect(permissions.can('organization.assign', { type: 'unit', id: other })).toBe(false);
    expect(permissions.can('organization.assign', { type: 'section', id: unit })).toBe(false);
  });

  it('treats an organisation grant as covering every node inside it', () => {
    expect(permissions.can('members.view', { type: 'unit', id: other })).toBe(true);
    expect(permissions.can('members.view', { type: 'section', id: section })).toBe(true);
  });

  it('refuses a scoped question when the grant is on a different kind of scope', () => {
    expect(permissions.can('attendance.update', { type: 'unit', id: section })).toBe(false);
    expect(permissions.can('attendance.update', { type: 'section', id: section })).toBe(true);
  });

  it('never answers "yes" to a question that named no scope', () => {
    // A flat check dressed as a scoped one is how the appointment hole opened; the explicit
    // "anywhere" question is the only one that may be answered without a node.
    expect(permissions.can('organization.assign')).toBe(false);
    expect(permissions.canAnywhere('organization.assign')).toBe(true);
    expect(permissions.canAnywhere('finance.manage')).toBe(false);
  });

  it('reports the scopes a permission applies to, narrowest first', () => {
    const mixed = permissionSetFrom([
      { code: 'members.update', type: 'unit', id: unit, source: 'role' },
      { code: 'members.update', type: 'organization', id: null, source: 'override' },
    ]);
    expect(mixed.scopeFor('members.update')).toEqual([
      { type: 'organization', id: null },
      { type: 'unit', id: unit },
    ]);
    expect(mixed.scopeFor('finance.manage')).toEqual([]);
  });

  it('holds no permissions when the database returned none', () => {
    const empty = permissionSetFrom([]);
    expect(empty.canAnywhere('members.view')).toBe(false);
    expect(empty.can('members.view', { type: 'organization', id: null })).toBe(false);
  });
});

describe('scope type validation', () => {
  const grants: PermissionGrant[] = [{ code: 'members.view', type: 'unit', id: 'x', source: 'role' }];

  it('refuses a type this build does not know, before comparing any id', () => {
    const permissions = permissionSetFrom(grants);
    // Same id, different kind of node: comparing ids alone would let one through.
    expect(permissions.can('members.view', { type: 'unit', id: 'x' })).toBe(true);
    expect(permissions.can('members.view', { type: 'patrol', id: 'x' })).toBe(false);
  });

  it('takes the known types from a source, so the reference table can replace the constant', () => {
    const patrolGrant: PermissionGrant[] = [{ code: 'members.view', type: 'patrol', id: 'x', source: 'role' }];
    // The same grant, judged by two sources: unknown types are refused, declared ones are compared.
    expect(permissionSetFrom(patrolGrant).can('members.view', { type: 'patrol', id: 'x' })).toBe(false);
    expect(
      permissionSetFrom(patrolGrant, { isKnown: (type) => type === 'unit' || type === 'patrol' })
        .can('members.view', { type: 'patrol', id: 'x' }),
    ).toBe(true);
  });
});
