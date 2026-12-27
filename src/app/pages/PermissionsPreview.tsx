/**
 * Development harness for the permissions screen: the real component, a fixed repository.
 *
 * The screen is behind `users.view` and a session, and what it has to be judged on is the shape of a person's access —
 * roles on three different scopes, one grant and one withdrawal with their reasons, the effective list the server
 * would answer, and a trail with names in it. The fixtures below mirror that shape; none of it is live data, and the
 * production bundle contains none of it (`check-bundle.mjs` asserts the registry is absent from `dist`).
 */
import {
  setAccessRepository,
  type AccessPerson,
  type AccessRepository,
  type AuditRecord,
  type MfaStatus,
  type PersonAccess,
  type PermissionCatalogueRow,
  type RoleOption,
  type ScopeOption,
  type SessionRecord,
} from '../../core/access';
import { Permissions } from './Permissions';

const people: AccessPerson[] = [
  { userId: 'u-admin', name: 'مصطفى عاطف', isActive: true, hasAccount: true, roleCount: 1, overrideCount: 0, liveSessions: 1 },
  { userId: 'u-leader', name: 'سارة محمود', isActive: true, hasAccount: true, roleCount: 2, overrideCount: 2, liveSessions: 2 },
  { userId: 'u-finance', name: 'أحمد فتحي', isActive: true, hasAccount: true, roleCount: 1, overrideCount: 1, liveSessions: 0 },
  { userId: 'u-member', name: 'كريم عادل', isActive: true, hasAccount: false, roleCount: 0, overrideCount: 0, liveSessions: 0 },
  { userId: 'u-suspended', name: 'منة الله حسن', isActive: false, hasAccount: true, roleCount: 1, overrideCount: 0, liveSessions: 0 },
];

const permissions: PermissionCatalogueRow[] = [
  { code: 'members.view', module: 'members', description: 'Read the registry' },
  { code: 'members.update', module: 'members', description: 'Edit a member file' },
  { code: 'attendance.update', module: 'attendance', description: 'Record attendance' },
  { code: 'activities.create', module: 'activities', description: 'Create an activity' },
  { code: 'finance.view', module: 'finance', description: 'Read invoices' },
  { code: 'finance.update', module: 'finance', description: 'Record a payment' },
  { code: 'media.view', module: 'media', description: 'Read the media library' },
  { code: 'roles.view', module: 'roles', description: 'Read roles and permissions' },
  { code: 'roles.manage', module: 'roles', description: 'Change roles and permissions' },
  { code: 'users.view', module: 'users', description: 'Read the access directory' },
  { code: 'users.manage', module: 'users', description: 'Grant and withdraw access' },
  { code: 'audit.view', module: 'audit', description: 'Read the audit trail' },
];

const scopes: ScopeOption[] = [
  { type: 'organization', id: null, label: 'كل المؤسسة', parentLabel: null },
  { type: 'section', id: 's-1', label: 'مرحلة الكشافة', parentLabel: null },
  { type: 'unit', id: 'un-1', label: 'وحدة الفرسان', parentLabel: 'مرحلة الكشافة' },
  { type: 'unit', id: 'un-2', label: 'وحدة الجوالة', parentLabel: 'مرحلة الكشافة' },
];

const roles: RoleOption[] = [
  { code: 'admin', nameAr: 'مدير النظام', nameEn: 'Administrator', archived: false },
  { code: 'gsl', nameAr: 'قائد المجموعة', nameEn: 'Group scout leader', archived: false },
  { code: 'leader', nameAr: 'قائد وحدة', nameEn: 'Unit leader', archived: false },
  { code: 'finance', nameAr: 'مسؤول مالي', nameEn: 'Finance officer', archived: false },
  { code: 'member', nameAr: 'عضو', nameEn: 'Member', archived: false },
];

const leaderAccess: PersonAccess = {
  user: { id: 'u-leader', name: 'سارة محمود', isActive: true, lastSeenAt: '2026-12-27T09:15:00+02:00' },
  roles: [
    { id: 'r-1', roleCode: 'leader', roleName: 'قائد وحدة', scopeType: 'unit', scopeId: 'un-1', scopeLabel: 'وحدة الفرسان — مرحلة الكشافة', expiresOn: null, expired: false },
    { id: 'r-2', roleCode: 'gsl', roleName: 'قائد المجموعة', scopeType: 'organization', scopeId: null, scopeLabel: 'كل المؤسسة', expiresOn: '2027-03-31', expired: false },
  ],
  overrides: [
    {
      id: 'o-1', permissionCode: 'finance.view', effect: 'allow', scopeType: 'organization', scopeId: null,
      scopeLabel: 'كل المؤسسة', reason: 'مراجعة متأخرات الوحدة خلال ديسمبر', expiresAt: '2026-12-31T23:59:59+02:00', expired: false,
    },
    {
      id: 'o-2', permissionCode: 'media.create', effect: 'deny', scopeType: 'unit', scopeId: 'un-1',
      scopeLabel: 'وحدة الفرسان — مرحلة الكشافة', reason: 'سحب مؤقت بعد نشر صورة بدون موافقة', expiresAt: null, expired: false,
    },
  ],
  effective: [
    { permissionCode: 'members.view', module: 'members', source: 'role:leader', scopeType: 'unit', scopeId: 'un-1', scopeLabel: 'وحدة الفرسان — مرحلة الكشافة' },
    { permissionCode: 'members.update', module: 'members', source: 'role:leader', scopeType: 'unit', scopeId: 'un-1', scopeLabel: 'وحدة الفرسان — مرحلة الكشافة' },
    { permissionCode: 'attendance.update', module: 'attendance', source: 'role:leader', scopeType: 'unit', scopeId: 'un-1', scopeLabel: 'وحدة الفرسان — مرحلة الكشافة' },
    { permissionCode: 'activities.create', module: 'activities', source: 'role:gsl', scopeType: 'organization', scopeId: null, scopeLabel: 'كل المؤسسة' },
    { permissionCode: 'finance.view', module: 'finance', source: 'override', scopeType: 'organization', scopeId: null, scopeLabel: 'كل المؤسسة' },
    { permissionCode: 'roles.view', module: 'roles', source: 'role:gsl', scopeType: 'organization', scopeId: null, scopeLabel: 'كل المؤسسة' },
  ],
  liveSessions: 2,
  canManage: true,
  isSelf: false,
};

const audit: AuditRecord[] = [
  {
    id: 5, eventType: 'authorization.permission_withdrawn', action: 'deny', result: 'success',
    occurredAt: '2026-12-26T18:20:00+02:00', actorName: 'مصطفى عاطف', resourceType: 'permission_overrides',
    resourceId: 'o-2', reason: 'authorization.permission_withdrawn',
    summary: { permission: 'media.create', reason: 'سحب مؤقت بعد نشر صورة بدون موافقة', scope_type: 'unit' },
  },
  {
    id: 4, eventType: 'authorization.permission_granted', action: 'grant', result: 'success',
    occurredAt: '2026-12-20T10:02:00+02:00', actorName: 'مصطفى عاطف', resourceType: 'permission_overrides',
    resourceId: 'o-1', reason: 'authorization.permission_granted',
    summary: { permission: 'finance.view', reason: 'مراجعة متأخرات الوحدة خلال ديسمبر', scope_type: 'organization' },
  },
  {
    id: 3, eventType: 'authorization.role_granted', action: 'create', result: 'success',
    occurredAt: '2026-12-12T08:40:00+02:00', actorName: 'مصطفى عاطف', resourceType: 'user_roles',
    resourceId: 'r-2', reason: 'authorization.role_granted',
    summary: { role: 'gsl', reason: 'تغطية إجازة قائد المجموعة', scope_type: 'organization' },
  },
];

const sessions: SessionRecord[] = [
  {
    id: 's-1', userId: 'u-admin', userName: 'مصطفى عاطف', ip: '156.204.11.9',
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15',
    createdAt: '2026-12-27T08:02:00+02:00', lastSeenAt: '2026-12-27T12:40:00+02:00',
    expiresAt: '2026-12-27T20:02:00+02:00', revokedAt: null, revokedReason: null, revokedByName: null,
    live: true, isCurrent: true,
  },
  {
    id: 's-2', userId: 'u-leader', userName: 'سارة محمود', ip: '41.33.120.7',
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148',
    createdAt: '2026-12-27T07:11:00+02:00', lastSeenAt: '2026-12-27T11:55:00+02:00',
    expiresAt: '2026-12-27T19:11:00+02:00', revokedAt: null, revokedReason: null, revokedByName: null,
    live: true, isCurrent: false,
  },
  {
    id: 's-3', userId: 'u-leader', userName: 'سارة محمود', ip: '41.33.120.7',
    userAgent: 'Mozilla/5.0 (Linux; Android 14; SM-A546E) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36',
    createdAt: '2026-12-25T16:30:00+02:00', lastSeenAt: '2026-12-25T19:02:00+02:00',
    expiresAt: '2026-12-26T04:30:00+02:00', revokedAt: '2026-12-26T09:00:00+02:00',
    revokedReason: 'الجهاز اتسرق', revokedByName: 'مصطفى عاطف', live: false, isCurrent: false,
  },
];

const mfa: MfaStatus = { enrolled: false, confirmed: false, createdAt: null, confirmedAt: null, required: false };

const fixture: AccessRepository = {
  isConfigured: true,
  async directory() {
    return { ok: true as const, value: people };
  },
  async permissions() {
    return { ok: true as const, value: permissions };
  },
  async scopes() {
    return { ok: true as const, value: scopes };
  },
  async roles() {
    return { ok: true as const, value: roles };
  },
  async person(userId: string) {
    if (userId === 'u-admin') {
      return {
        ok: true as const,
        value: { ...leaderAccess, user: { id: 'u-admin', name: 'مصطفى عاطف', isActive: true, lastSeenAt: null }, isSelf: true },
      };
    }
    return { ok: true as const, value: { ...leaderAccess, user: { ...leaderAccess.user, id: userId } } };
  },
  async setOverride() {
    return { ok: true as const, value: leaderAccess };
  },
  async clearOverride() {
    return { ok: true as const, value: leaderAccess };
  },
  async assignRole() {
    return { ok: true as const, value: leaderAccess };
  },
  async removeRole() {
    return { ok: true as const, value: leaderAccess };
  },
  async sessions(_userId: string | null, liveOnly: boolean) {
    return { ok: true as const, value: liveOnly ? sessions.filter((row) => row.live) : sessions };
  },
  async revokeSession() {
    return { ok: true as const };
  },
  async revokeAllSessions() {
    return { ok: true as const, value: 2 };
  },
  async audit() {
    return { ok: true as const, value: audit };
  },
  async mfaStatus() {
    return { ok: true as const, value: mfa };
  },
  async mfaBegin() {
    return {
      ok: true as const,
      value: {
        secret: 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP',
        otpauthUri: 'otpauth://totp/ASOS:u-leader?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&issuer=ASOS&algorithm=SHA1&digits=6&period=30',
        digits: 6,
        period: 30,
        label: 'سارة محمود',
      },
    };
  },
  async mfaConfirm() {
    return { ok: true as const, value: { ...mfa, enrolled: true, confirmed: true, required: true } };
  },
  async mfaDisable() {
    return { ok: true as const, value: mfa };
  },
};

export function PermissionsPreview() {
  // Set here, not at module scope: the harnesses are imported together and the last import would win.
  setAccessRepository(fixture);
  return (
    <div style={{ padding: 24, minHeight: '100vh' }}>
      <Permissions initialSelection="u-leader" />
    </div>
  );
}
