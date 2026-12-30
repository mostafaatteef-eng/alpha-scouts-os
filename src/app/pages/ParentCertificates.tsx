import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { BadgeCheck, FileBadge, Hourglass, Printer, ShieldCheck } from 'lucide-react';
import { formatDate } from '../../core/format';
import {
  getGuardianCertificateRepository,
  type GuardianChildCertificates,
} from '../../core/guardians/certificates';
import type { MyCertificate } from '../../core/member/certificates';
import { StatePill } from './member/Pieces';
import './member-certificates.css';
import { guard } from '../guard';

/**
 * The guardian's certificates: what each of their children was issued, with the paper behind it.
 *
 * The screen is the scout's own certificate list, read by the person who is responsible for him. The rows come from
 * `app.guardian_certificates()` (0324), which takes no argument: the children are the ones the guardian link records,
 * so this page cannot be pointed at somebody else's child.
 *
 * What it refuses to do is the same list the scout's screen refuses: it does not promise a certificate (an ask that is
 * still with the group leader is shown as waiting), it does not hide a revoked one, and it says when the organisation
 * has no active design at all — in that state nobody can be issued anything, and asking a parent to wait would be a
 * promise the product cannot keep.
 */
type Load =
  | { kind: 'loading' }
  | { kind: 'failed'; messageKey: string }
  | { kind: 'ready'; children: GuardianChildCertificates[] };

export function ParentCertificates() {
  const { t, i18n } = useTranslation();
  const arabic = i18n.language !== 'en';
  const repo = getGuardianCertificateRepository();
  const [load, setLoad] = useState<Load>({ kind: 'loading' });

  const read = useCallback(async () => {
    if (!repo.isConfigured) {
      setLoad({ kind: 'failed', messageKey: 'parent.states.not_configured' });
      return;
    }
    setLoad({ kind: 'loading' });
    const result = await guard(() => repo.load(), () => setLoad({ kind: 'failed', messageKey: 'parent.states.error' }));
    if (!result) return;
    setLoad(result.ok ? { kind: 'ready', children: result.data } : { kind: 'failed', messageKey: result.messageKey });
  }, [repo]);

  useEffect(() => {
    void read();
  }, [read]);

  if (load.kind === 'loading') return <p className="mc-state">{t('parent.states.loading')}</p>;
  if (load.kind === 'failed') {
    return (
      <div className="mc-state mc-state--card">
        <h1>{t(load.messageKey)}</h1>
        <button type="button" className="as-btn as-btn--primary" onClick={() => void read()}>
          {t('parent.states.retry')}
        </button>
      </div>
    );
  }

  return (
    <div className="mc-page">
      <header>
        <p className="mc-eyebrow">{t('parent.certificates.eyebrow')}</p>
        <h1 className="mc-title">{t('parent.certificates.title')}</h1>
        <p className="mc-sub">{t('parent.certificates.subtitle')}</p>
      </header>

      {load.children.length === 0 ? (
        <div className="mc-empty">
          <span className="mc-empty__mark" aria-hidden="true">
            <FileBadge size={22} />
          </span>
          <h2>{t('parent.certificates.noChildren')}</h2>
        </div>
      ) : (
        load.children.map((child) => (
          <section key={child.memberId}>
            <h2 className="mc-card__subject">
              {child.name}
              <span className="mc-card__design" dir="ltr"> · {child.scoutCode}</span>
            </h2>

            {child.pending.length > 0 && (
              <ul className="mc-asks">
                {child.pending.map((ask) => (
                  <li key={`${ask.kind}-${ask.issuedOn}-${ask.subjectAr}`} className="mc-ask">
                    <Hourglass size={15} aria-hidden="true" />
                    <div>
                      <p className="mc-ask__title">{ask.subjectAr}</p>
                      <p className="mc-ask__meta">
                        {t('parent.certificates.pendingLine', {
                          kind: t(`certificates.kinds.${ask.kind}`),
                          date: formatDate(ask.issuedOn, arabic ? 'ar' : 'en'),
                        })}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            )}

            {child.certificates.length === 0 ? (
              <p className="mc-empty__note">
                {child.designReady
                  ? t('parent.certificates.none')
                  : t('parent.certificates.noDesign')}
              </p>
            ) : (
              <ul className="mc-list">
                {child.certificates.map((certificate) => (
                  <CertificateCard
                    key={certificate.id}
                    certificate={certificate}
                    arabic={arabic}
                    memberId={child.memberId}
                  />
                ))}
              </ul>
            )}
          </section>
        ))
      )}

      <p className="mc-note">
        <ShieldCheck size={14} aria-hidden="true" />
        <span>{t('parent.certificates.note')}</span>
      </p>
    </div>
  );
}

function CertificateCard({
  certificate,
  arabic,
  memberId,
}: {
  certificate: MyCertificate;
  arabic: boolean;
  memberId: string;
}) {
  const { t } = useTranslation();
  const revoked = certificate.state === 'revoked';
  return (
    <li className={`mc-card${revoked ? ' is-revoked' : ''}`}>
      <div className="mc-card__head">
        <span className="mc-card__kind">{t(`certificates.kinds.${certificate.kind}`)}</span>
        {revoked ? (
          <StatePill kind="bad" label={t('parent.certificates.revoked')} />
        ) : (
          <StatePill kind="good" label={t('parent.certificates.issued')} />
        )}
      </div>

      <h3 className="mc-card__subject">{certificate.subjectAr}</h3>
      <p className="mc-card__meta">
        <BadgeCheck size={13} aria-hidden="true" />
        {t('parent.certificates.issuedOn', { date: formatDate(certificate.issuedOn, arabic ? 'ar' : 'en') })}
      </p>

      <dl className="mc-ids">
        <div className="mc-id">
          <dt>{t('parent.certificates.serial')}</dt>
          <dd dir="ltr">{certificate.serial}</dd>
        </div>
        <div className="mc-id">
          <dt>{t('parent.certificates.code')}</dt>
          <dd dir="ltr" className="mc-id__code">{certificate.verificationCode}</dd>
        </div>
      </dl>

      {revoked && certificate.revokedOn && (
        <p className="mc-card__revoked">
          {t('parent.certificates.revokedOn', { date: formatDate(certificate.revokedOn, arabic ? 'ar' : 'en') })}
        </p>
      )}

      <Link className="as-btn mc-card__action" to={`/parent/certificates/${memberId}/${certificate.id}`}>
        <Printer size={15} aria-hidden="true" />
        {t('parent.certificates.open')}
      </Link>
    </li>
  );
}
