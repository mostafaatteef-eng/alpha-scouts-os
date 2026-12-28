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
  // The applications module was removed from the product but its codes stay in the catalogue the database holds
  // (0012), so the name is here too: a code with no sentence would print as English in an Arabic picker.
  applications: 'طلبات الانتساب',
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

/**
 * The Arabic name of a catalogue module (`members`, `finance`), or `null` for a module the list does not hold.
 *
 * The screens that group permissions by module use this so the heading is a word and not the table's own key — the
 * owner's instruction of 2026-12-28: the catalogue reads in Arabic, and the keys stay exactly as the database holds
 * them. The code itself is never translated, because it is what the server checks.
 */
export function permissionModuleAr(module: string): string | null {
  return MODULES_AR[module.trim()] ?? null;
}
