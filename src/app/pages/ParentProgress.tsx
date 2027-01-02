import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Award, ClipboardCheck, Users } from 'lucide-react';
import { formatDate, formatNumber } from '../../core/format';
import { guard } from '../guard';
import { getParentRepository, type ParentChild } from '../../core/parent';
import { getParentProgressRepository, type ChildProgress } from '../../core/parent/progress';
import './parent-progress.css';

/**
 * The parent's badges and evaluations screen.
 *
 * What this screen refuses to do:
 *
 *  * it never turns a missing answer into a zero. A meeting the leader has not evaluated, a satisfaction score nobody
 *    wrote, a badge not yet awarded — all three say «غير معروف» or «لسه», because a zero on a parent's screen reads as
 *    "your son scored nothing", and that is a different sentence from "nobody wrote it down".
 *  * it never decides for itself whether this account is the child's guardian. The database function behind the read
 *    joins the guardians table to the signed-in account and refuses anybody else; this screen only reports the refusal.
 *  * it never says "no children linked" from a source that does not know about the link. The link question belongs to
 *    `app.my_children()`, the same read `/parent` makes; a failure there leaves the sentence unsaid.
 *  * it never touches attendance. Attendance has its own screen and its own definition (0131); badges come from
 *    `member_badges` and evaluations from `meeting_evaluations`, and neither read is filtered by the other.
 */
type ChildLoad =
  | { kind: 'loading' }
  | { kind: 'failed'; messageKey: string; reason: string }
  | { kind: 'ready'; data: ChildProgress };

type Page = { kind: 'loading' } | { kind: 'failed'; messageKey: string; reason: string } | { kind: 'ready'; children: ParentChild[] };

export function ParentProgress() {
  const { t, i18n } = useTranslation();
  const arabic = i18n.language !== 'en';
  const repo = getParentProgressRepository();

  const [page, setPage] = useState<Page>({ kind: 'loading' });
  const [perChild, setPerChild] = useState<Record<string, ChildLoad>>({});
  const [linked, setLinked] = useState<boolean | null>(null);

  const read = useCallback(async () => {
    if (!repo.isConfigured) {
      setPage({ kind: 'failed', messageKey: 'parentProgress.states.not_configured', reason: 'not_configured' });
      return;
    }
    setPage({ kind: 'loading' });
    const mine = await guard(
      () => getParentRepository().children(),
      () => setLinked(null),
    );
    if (!mine) return;
    if (!mine.ok) {
      setPage({ kind: 'failed', messageKey: mine.messageKey, reason: mine.reason });
      return;
    }
    setLinked(mine.data.linked);
    setPage({ kind: 'ready', children: mine.data.children });

    // One read per child, each carrying its own state: a refusal for one child does not blank the others.
    const seed: Record<string, ChildLoad> = {};
    for (const child of mine.data.children) seed[child.memberId] = { kind: 'loading' };
    setPerChild(seed);
    // The whole set is guarded as well as each child: a read that never answers must not leave the page saying
    // "loading" for ever, and one slow child must not hold the others back from being drawn.
    await guard(
      () =>
        Promise.all(
          mine.data.children.map(async (child) => {
            const result = await guard(
              () => repo.progress(child.memberId),
              () => setPerChild((prev) => ({ ...prev, [child.memberId]: { kind: 'failed', messageKey: 'parentProgress.states.error', reason: 'error' } })),
            );
            if (!result) return;
            setPerChild((prev) => ({
              ...prev,
              [child.memberId]: result.ok
                ? { kind: 'ready', data: result.data }
                : { kind: 'failed', messageKey: result.messageKey, reason: result.reason },
            }));
          }),
        ),
      () =>
        setPerChild((prev) =>
          Object.fromEntries(
            Object.entries(prev).map(([id, state]) => [
              id,
              state.kind === 'loading' ? { kind: 'failed', messageKey: 'parentProgress.states.error', reason: 'error' } : state,
            ]),
          ),
        ),
    );
  }, [repo]);

  useEffect(() => {
    void read();
  }, [read]);

  const head = (
    <header className="pp-head">
      <p className="pp-eyebrow">{t('parentProgress.eyebrow')}</p>
      <h1 className="pp-title">{t('parentProgress.title')}</h1>
      <p className="pp-hint">{t('parentProgress.hint')}</p>
    </header>
  );

  if (page.kind === 'loading') {
    return (
      <div className="pp-page">
        {head}
        <p className="pp-state">{t('parentProgress.states.loading')}</p>
      </div>
    );
  }

  if (page.kind === 'failed') {
    return (
      <div className="pp-page">
        {head}
        <div className="pp-state pp-state--card">
          <h2>{t(page.messageKey)}</h2>
          <p className="pp-state__note">{t('parentProgress.states.explain')}</p>
          {page.reason !== 'forbidden' && page.reason !== 'no_session' && (
            <button type="button" className="as-btn as-btn--primary" onClick={() => void read()}>
              {t('parentProgress.states.retry')}
            </button>
          )}
        </div>
      </div>
    );
  }

  if (page.children.length === 0) {
    const unlinked = linked === false;
    return (
      <div className="pp-page">
        {head}
        <div className="pp-state pp-state--card">
          <Users size={18} aria-hidden="true" />
          <h2>{t(unlinked ? 'parentProgress.empty.title' : 'parentProgress.empty.noRecordsTitle')}</h2>
          <p className="pp-state__note">{t(unlinked ? 'parentProgress.empty.body' : 'parentProgress.empty.noRecordsBody')}</p>
        </div>
      </div>
    );
  }

  const unknown = <span className="pp-unknown">{t('parentProgress.unknown')}</span>;
  const date = (value: string | null) => (value ? formatDate(value, arabic ? 'ar' : 'en') : null);

  return (
    <div className="pp-page">
      {head}
      <ul className="pp-list">
        {page.children.map((child) => {
          const load = perChild[child.memberId] ?? { kind: 'loading' as const };
          return (
            <li key={child.memberId} className="pp-child">
              <div className="pp-child__head">
                <div className="pp-child__who">
                  <span className="pp-child__name">{child.name}</span>
                  <span className="pp-child__meta" dir="auto">
                    <span className="pp-code" dir="ltr">{child.scoutCode}</span>
                    {child.unitNameAr && <span>{child.unitNameAr}</span>}
                  </span>
                </div>
                {load.kind === 'ready' && (
                  <span className="pp-count" dir="ltr">
                    {load.data.badges.length === 0 ? '—' : formatNumber(load.data.badges.length)}
                    <span className="pp-count__label">{t('parentProgress.facts.badges')}</span>
                  </span>
                )}
              </div>

              {load.kind === 'loading' && <p className="pp-state">{t('parentProgress.states.loadingChild')}</p>}

              {load.kind === 'failed' && (
                <p className="pp-child__fail">
                  {t(load.messageKey)}
                  {load.reason === 'forbidden' && <span className="pp-child__failnote">{t('parentProgress.states.forbiddenNote')}</span>}
                </p>
              )}

              {load.kind === 'ready' && (
                <>
                  <section className="pp-block">
                    <h3 className="pp-block__title">
                      <Award size={15} aria-hidden="true" />
                      {t('parentProgress.badges.title')}
                      {load.data.badgesPending !== null && (
                        <span className="pp-pending">
                          {t('parentProgress.badges.pending')} <span dir="ltr">{formatNumber(load.data.badgesPending)}</span>
                        </span>
                      )}
                    </h3>
                    {load.data.badges.length === 0 ? (
                      <p className="pp-empty">{t('parentProgress.badges.empty')}</p>
                    ) : (
                      <ul className="pp-badges">
                        {load.data.badges.map((badge) => (
                          <li key={badge.badgeId} className="pp-badge">
                            <span className="pp-badge__mark" aria-hidden="true">
                              <Award size={14} />
                            </span>
                            <span className="pp-badge__body">
                              <span className="pp-badge__name">{arabic ? badge.nameAr : badge.nameEn ?? badge.nameAr}</span>
                              <span className="pp-badge__meta">
                                {date(badge.awardedAt) ?? t('parentProgress.unknown')}
                                {badge.evidence && <span className="pp-badge__evidence">{badge.evidence}</span>}
                              </span>
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>

                  <section className="pp-block">
                    <h3 className="pp-block__title">
                      <ClipboardCheck size={15} aria-hidden="true" />
                      {t('parentProgress.evaluations.title')}
                    </h3>
                    {load.data.evaluations.length === 0 ? (
                      <p className="pp-empty">{t('parentProgress.evaluations.empty')}</p>
                    ) : (
                      <ul className="pp-evals">
                        {load.data.evaluations.map((row) => (
                          <li key={row.meetingId} className="pp-eval">
                            <span className="pp-eval__head">
                              <span className="pp-eval__title">{row.titleAr}</span>
                              <span className="pp-eval__date" dir="ltr">{date(row.startsAt) ?? t('parentProgress.unknown')}</span>
                            </span>
                            <span className="pp-eval__scores">
                              <span className="pp-score">
                                <span className="pp-score__label">{t('parentProgress.evaluations.satisfaction')}</span>
                                <span className={`pp-score__value${row.satisfaction === null ? ' is-unknown' : ''}`} dir="ltr">
                                  {row.satisfaction === null ? unknown : `${formatNumber(row.satisfaction)}/${formatNumber(5)}`}
                                </span>
                              </span>
                              <span className="pp-score">
                                <span className="pp-score__label">{t('parentProgress.evaluations.gained')}</span>
                                <span className={`pp-score__value${row.gained === null ? ' is-unknown' : ''}`} dir="ltr">
                                  {row.gained === null ? unknown : `${formatNumber(row.gained)}/${formatNumber(5)}`}
                                </span>
                              </span>
                            </span>
                            <span className="pp-eval__note">
                              {row.note ?? <span className="pp-unknown">{t('parentProgress.evaluations.noNote')}</span>}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>
                </>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
