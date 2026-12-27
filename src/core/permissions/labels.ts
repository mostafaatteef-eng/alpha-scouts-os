/**
 * What a permission code means, in Arabic.
 *
 * The catalogue is `module.action` (0012), so the sentence is composed from two published lists rather than written out
 * for each of the two hundred codes: one Arabic noun per module, one Arabic verbal noun per action, joined the way
 * Arabic joins them — «تعديل الأنشطة». A code the catalogue does not hold comes back as `null`, and the screen says so
 * instead of guessing.
 */

const MODULES_AR: Record<string, string> = {
  organization: 'الهيكل التنظيمي',
  members: 'الأعضاء',
  applications: 'طلبات الانضمام',
  guardians: 'أولياء الأمور',
  attendance: 'الحضور',
  activities: 'الأنشطة',
  finance: 'المالية',
  inventory: 'المخزون',
  curriculum: 'المنهج',
  progression: 'الشارات والتقدّم',
  tasks: 'المهام',
  meetings: 'الاجتماعات',
  safeguarding: 'الحماية',
  health: 'السجلات الصحية',
  consent: 'الموافقات',
  documents: 'المستندات',
  reports: 'التقارير',
  communication: 'التواصل',
  media: 'الإعلام',
  audit: 'سجل التدقيق',
  users: 'المستخدمين والأدوار',
  settings: 'الإعدادات',
  roles: 'الأدوار',
  workflow: 'مسار النشاط',
  configuration: 'الإعدادات المنشورة',
};

const ACTIONS_AR: Record<string, string> = {
  view: 'عرض',
  create: 'إنشاء',
  update: 'تعديل',
  archive: 'أرشفة',
  submit: 'تقديم',
  review: 'مراجعة',
  approve: 'اعتماد',
  reject: 'رفض',
  export: 'تصدير',
  assign: 'إسناد',
  manage: 'إدارة',
  publish: 'نشر',
  propose: 'اقتراح',
};

/** The Arabic sentence for a permission code, or `null` when the catalogue does not know it. */
export function permissionLabelAr(code: string): string | null {
  const [module, action] = code.trim().split('.');
  if (!module || !action) return null;
  const moduleAr = MODULES_AR[module];
  const actionAr = ACTIONS_AR[action];
  if (!moduleAr || !actionAr) return null;
  return `${actionAr} ${moduleAr}`;
}
