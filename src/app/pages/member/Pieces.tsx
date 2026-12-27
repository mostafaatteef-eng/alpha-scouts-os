import type { ReactNode } from 'react';
import { Award, Lock } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { formatNumber } from '../../../core/format';
import type { BadgeMeasure, MemberBadge } from '../../../core/member/portal';

/** A number with its name and one line about where it comes from. */
export function StatCard({ label, value, hint, tone }: { label: string; value: string; hint: string; tone?: 'good' | 'warn' }) {
  return (
    <div className="mp-stat">
      <p className="mp-stat__label">{label}</p>
      <p className={`mp-stat__value${tone ? ` is-${tone}` : ''}`} dir="ltr">{value}</p>
      <p className="mp-stat__hint">{hint}</p>
    </div>
  );
}

function measureText(t: TFunction, measure: BadgeMeasure): string {
  const have = formatNumber(measure.have);
  const need = formatNumber(measure.need);
  if (measure.unit === 'percent') return t('memberPortal.badges.percentMeasure', { have, need });
  return t('memberPortal.badges.measure', { have, need, unit: t(`memberPortal.badges.unit.${measure.unit}`) });
}

/**
 * One badge, earned or not.
 *
 * A badge that is not earned yet is not hidden and not greyed into nothing: it says what is still missing, with the
 * number, so the member knows where they stand. The rule is written once in the locales and the numbers come from the
 * server, so the sentence cannot drift from the calculation.
 */
export function BadgeCard({ badge }: { badge: MemberBadge }) {
  const { t } = useTranslation();
  return (
    <article className={`mp-badge${badge.earned ? ' is-earned' : ''}`}>
      <div className="mp-badge__mark" aria-hidden="true">
        {badge.earned ? <Award size={18} /> : <Lock size={16} />}
      </div>
      <div className="mp-badge__body">
        <h3 className="mp-badge__name">{t(`memberPortal.badges.items.${badge.code}.name`)}</h3>
        <p className="mp-badge__rule">{t(`memberPortal.badges.items.${badge.code}.rule`)}</p>
        <ul className="mp-badge__measures">
          {badge.measures.map((measure) => (
            <li key={measure.unit} className="mp-badge__measure">
              <span>{measureText(t, measure)}</span>
              <span className="mp-badge__track" aria-hidden="true">
                <span
                  className="mp-badge__fill"
                  style={{ width: `${Math.min(100, Math.round((measure.have / Math.max(measure.need, 1)) * 100))}%` }}
                />
              </span>
            </li>
          ))}
        </ul>
        <p className="mp-badge__state">
          {badge.earned ? t('memberPortal.badges.earned') : t('memberPortal.badges.remaining')}
        </p>
      </div>
    </article>
  );
}

/** A titled block with an optional way through to the full screen. */
export function SectionCard({
  title,
  subtitle,
  action,
  children,
}: {
  title: string;
  subtitle?: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="mp-section">
      <header className="mp-section__head">
        <div>
          <h2 className="mp-section__title">{title}</h2>
          {subtitle && <p className="mp-section__sub">{subtitle}</p>}
        </div>
        {action}
      </header>
      {children}
    </section>
  );
}

/** One word for a state the server returned, coloured by what it means for the member. */
export function StatePill({ kind, label }: { kind: 'good' | 'warn' | 'bad' | 'muted'; label: string }) {
  return <span className={`mp-pill is-${kind}`}>{label}</span>;
}

export function EmptyLine({ children }: { children: ReactNode }) {
  return <p className="mp-empty">{children}</p>;
}
