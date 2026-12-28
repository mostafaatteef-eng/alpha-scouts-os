import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CheckCircle2, ClipboardList, Hourglass } from 'lucide-react';
import {
  getBadgeRequirementsRepository,
  type BadgeRequirement,
} from '../../../core/member/badgeRequirements';
import '../member-portal.css';

/**
 * The badges of the scout's stage, each with what it asks for — or a sentence saying the text is still under review.
 *
 * The rule is the database's (0181): a badge whose requirement text nobody has read comes back with no lines at all,
 * and this screen writes «المتطلبات تحت المراجعة» in their place. A garbled line shown to a scout is worse than no
 * line: they cannot tell a hard requirement from an extraction error, and they would work towards the wrong thing.
 *
 * The lines are not a checklist. Nothing records whether a scout met line 3 of a badge — a leader signs the badge off
 * as a whole — so nothing here is tickable, and a tick drawn at random would be a lie about the child's progress.
 */
export function BadgeRequirements() {
  const { t } = useTranslation();
  const [rows, setRows] = useState<BadgeRequirement[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    void getBadgeRequirementsRepository()
      .load()
      .then((answer) => {
        if (!alive) return;
        if (answer.ok) setRows(answer.data);
        else setFailed(true);
      });
    return () => {
      alive = false;
    };
  }, []);

  if (failed) return null;
  if (rows === null) {
    return (
      <section className="mp-reqs">
        <p className="mp-chart__note">{t('memberPortal.states.loading')}</p>
      </section>
    );
  }
  if (rows.length === 0) {
    return (
      <section className="mp-reqs">
        <h2 className="mp-chart__title">{t('memberPortal.requirements.title')}</h2>
        <p className="mp-chart__note">{t('memberPortal.requirements.empty')}</p>
      </section>
    );
  }

  return (
    <section className="mp-reqs">
      <h2 className="mp-chart__title">{t('memberPortal.requirements.title')}</h2>
      <p className="mp-chart__note">{t('memberPortal.requirements.hint')}</p>

      <ul className="mp-reqs__list">
        {rows.map((badge) => (
          <li key={badge.code} className="mp-req">
            <div className="mp-req__head">
              <p className="mp-req__name">
                {badge.earned ? (
                  <CheckCircle2 size={15} aria-hidden="true" className="mp-req__earned" />
                ) : (
                  <ClipboardList size={15} aria-hidden="true" />
                )}
                {badge.nameAr || badge.code}
              </p>
              {badge.earned && <span className="mp-chip mp-chip--good">{t('memberPortal.requirements.earned')}</span>}
            </div>

            {badge.reviewed && badge.items.length > 0 ? (
              <>
                {/* What the badge actually asks for. 0247 gave one badge a required count of five out of its eight
                    lines; every other badge has none, and then the count is the number of lines — which is what the
                    owner asked for (2026-12-28 5:01 PM: «لو NULL اعرض العدد الكلي»). */}
                <p className="mp-req__count">
                  {t('memberPortal.requirements.required', {
                    required: badge.requiredCount ?? badge.items.length,
                    total: badge.items.length,
                  })}
                </p>
                <ol className="mp-req__items">
                  {badge.items.map((item, index) => (
                    // The line is the guide's own text, so it is rendered as it came — no numbering added on top of a
                    // text that already carries its own.
                    <li key={`${badge.code}-${index}`}>{item}</li>
                  ))}
                </ol>
              </>
            ) : (
              <p className="mp-req__review">
                <Hourglass size={14} aria-hidden="true" /> {t('memberPortal.requirements.underReview')}
              </p>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
