import { lazy, type ComponentType, type LazyExoticComponent } from 'react';

/**
 * The development preview registry.
 *
 * Every screen that needs data to be judged is reviewed from one route, over fixed fixtures and with no backend:
 * `/dev/preview/<key>` at 390 and at 1440. The reason this exists is a defect that shipped: the register's save
 * button was measured, present in the DOM, inside the viewport — and hidden under the shell's own bottom bar. It was
 * only visible by looking at the screen, and the screen could not be looked at without a database and a session.
 *
 * Two rules keep it honest:
 *  * this module is imported only from a route registered under `import.meta.env.DEV`, so a production build has no
 *    copy of it (the sentinel below is asserted absent from `dist` by `scripts/check-bundle.mjs`);
 *  * every `*Preview.tsx` page in `src/app/pages` must appear here, and a test fails when one does not.
 *
 * The sentinel is a string no production code contains, so the bundle check can look for it by name.
 */
export const PREVIEW_SENTINEL = 'asos-dev-preview-only';

export interface PreviewEntry {
  /** The path segment: `/dev/preview/<key>`. */
  key: string;
  /** What the screen is, in the language the product is reviewed in. */
  label: string;
  /** The file the fixture lives in, so a missing entry can be named. */
  source: string;
  component: LazyExoticComponent<ComponentType>;
}

const entry = (key: string, label: string, source: string, load: () => Promise<{ default: ComponentType }>): PreviewEntry => ({
  key,
  label,
  source,
  component: lazy(load),
});

export const PREVIEWS: PreviewEntry[] = [
  entry('member-files', 'مستندات الأعضاء', 'MemberFilesPreview', () => import('../pages/MemberFilesPreview').then((m) => ({ default: m.MemberFilesPreview }))),
  entry('admissions', 'طلبات الالتحاق', 'AdmissionQueuePreview', () => import('../pages/AdmissionQueuePreview').then((m) => ({ default: m.AdmissionQueuePreview }))),
  entry('admission-form', 'تقديم جديد', 'AdmissionFormPreview', () => import('../pages/AdmissionFormPreview').then((m) => ({ default: m.AdmissionFormPreview }))),
  entry('admission-detail', 'طلب التحاق', 'AdmissionDetailPreview', () => import('../pages/AdmissionDetailPreview').then((m) => ({ default: m.AdmissionDetailPreview }))),
  entry('public', 'الصفحة العامة', 'PublicPreview', () => import('../pages/PublicPreview').then((m) => ({ default: m.PublicPreview }))),
  entry('messages', 'الرسائل', 'MessagesPreview', () => import('../pages/MessagesPreview').then((m) => ({ default: m.MessagesPreview }))),
  entry('message-thread', 'محادثة', 'MessageThreadPreview', () => import('../pages/MessageThreadPreview').then((m) => ({ default: m.MessageThreadPreview }))),
  entry('dashboard', 'لوحة المتابعة', 'DashboardPreview', () => import('../pages/DashboardPreview').then((m) => ({ default: m.DashboardPreview }))),
  entry('reports', 'التقارير', 'ReportsPreview', () => import('../pages/ReportsPreview').then((m) => ({ default: m.ReportsPreview }))),
  entry('members', 'سجل الأعضاء', 'MembersPreview', () => import('../pages/MembersPreview').then((m) => ({ default: m.MembersPreview }))),
  entry('planning', 'التوزيع والتعيينات', 'PlanningPreview', () => import('../pages/PlanningPreview').then((m) => ({ default: m.PlanningPreview }))),
  entry('distribution', 'توزيع الأعضاء', 'UnitDistributionPreview', () => import('../pages/UnitDistributionPreview').then((m) => ({ default: m.UnitDistributionPreview }))),
  entry('organization', 'الهيكل التنظيمي', 'OrganizationPreview', () => import('../pages/OrganizationPreview').then((m) => ({ default: m.OrganizationPreview }))),
  entry('guardians', 'أولياء الأمور', 'GuardiansPreview', () => import('../pages/GuardiansPreview').then((m) => ({ default: m.GuardiansPreview }))),
  entry('appointments', 'التعيينات', 'AppointmentsPreview', () => import('../pages/AppointmentsPreview').then((m) => ({ default: m.AppointmentsPreview }))),
  entry('activation', 'أكواد التفعيل', 'ActivationCodesPreview', () => import('../pages/ActivationCodesPreview').then((m) => ({ default: m.ActivationCodesPreview }))),
  entry('activate', 'تفعيل حساب', 'ActivatePreview', () => import('../pages/ActivatePreview').then((m) => ({ default: m.ActivatePreview }))),
  entry('media', 'الميديا', 'MediaPreview', () => import('../pages/MediaPreview').then((m) => ({ default: m.MediaPreview }))),
  entry('activities', 'الأنشطة', 'ActivitiesPreview', () => import('../pages/ActivitiesPreview').then((m) => ({ default: m.ActivitiesPreview }))),
  entry('activity-cancel', 'إلغاء نشاط', 'ActivityCancelPreview', () => import('../pages/ActivityCancelPreview').then((m) => ({ default: m.ActivityCancelPreview }))),
  entry('activity-form', 'نموذج النشاط', 'ActivityFormPreview', () => import('../pages/ActivityFormPreview').then((m) => ({ default: m.ActivityFormPreview }))),
  entry('configuration', 'الإعداد', 'ConfigurationPreview', () => import('../pages/ConfigurationPreview').then((m) => ({ default: m.ConfigurationPreview }))),
  entry('contact-requests', 'رسائل الموقع', 'ContactRequestsPreview', () => import('../pages/ContactRequestsPreview').then((m) => ({ default: m.ContactRequestsPreview }))),
  entry('activity-fields', 'حقول النشاط', 'ActivityFieldsPreview', () => import('../pages/ActivityFieldsPreview').then((m) => ({ default: m.ActivityFieldsPreview }))),
  entry('workflow', 'مسار النشاط', 'WorkflowPreview', () => import('../pages/WorkflowPreview').then((m) => ({ default: m.WorkflowPreview }))),
  entry('roles', 'الأدوار', 'RolesPreview', () => import('../pages/RolesPreview').then((m) => ({ default: m.RolesPreview }))),
  entry('permissions', 'الصلاحيات والجلسات', 'PermissionsPreview', () => import('../pages/PermissionsPreview').then((m) => ({ default: m.PermissionsPreview }))),
  entry('centre', 'مركز القائد', 'LeaderCentrePreview', () => import('../pages/LeaderCentrePreview').then((m) => ({ default: m.LeaderCentrePreview }))),
  entry('member-add', 'إضافة أعضاء', 'MemberAddPreview', () => import('../pages/MemberAddPreview').then((m) => ({ default: m.MemberAddPreview }))),
  entry('import', 'استيراد أعضاء', 'MemberImportPreview', () => import('../pages/MemberImportPreview').then((m) => ({ default: m.MemberImportPreview }))),
  entry('admin-attendance', 'كشف الحضور في الإدارة', 'AdminAttendancePreview', () => import('../pages/AdminAttendancePreview').then((m) => ({ default: m.AdminAttendancePreview }))),
  entry('register', 'كشف الحضور', 'MeetingRegisterPreview', () => import('../pages/MeetingRegisterPreview').then((m) => ({ default: m.MeetingRegisterPreview }))),
  entry('meetings', 'الاجتماعات', 'MeetingsPreview', () => import('../pages/MeetingsPreview').then((m) => ({ default: m.MeetingsPreview }))),
  entry('meeting-dossier', 'الاجتماع مفتوح', 'MeetingDossierPreview', () => import('../pages/MeetingDossierPreview').then((m) => ({ default: m.MeetingDossierPreview }))),
  entry('meeting-preparation', 'تحضير الاجتماع', 'MeetingPreparationPreview', () => import('../pages/MeetingPreparationPreview').then((m) => ({ default: m.MeetingPreparationPreview }))),
  entry('patrols', 'الطلائع', 'PatrolsPreview', () => import('../pages/PatrolsPreview').then((m) => ({ default: m.PatrolsPreview }))),
  entry('patrol-detail', 'الطليعة مفتوحة', 'PatrolDetailPreview', () => import('../pages/PatrolDetailPreview').then((m) => ({ default: m.PatrolDetailPreview }))),
  entry('patrol-roll-call', 'كشف الطليعة', 'PatrolRollCallPreview', () => import('../pages/PatrolRollCallPreview').then((m) => ({ default: m.PatrolRollCallPreview }))),
  entry('patrol-roll-call-none', 'كشف الطليعة — مش قائد', 'PatrolRollCallNonePreview', () => import('../pages/PatrolRollCallNonePreview').then((m) => ({ default: m.PatrolRollCallNonePreview }))),
  entry('leader-plans', 'خطة القائد', 'LeaderPlansPreview', () => import('../pages/LeaderPlansPreview').then((m) => ({ default: m.LeaderPlansPreview }))),
  entry('parent-attendance', 'حضور الأبناء', 'ParentAttendancePreview', () => import('../pages/ParentAttendancePreview').then((m) => ({ default: m.ParentAttendancePreview }))),
  entry('parent-progress', 'شارات وتقييمات الأبناء', 'ParentProgressPreview', () => import('../pages/ParentProgressPreview').then((m) => ({ default: m.ParentProgressPreview }))),
  entry('register-offline', 'كشف مستني يتزامن', 'MeetingRegisterOfflinePreview', () => import('../pages/MeetingRegisterOfflinePreview').then((m) => ({ default: m.MeetingRegisterOfflinePreview }))),
  entry('service', 'ساعات الخدمة', 'ServiceHoursPreview', () => import('../pages/ServiceHoursPreview').then((m) => ({ default: m.ServiceHoursPreview }))),
  entry('calendar', 'التقويم', 'CalendarPreview', () => import('../pages/CalendarPreview').then((m) => ({ default: m.CalendarPreview }))),
  entry('service-totals', 'إجمالي ساعات الخدمة', 'ServiceTotalsPreview', () => import('../pages/ServiceTotalsPreview').then((m) => ({ default: m.ServiceTotalsPreview }))),
  entry('inventory-tabs', 'المخزون بالتابات', 'InventoryTabsPreview', () => import('../pages/InventoryTabsPreview').then((m) => ({ default: m.InventoryTabsPreview }))),
  entry('inventory', 'المخزون', 'InventoryPreview', () => import('../pages/InventoryPreview').then((m) => ({ default: m.InventoryPreview }))),
  entry('inventory-move', 'حركة مخزن', 'InventoryMovePreview', () => import('../pages/InventoryMovePreview').then((m) => ({ default: m.InventoryMovePreview }))),
  entry('inventory-low', 'تحت الحد الأدنى', 'InventoryLowStockPreview', () => import('../pages/InventoryLowStockPreview').then((m) => ({ default: m.InventoryLowStockPreview }))),
  entry('trips', 'المعسكرات', 'TripsPreview', () => import('../pages/TripsPreview').then((m) => ({ default: m.TripsPreview }))),
  entry('trip-participants', 'مشاركو المعسكر', 'TripParticipantsPreview', () => import('../pages/TripParticipantsPreview').then((m) => ({ default: m.TripParticipantsPreview }))),
  entry('vehicles', 'المركبات والسائقين', 'VehiclesPreview', () => import('../pages/VehiclesPreview').then((m) => ({ default: m.VehiclesPreview }))),
  entry('transport-routes', 'المسارات', 'TransportRoutesPreview', () => import('../pages/TransportRoutesPreview').then((m) => ({ default: m.TransportRoutesPreview }))),
  entry('member-home', 'بوابة العضو', 'MemberHomePreview', () => import('../pages/MemberHomePreview').then((m) => ({ default: m.MemberHomePreview }))),
  entry('member-profile', 'ملف العضو', 'MemberProfilePreview', () => import('../pages/MemberProfilePreview').then((m) => ({ default: m.MemberProfilePreview }))),
  entry('member-activities', 'أنشطة العضو', 'MemberActivitiesPreview', () => import('../pages/MemberActivitiesPreview').then((m) => ({ default: m.MemberActivitiesPreview }))),
  entry('member-certificates', 'شهادات العضو', 'MemberCertificatesPreview', () => import('../pages/MemberCertificatesPreview').then((m) => ({ default: m.MemberCertificatesPreview }))),
  entry('member-certificate-print', 'شهادة العضو للطباعة', 'MemberCertificatePrintPreview', () => import('../pages/MemberCertificatePrintPreview').then((m) => ({ default: m.MemberCertificatePrintPreview }))),
  entry('member-form', 'عضو جديد / تعديل', 'MemberFormPreview', () => import('../pages/MemberFormPreview').then((m) => ({ default: m.MemberFormPreview }))),
  entry('member-detail', 'ملف العضو الرقمي', 'MemberDetailPreview', () => import('../pages/MemberDetailPreview').then((m) => ({ default: m.MemberDetailPreview }))),
  entry('announcements', 'الإعلانات', 'AnnouncementsPreview', () => import('../pages/AnnouncementsPreview').then((m) => ({ default: m.AnnouncementsPreview }))),
  entry('member-progress', 'ترقي العضو', 'MemberProgressPreview', () => import('../pages/MemberProgressPreview').then((m) => ({ default: m.MemberProgressPreview }))),
  entry('empty-states', 'الشاشات الفاضية', 'EmptyStatesPreview', () => import('../pages/EmptyStatesPreview').then((m) => ({ default: m.EmptyStatesPreview }))),
  entry('language-curtain', 'ستارة تغيير اللغة', 'LanguageCurtainPreview', () => import('../pages/LanguageCurtainPreview').then((m) => ({ default: m.LanguageCurtainPreview }))),
  entry('progression', 'الترقي والشارات', 'ProgressionPreview', () => import('../pages/ProgressionPreview').then((m) => ({ default: m.ProgressionPreview }))),
  entry('stage-advance', 'انتقال المراحل', 'StageAdvancePreview', () => import('../pages/StageAdvancePreview').then((m) => ({ default: m.StageAdvancePreview }))),
  entry('badges', 'الشارات والأوسمة', 'BadgesPreview', () => import('../pages/BadgesPreview').then((m) => ({ default: m.BadgesPreview }))),
  entry('fees-subscriptions', 'الاشتراكات وأنواعها', 'FeesSubscriptionsPreview', () => import('../pages/FeesSubscriptionsPreview').then((m) => ({ default: m.FeesSubscriptionsPreview }))),
  entry('promise-law', 'الوعد والقانون', 'PromiseLawPreview', () => import('../pages/PromiseLawPreview').then((m) => ({ default: m.PromiseLawPreview }))),
  entry('content-review', 'مراجعة المحتوى', 'ContentReviewPreview', () => import('../pages/ContentReviewPreview').then((m) => ({ default: m.ContentReviewPreview }))),
  entry('member-promise', 'وعدي وقانوني', 'MemberPromisePreview', () => import('../pages/MemberPromisePreview').then((m) => ({ default: m.MemberPromisePreview }))),
  entry('references', 'المراجع الرسمية', 'ReferencesPreview', () => import('../pages/ReferencesPreview').then((m) => ({ default: m.ReferencesPreview }))),
  entry('stage-journey', 'رحلة المرحلة', 'StageJourneyPreview', () => import('../pages/StageJourneyPreview').then((m) => ({ default: m.StageJourneyPreview }))),
  entry('progression-levels', 'مستويات التقدم', 'ProgressionLevelsPreview', () => import('../pages/ProgressionLevelsPreview').then((m) => ({ default: m.ProgressionLevelsPreview }))),
  entry('fees-invoices', 'الفواتير', 'FeesInvoicesPreview', () => import('../pages/FeesInvoicesPreview').then((m) => ({ default: m.FeesInvoicesPreview }))),
  entry('fees-payment', 'تسجيل دفعة', 'FeesPaymentPreview', () => import('../pages/FeesPaymentPreview').then((m) => ({ default: m.FeesPaymentPreview }))),
  entry('fees-arrears', 'المتأخرات', 'FeesArrearsPreview', () => import('../pages/FeesArrearsPreview').then((m) => ({ default: m.FeesArrearsPreview }))),
  entry('expenses-tabs', 'المصروفات بالتابات', 'ExpensesTabsPreview', () => import('../pages/ExpensesTabsPreview').then((m) => ({ default: m.ExpensesTabsPreview }))),
  entry('expenses', 'المصروفات', 'ExpensesPreview', () => import('../pages/ExpensesPreview').then((m) => ({ default: m.ExpensesPreview }))),
  entry('expenses-suppliers', 'الموردين', 'SuppliersPreview', () => import('../pages/SuppliersPreview').then((m) => ({ default: m.SuppliersPreview }))),
  entry('expenses-budget', 'الموازنة مقابل الفعلي', 'ExpensesBudgetPreview', () => import('../pages/ExpensesBudgetPreview').then((m) => ({ default: m.ExpensesBudgetPreview }))),
  entry('announcement-feed', 'إعلانات المجموعة', 'AnnouncementFeedPreview', () => import('../pages/AnnouncementFeedPreview').then((m) => ({ default: m.AnnouncementFeedPreview }))),
  entry('certificates', 'سجل الشهادات', 'CertificatesPreview', () => import('../pages/CertificatesPreview').then((m) => ({ default: m.CertificatesPreview }))),
  entry('certificate-templates', 'قوالب الشهادات', 'CertificateTemplatesPreview', () => import('../pages/CertificateTemplatesPreview').then((m) => ({ default: m.CertificateTemplatesPreview }))),
  entry('certificate-generate', 'توليد شهادات', 'CertificateGeneratePreview', () => import('../pages/CertificateGeneratePreview').then((m) => ({ default: m.CertificateGeneratePreview }))),
  entry('certificate-print', 'طباعة شهادة', 'CertificatePrintPreview', () => import('../pages/CertificatePrintPreview').then((m) => ({ default: m.CertificatePrintPreview }))),
  entry('health-incidents', 'سجل الحوادث', 'HealthIncidentsPreview', () => import('../pages/HealthIncidentsPreview').then((m) => ({ default: m.HealthIncidentsPreview }))),
  entry('health-coverage', 'أعضاء بدون بيانات طبية', 'HealthCoveragePreview', () => import('../pages/HealthCoveragePreview').then((m) => ({ default: m.HealthCoveragePreview }))),
  entry('member-health', 'السجل الطبي', 'MemberHealthPreview', () => import('../pages/MemberHealthPreview').then((m) => ({ default: m.MemberHealthPreview }))),
  entry('notifications', 'الإشعارات', 'NotificationsPreview', () => import('../pages/NotificationsPreview').then((m) => ({ default: m.NotificationsPreview }))),
  entry('audit-log', 'سجل التغييرات', 'AuditLogPreview', () => import('../pages/AuditLogPreview').then((m) => ({ default: m.AuditLogPreview }))),
];
