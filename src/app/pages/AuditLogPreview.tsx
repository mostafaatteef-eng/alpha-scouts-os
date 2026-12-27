import { useTranslation } from 'react-i18next';
import { Download, RefreshCw, ShieldCheck } from 'lucide-react';
import './audit-log.css';

const rows = [
  { id: 81042, date: '2026/12/27 14:42', event: 'member.profile_updated', actor: 'admin', actorId: 'a1f4c8d2…91ef', resource: 'member · 2F91…0A31', action: 'تعديل', result: 'success', summary: 'phone · address', classification: 'internal' },
  { id: 81041, date: '2026/12/27 14:37', event: 'role.permission_changed', actor: 'admin', actorId: 'a1f4c8d2…91ef', resource: 'role · finance', action: 'تعديل', result: 'success', summary: 'permission_code · effect', classification: 'confidential' },
  { id: 81040, date: '2026/12/27 14:25', event: 'finance.expense_created', actor: 'finance', actorId: 'c31a0b7e…4c82', resource: 'expense · 40D2…11A9', action: 'إنشاء', result: 'success', summary: 'amount · category', classification: 'confidential' },
  { id: 81039, date: '2026/12/27 14:18', event: 'auth.mfa_verified', actor: 'admin', actorId: 'a1f4c8d2…91ef', resource: 'auth · session', action: 'تأكيد', result: 'success', summary: 'aal2', classification: 'internal' },
  { id: 81038, date: '2026/12/27 14:05', event: 'member.delete_denied', actor: 'leader', actorId: 'b92d6e11…07f2', resource: 'member · 91D0…3A80', action: 'حذف', result: 'denied', summary: 'صلاحية غير كافية', classification: 'restricted' },
];

export function AuditLogPreview() {
  const { t } = useTranslation();
  return (
    <main className="audit-page" dir="rtl">
      <header className="audit-header">
        <div>
          <p className="audit-eyebrow"><ShieldCheck size={14} />{t('audit.eyebrow')}</p>
          <h1>{t('audit.title')}</h1>
          <p className="audit-subtitle">{t('audit.subtitle')}</p>
        </div>
        <div className="audit-header__actions">
          <div className="audit-total"><strong>8,104</strong><span>{t('audit.total')}</span></div>
          <button type="button" className="audit-icon-button" disabled aria-label={t('audit.refresh')}><RefreshCw size={17} /></button>
          <button type="button" className="audit-export" disabled><Download size={16} />{t('audit.export')}</button>
        </div>
      </header>
      <div className="audit-filters">
        <label className="audit-filter audit-filter--search"><span>{t('audit.search')}</span><input disabled placeholder={t('audit.searchPlaceholder')} /></label>
        <label className="audit-filter"><span>{t('audit.from')}</span><input type="date" disabled /></label>
        <label className="audit-filter"><span>{t('audit.to')}</span><input type="date" disabled /></label>
        <label className="audit-filter"><span>{t('audit.result')}</span><select disabled><option>{t('audit.allResults')}</option></select></label>
      </div>
      <section className="audit-table-card">
        <div className="audit-table-scroll">
          <table className="audit-table">
            <thead><tr><th>{t('audit.date')}</th><th>{t('audit.eventType')}</th><th>{t('audit.performedBy')}</th><th>{t('audit.resource')}</th><th>{t('audit.action')}</th><th>{t('audit.result')}</th><th>{t('audit.summary')}</th><th>{t('audit.classification')}</th></tr></thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td className="audit-date-cell">{row.date}</td>
                  <td><code className="audit-event-code" dir="ltr">{row.event}</code></td>
                  <td><span className="audit-actor-role">{row.actor}</span><code className="audit-small-code" dir="ltr">{row.actorId}</code></td>
                  <td><span>{row.resource}</span></td>
                  <td>{row.action}</td>
                  <td><span className={`audit-result audit-result--${row.result}`}>{t(`audit.${row.result}`)}</span></td>
                  <td className="audit-summary-cell">{row.classification === 'restricted' ? t('audit.detailsRestricted') : row.summary}</td>
                  <td><span className="audit-classification">{row.classification}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <footer className="audit-pagination"><span>{t('audit.showing', { from: 1, to: 50, total: 8104 })}</span><div><button type="button" disabled>{t('audit.previous')}</button><span>1 / 163</span><button type="button" disabled>{t('audit.next')}</button></div></footer>
      </section>
      <p className="audit-footnote">{t('audit.exportLimit')} · Preview data is synthetic.</p>
    </main>
  );
}
