import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { BadgeCheck, FileBadge, Hourglass, Printer, ShieldCheck } from 'lucide-react';
import { formatDate } from '../../core/format';
import {
  getMyCertificateRepository,
  type MyCertificate,
  type MyCertificateFile,
} from '../../core/member/certificates';
import { SectionCard, StatePill } from './member/Pieces';
import './member-certificates.css';

/**
 * The scout's own certificates: what was issued to him, its serial and its verification code, and a way to the paper.
 *
 * Two things this screen refuses to do:
 *
 *  * it does not promise a certificate. The ask is the stage leader's and the grant is the group leader's (0241,
 *    0242), so a scout who has none is told which of the two waits he is in — «still waiting for approval» when an
 *    ask is open, «nothing issued yet» when there is none;
 *  * it does not hide the state. A revoked certificate is listed with its date and its stamp, because a serial that
 *    was issued and then withdrawn is a fact the holder needs, not a gap in the list.
 *
 * The empty state also says when the organisation has no active design at all: in that state nobody can be issued a
 * certificate, and asking the scout to wait for one would be a promise the product cannot keep.
 */
type Load =
  | { kind: 'loading' }
  | { kind: 'failed'; messageKey: string }
  | { kind: 'ready'; data: MyCertificateFile };

export function MemberCertificates() {
  const { t, i18n } = useTranslation();
  const arabic = i18n.language !== 'en';
  const repo = getMyCertificateRepository();
  const [load, setLoad] = useState<Load>({ kind: 'loading' });

  const read = useCallback(async () => {
    if (!repo.isConfigured) {
      setLoad({ kind: 'failed', messageKey: 'memberPortal.states.not_configured' });
      return;
    }
    setLoad({ kind: 'loading' });
    const result = await repo.load();
    setLoad(result.ok ? { kind: 'ready', data: result.data } : { kind: 'failed', messageKey: result.messageKey });
  }, [repo]);

  useEffect(() => {
    void read();
  }, [read]);

  if (load.kind === 'loading') return <p className="mc-state">{t('memberPortal.states.loading')}</p>;
  if (load.kind === 'failed') {
    return (
      <div className="mc-state mc-state--card">
        <h1>{t(load.messageKey)}</h1>
        <p className="mc-state__note">{t('memberPortal.states.explain')}</p>
        <button type="button" className="as-btn as-btn--primary" onClick={() => void read()}>
          {t('memberPortal.states.retry')}
        </button>
      </div>
    );
  }

  const { certificates, pending, designReady } = load.data;

  return (
    <div className="mc-page">
      <header>
        <p className="mc-eyebrow">{t('memberPortal.certificates.eyebrow')}</p>
        <h1 className="mc-title">{t('memberPortal.certificates.title')}</h1>
        <p className="mc-sub">{t('memberPortal.certificates.subtitle')}</p>
      </header>

      {pending.length > 0 && (
        <SectionCard title={t('memberPortal.certificates.pendingTitle')} subtitle={t('memberPortal.certificates.pendingSub')}>
          <ul className="mc-asks">
            {pending.map((ask) => (
              <li key={`${ask.kind}-${ask.issuedOn}-${ask.subjectAr}`} className="mc-ask">
                <Hourglass size={15} aria-hidden="true" />
                <div>
                  <p className="mc-ask__title">{ask.subjectAr}</p>
                  <p className="mc-ask__meta">
                    {t('memberPortal.certificates.pendingLine', {
                      kind: t(`certificates.kinds.${ask.kind}`),
                      date: formatDate(ask.issuedOn, arabic ? 'ar' : 'en'),
                    })}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </SectionCard>
      )}

      {certificates.length === 0 ? (
        <div className="mc-empty">
          <span className="mc-empty__mark" aria-hidden="true">
            <FileBadge size={22} />
          </span>
          {designReady ? (
            <>
              <h2>{t('memberPortal.certificates.none')}</h2>
              <p className="mc-empty__note">{t('memberPortal.certificates.noneHint')}</p>
            </>
          ) : (
            <>
              <h2>{t('memberPortal.certificates.noDesign')}</h2>
              <p className="mc-empty__note">{t('memberPortal.certificates.noDesignHint')}</p>
            </>
          )}
        </div>
      ) : (
        <ul className="mc-list">
          {certificates.map((certificate) => (
            <CertificateCard key={certificate.id} certificate={certificate} arabic={arabic} />
          ))}
        </ul>
      )}

      <p className="mc-note">
        <ShieldCheck size={14} aria-hidden="true" />
        <span>
          {t('memberPortal.certificates.verifyNote')}{' '}
          <Link className="mc-note__link" to="/verify">{t('memberPortal.certificates.verifyLink')}</Link>
        </span>
      </p>
    </div>
  );
}

function CertificateCard({ certificate, arabic }: { certificate: MyCertificate; arabic: boolean }) {
  const { t } = useTranslation();
  const revoked = certificate.state === 'revoked';
  return (
    <li className={`mc-card${revoked ? ' is-revoked' : ''}`}>
      <div className="mc-card__head">
        <span className="mc-card__kind">{t(`certificates.kinds.${certificate.kind}`)}</span>
        {revoked ? (
          <StatePill kind="bad" label={t('memberPortal.certificates.revoked')} />
        ) : (
          <StatePill kind="good" label={t('memberPortal.certificates.issued')} />
        )}
      </div>

      <h2 className="mc-card__subject">{certificate.subjectAr}</h2>
      <p className="mc-card__meta">
        <BadgeCheck size={13} aria-hidden="true" />
        {t('memberPortal.certificates.issuedOn', { date: formatDate(certificate.issuedOn, arabic ? 'ar' : 'en') })}
        {certificate.templateNameAr && <span className="mc-card__design"> · {certificate.templateNameAr}</span>}
      </p>

      <dl className="mc-ids">
        <div className="mc-id">
          <dt>{t('memberPortal.certificates.serial')}</dt>
          <dd dir="ltr">{certificate.serial}</dd>
        </div>
        <div className="mc-id">
          <dt>{t('memberPortal.certificates.code')}</dt>
          <dd dir="ltr" className="mc-id__code">{certificate.verificationCode}</dd>
        </div>
      </dl>

      {revoked && certificate.revokedOn && (
        <p className="mc-card__revoked">
          {t('memberPortal.certificates.revokedOn', { date: formatDate(certificate.revokedOn, arabic ? 'ar' : 'en') })}
        </p>
      )}

      <Link className="as-btn mc-card__action" to={`/member/certificates/${certificate.id}`}>
        <Printer size={15} aria-hidden="true" />
        {t('memberPortal.certificates.open')}
      </Link>
    </li>
  );
}
