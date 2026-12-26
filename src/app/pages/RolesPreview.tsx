/**
 * Development harness for the roles screen: the real component, a fixed repository.
 *
 * The screen is behind a session and `roles.manage`, and its whole point is what it shows about the consequences of
 * a change. The roles and counts below mirror the shape of the real organisation (a group scout leader with a wide
 * set, unit leaders with a narrow one, an administrator carrying authority), so a screenshot shows the layout and
 * the states rather than an empty table. It is a harness, not live data.
 */
import { setRolesRepository, type PermissionRow, type RoleImpact, type RoleRow, type RolesRepository } from '../../core/roles';
import { Roles } from './Roles';

const roles: RoleRow[] = [
  {
    code: 'admin', nameAr: 'مدير النظام', nameEn: 'Administrator',
    descriptionAr: 'كل الصلاحيات، بما فيها تغيير التخويل نفسه', descriptionEn: 'Every permission, including authority itself',
    sortOrder: 10, sectionId: null, sectionNameAr: null, isSystem: true, archived: false,
    permissionCount: 8, holderCount: 1,
  },
  {
    code: 'gsl', nameAr: 'قائد المجموعة', nameEn: 'Group scout leader',
    descriptionAr: 'يقود المجموعة كلها ويشرف على الوحدات', descriptionEn: 'Leads the group and oversees every unit',
    sortOrder: 20, sectionId: null, sectionNameAr: null, isSystem: true, archived: false,
    permissionCount: 5, holderCount: 2,
  },
  {
    code: 'unit_leader', nameAr: 'قائد وحدة', nameEn: 'Unit leader',
    descriptionAr: 'يدير وحدته وأعضائها', descriptionEn: 'Runs their unit and its members',
    sortOrder: 30, sectionId: 's-1', sectionNameAr: 'مرحلة الكشافة', isSystem: true, archived: false,
    permissionCount: 8, holderCount: 6,
  },
  {
    code: 'activity_lead', nameAr: 'مسؤول أنشطة', nameEn: 'Activity lead',
    descriptionAr: 'ينشئ الأنشطة ويقترحها', descriptionEn: 'Creates and proposes activities',
    sortOrder: 40, sectionId: null, sectionNameAr: null, isSystem: false, archived: false,
    permissionCount: 3, holderCount: 3,
  },
  {
    code: 'media_editor', nameAr: 'محرر ميديا', nameEn: 'Media editor',
    descriptionAr: 'اترشف بعد ما اتقفلت الصلاحية', descriptionEn: 'Archived after the permission was withdrawn',
    sortOrder: 50, sectionId: null, sectionNameAr: null, isSystem: false, archived: true,
    permissionCount: 1, holderCount: 0,
  },
];

const permissions: PermissionRow[] = [
  { code: 'members.view', module: 'members', description: 'Read the registry' },
  { code: 'members.create', module: 'members', description: 'Add a member' },
  { code: 'activities.create', module: 'activities', description: 'Create an activity' },
  { code: 'activities.update', module: 'activities', description: 'Edit a draft activity' },
  { code: 'media.create', module: 'media', description: 'Upload media' },
  { code: 'media.approve', module: 'media', description: 'Approve and publish media' },
  { code: 'roles.view', module: 'roles', description: 'Read roles and permissions' },
  { code: 'roles.manage', module: 'roles', description: 'Change roles and permissions' },
];

const impacts: Record<string, RoleImpact> = {
  admin: {
    code: 'admin', nameAr: 'مدير النظام', isSystem: true, archived: false, permissions: 8,
    permissionCodes: permissions.map((p) => p.code), activeAssignments: 1, totalAssignments: 1,
    holders: [{ id: 'u-1', name: 'Mostafa Atef', expiresOn: null }], raciTasks: 0, coveringRoles: [],
    canManageRoles: true,
  },
  gsl: {
    code: 'gsl', nameAr: 'قائد المجموعة', isSystem: true, archived: false, permissions: 5,
    permissionCodes: ['members.view', 'members.create', 'activities.create', 'activities.update', 'media.create'],
    activeAssignments: 2, totalAssignments: 2,
    holders: [
      { id: 'u-2', name: 'سارة محمود', expiresOn: null },
      { id: 'u-3', name: 'أحمد فتحي', expiresOn: '2027-06-30' },
    ],
    raciTasks: 12, coveringRoles: ['admin'], canManageRoles: false,
  },
  unit_leader: {
    code: 'unit_leader', nameAr: 'قائد وحدة', isSystem: true, archived: false, permissions: 8,
    permissionCodes: ['members.view', 'activities.create'],
    activeAssignments: 6, totalAssignments: 7,
    holders: [
      { id: 'u-4', name: 'منة الله حسن', expiresOn: null },
      { id: 'u-5', name: 'كريم عادل', expiresOn: null },
    ],
    raciTasks: 4, coveringRoles: ['admin', 'gsl'], canManageRoles: false,
  },
  activity_lead: {
    code: 'activity_lead', nameAr: 'مسؤول أنشطة', isSystem: false, archived: false, permissions: 3,
    permissionCodes: ['members.view', 'activities.create', 'activities.update'],
    activeAssignments: 3, totalAssignments: 4,
    holders: [
      { id: 'u-6', name: 'ياسمين طارق', expiresOn: null },
      { id: 'u-7', name: 'حسام الدين', expiresOn: null },
      { id: 'u-8', name: 'نور خالد', expiresOn: '2027-03-31' },
    ],
    raciTasks: 2, coveringRoles: ['admin', 'gsl'], canManageRoles: false,
  },
  media_editor: {
    code: 'media_editor', nameAr: 'محرر ميديا', isSystem: false, archived: true, permissions: 1,
    permissionCodes: ['media.create'], activeAssignments: 0, totalAssignments: 0, holders: [], raciTasks: 0,
    coveringRoles: ['admin'], canManageRoles: false,
  },
};

const fixture: RolesRepository = {
  isConfigured: true,
  async list() {
    return { ok: true as const, roles };
  },
  async permissions() {
    return { ok: true as const, permissions };
  },
  async impact(code: string) {
    return { ok: true as const, impact: impacts[code] ?? impacts.activity_lead };
  },
  async save(input) {
    const base = impacts[input.code] ?? impacts.activity_lead;
    return {
      ok: true as const,
      impact: { ...base, permissions: input.permissionCodes.length, permissionCodes: input.permissionCodes },
    };
  },
  async archive() {
    return { ok: true as const };
  },
  async explain() {
    return {
      ok: true as const,
      explanation: {
        allowed: false,
        permission: 'roles.manage',
        decidedBy: 'nothing grants this permission',
        roleGrants: [],
        overrides: [],
        delegations: [],
      },
    };
  },
};

export function RolesPreview() {
  // Set here, not at module scope: the harnesses are imported together and the last import would win.
  setRolesRepository(fixture);
  return (
    <div style={{ padding: 24, minHeight: '100vh' }}>
      <Roles />
    </div>
  );
}
