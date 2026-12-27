import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { formatDate } from '../../core/format';
import { usePortal } from './member/usePortal';
import { EmptyLine } from './member/Pieces';
import './member-portal.css';

/**
 * The scout's own file.
 *
 * The same row the leader's registry shows, read by the person it is about. Nothing here is editable: a scout does
 * not change their own placement, and a screen that offers a field the server would refuse is a screen that teaches
 * the member the product is broken.
 */
export function MemberProfile() {
  const { t, i18n } = useTranslation();
  const arabic = i18n.language !== 'en';
  const { state, reload } = usePortal();

  if (state.kind === 'loading') return <p className="mp-state">{t('memberPortal.states.loading')}</p>;
  if (state.kind === 'failed') {
    return (
      <div className="mp-state mp-state--card">
        <h1>{t(state.messageKey)}</h1>
        <p className="mp-state__note">{t('memberPortal.states.explain')}</p>
        <button type="button" className="as-btn as-btn--primary" onClick={reload}>
          {t('memberPortal.states.retry')}
        </button>
      </div>
    );
  }

  const { member } = state.portal;
  const rows: { key: string; label: string; value: string; ltr?: boolean }[] = [
    { key: 'code', label: t('memberPortal.profile.code'), value: member.scoutCode, ltr: true },
    { key: 'nameAr', label: t('memberPortal.profile.nameAr'), value: [member.firstNameAr, member.fatherNameAr, member.grandfatherNameAr, member.lastNameAr].filter(Boolean).join(' ') },
    {
      key: 'nameEn',
      label: t('memberPortal.profile.nameEn'),
      value: [member.firstNameEn, member.fatherNameEn, member.grandfatherNameEn, member.lastNameEn].filter(Boolean).join(' ') || '—',
      ltr: true,
    },
    { key: 'stage', label: t('memberPortal.profile.stage'), value: arabic ? member.stageNameAr : (member.stageNameEn ?? member.stageNameAr) },
    { key: 'unit', label: t('memberPortal.profile.unit'), value: arabic ? member.unitNameAr : (member.unitNameEn ?? member.unitNameAr) },
    { key: 'section', label: t('memberPortal.profile.section'), value: member.sectionNameAr ?? '—' },
    { key: 'status', label: t('memberPortal.profile.status'), value: t(`memberPortal.status.${member.status}`) },
    { key: 'birth', label: t('memberPortal.profile.birthDate'), value: formatDate(member.birthDate, arabic ? 'ar' : 'en') },
    {
      key: 'joined',
      label: t('memberPortal.profile.joinedOn'),
      value: member.joinedOn ? formatDate(member.joinedOn, arabic ? 'ar' : 'en') : '—',
    },
    { key: 'school', label: t('memberPortal.profile.school'), value: member.school ?? '—' },
  ];

  return (
    <div className="mp-page">
      <header className="mp-head">
        <div>
          <p className="mp-eyebrow">{t('memberPortal.profile.eyebrow')}</p>
          <h1 className="mp-title">{t('memberPortal.profile.title')}</h1>
          <p className="mp-sub">{t('memberPortal.profile.subtitle')}</p>
        </div>
        <Link className="as-btn mp-head__link" to="/member">
          <ArrowRight size={15} aria-hidden="true" /> {t('memberPortal.profile.back')}
        </Link>
      </header>

      <section className="mp-section">
        <dl className="mp-file">
          {rows.map((row) => (
            <div key={row.key} className="mp-file__row">
              <dt className="mp-file__label">{row.label}</dt>
              <dd className="mp-file__value" dir={row.ltr ? 'ltr' : undefined}>{row.value}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="mp-section">
        <header className="mp-section__head">
          <div>
            <h2 className="mp-section__title">{t('memberPortal.profile.guardians')}</h2>
            <p className="mp-section__sub">{t('memberPortal.profile.guardiansSub')}</p>
          </div>
        </header>
        {member.guardians.length === 0 ? (
          <EmptyLine>{t('memberPortal.profile.guardiansEmpty')}</EmptyLine>
        ) : (
          <ul className="mp-list">
            {member.guardians.map((guardian) => (
              <li key={`${guardian.name}-${guardian.relation}`} className="mp-row">
                <div>
                  <p className="mp-row__title">{guardian.name}</p>
                  <p className="mp-row__meta">{t(`memberPortal.profile.relation.${guardian.relation}`, guardian.relation)}</p>
                </div>
                {guardian.primary && <span className="mp-pill is-good">{t('memberPortal.profile.primary')}</span>}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
