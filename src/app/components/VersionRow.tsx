import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Check } from 'lucide-react';
import { formatNumber } from '../../core/format';
import './version-row.css';

/**
 * One row in a published-configuration history, the same row on every screen that shows one.
 *
 * Two things this row exists to get right:
 *
 *  * **The label comes from which version is live, not from the stored status.** The store keeps more than one row
 *    with `status = 'published'` — every version that was ever published keeps that value, and exactly one of them is
 *    live. Printing the stored status put «منشور» on two rows at once and told the reader there were two live
 *    versions. A published row that is not the live one has been replaced: it reads «متجاوَز».
 *  * **A status is a machine value; the screen shows a word.** An unknown status reads «حالة غير معروفة» rather than
 *    leaking `superseded` in English into an Arabic page.
 */
export type VersionState = 'live' | 'draft' | 'superseded' | 'published' | 'unknown';

const KNOWN_STATUSES = new Set(['draft', 'validated', 'published', 'superseded', 'rolled_back']);

/** What this row is, given the whole list: live, still a draft, replaced by a live version, or unreadable. */
export function versionState(version: { status: string; isActive: boolean }, anyLive: boolean): VersionState {
  if (version.isActive) return 'live';
  if (!KNOWN_STATUSES.has(version.status)) return 'unknown';
  if (version.status === 'draft' || version.status === 'validated') return 'draft';
  // Published, or superseded, or rolled back, and something else is live: this row was replaced.
  return anyLive ? 'superseded' : 'published';
}

export function VersionRow({
  revision,
  status,
  isActive,
  anyLive,
  reason,
  meta,
  children,
}: {
  revision: number;
  status: string;
  isActive: boolean;
  /** Whether any version in the same list is the live one — the fact that decides `superseded`. */
  anyLive: boolean;
  reason: string | null;
  /** The screen's own count for this version, already translated (edges, fields). */
  meta: string;
  /** The actions this screen offers for this version. */
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  const state = versionState({ status, isActive }, anyLive);
  return (
    <li className={`vr${isActive ? ' is-active' : ''}`} data-status={status} data-state={state}>
      <span className="vr__rev" dir="auto">
        {t('versions.revision', { revision: formatNumber(revision) })}
      </span>
      <span className="vr__status">{t(`versions.state.${state}`)}</span>
      {isActive && (
        <span className="vr__live">
          <Check size={12} aria-hidden="true" /> {t('versions.live')}
        </span>
      )}
      <span className="vr__reason">{reason ?? '—'}</span>
      <span className="vr__meta" dir="auto">
        {meta}
      </span>
      <span className="vr__actions">{children}</span>
    </li>
  );
}
