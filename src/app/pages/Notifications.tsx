import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Bell, Check } from 'lucide-react';
import {
  getNotificationsRepository,
  notificationRoute,
  notificationTitleKey,
  type NotificationFeed,
  type NotificationRow,
} from '../../core/notifications';
import { formatDate, formatDateTime, formatMoneyMinor, formatNumber } from '../../core/format';
import { translateOf, type Translate } from '../../core/reports/export';
import './notifications.css';
import { guard } from '../guard';

/**
 * What is waiting on this person, and the way to it.
 *
 * Every row is one thing that cannot proceed without them: a badge waiting for approval, a meeting that finished with
 * no register, an invoice past its date. The row says what it is and offers the screen that acts on it; clearing it is
 * the person saying "I have seen this", not the system saying "this is done" — the thing itself is still open until it
 * is done on its own screen, which is why the row carries a link rather than a resolve button.
 *
 * The count and the list come from one call (`app.my_notifications`), so the number in the header and the rows below
 * cannot disagree. A kind this build does not know is drawn with its generic sentence and no link, never with a guessed
 * route.
 */
type Load =
  | { kind: 'loading' }
  | { kind: 'failed'; messageKey: string; reason: string }
  | { kind: 'ready'; feed: NotificationFeed };

export function Notifications() {
  const { t, i18n } = useTranslation();
  const repo = getNotificationsRepository();
  const locale = i18n.language === 'en' ? 'en' : 'ar';
  const say = translateOf(t);
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [busy, setBusy] = useState<string | null>(null);

  const read = useCallback(async () => {
    if (!repo.isConfigured) {
      setLoad({ kind: 'failed', messageKey: 'notifications.states.notConfigured', reason: 'not_configured' });
      return;
    }
    const result = await guard(() => repo.feed(50), () => setLoad({ kind: 'failed', messageKey: 'notifications.states.unknown', reason: 'error' }));
    if (!result) return;
    setLoad(result.ok
      ? { kind: 'ready', feed: result.data }
      : { kind: 'failed', messageKey: result.messageKey, reason: result.reason });
  }, [repo]);

  useEffect(() => { void read(); }, [read]);

  const clear = async (row: NotificationRow) => {
    setBusy(row.id);
    const result = await repo.markRead(row.id);
    setBusy(null);
    if (result.ok) await read();
  };

  const clearAll = async () => {
    setBusy('all');
    const result = await repo.markAllRead();
    setBusy(null);
    if (result.ok) await read();
  };

  if (load.kind !== 'ready') {
    return (
      <div className="nt-page">
        <header className="nt-head">
          <p className="nt-eyebrow">{t('notifications.eyebrow')}</p>
          <h1 className="nt-title">{t('notifications.title')}</h1>
        </header>
        {load.kind === 'loading' ? <p className="nt-state">{t('notifications.states.loading')}</p> : (
          <div className="nt-state--card">
            <h2>{t(load.messageKey)}</h2>
            {load.reason === 'no_session' && <Link className="as-btn as-btn--primary" to="/login">{t('notifications.states.goToSignIn')}</Link>}
          </div>
        )}
      </div>
    );
  }

  const { unread, rows } = load.feed;

  return (
    <div className="nt-page">
      <header className="nt-head">
        <p className="nt-eyebrow">{t('notifications.eyebrow')}</p>
        <h1 className="nt-title">{t('notifications.title')}</h1>
        <p className="nt-sub">{t('notifications.sub')}</p>
      </header>

      <section className="nt-summary" aria-live="polite">
        <span className="nt-summary__figure" dir="ltr">{formatNumber(unread)}</span>
        <span className="nt-summary__label">{t('notifications.unread', { count: unread })}</span>
        {unread > 0 && (
          <button className="as-btn as-btn--sm" type="button" onClick={() => void clearAll()} disabled={busy !== null}>
            {t('notifications.markAll')}
          </button>
        )}
      </section>

      {rows.length === 0 ? (
        <div className="nt-empty">
          <Bell size={20} aria-hidden="true" />
          <p>{t('notifications.empty')}</p>
          <p className="nt-empty__hint">{t('notifications.emptyHint')}</p>
        </div>
      ) : (
        <ul className="nt-list">
          {rows.map((row) => {
            const route = notificationRoute(row.kind);
            const unreadRow = row.readAt === null;
            const eventAt = eventInstant(row);
            return (
              <li key={row.id} className="nt-card" data-unread={unreadRow ? 'true' : 'false'}>
                <div className="nt-card__main">
                  <p className="nt-card__title">
                    {unreadRow && <span className="nt-dot" aria-hidden="true" />}
                    {t(notificationTitleKey(row.kind))}
                  </p>
                  <p className="nt-card__facts">{factsLine(row, say)}</p>
                  <p className="nt-card__when">
                    {eventAt !== null && !sameMinute(eventAt, row.createdAt) && (
                      <span className="nt-when">
                        <span className="nt-when__label">{t(eventLabelKey(row.kind))}</span>
                        {eventValue(eventAt, locale)}
                      </span>
                    )}
                    <span className="nt-when">
                      <span className="nt-when__label">{t('notifications.meta.sent')}</span>
                      {formatDateTime(row.createdAt, locale)}
                    </span>
                  </p>
                </div>
                <div className="nt-card__actions">
                  {route !== null && (
                    <Link className="nt-link" to={route}>{t('notifications.open')}</Link>
                  )}
                  {unreadRow ? (
                    <button
                      className="as-btn as-btn--sm nt-clear"
                      type="button"
                      onClick={() => void clear(row)}
                      disabled={busy !== null}
                    >
                      <Check size={14} aria-hidden="true" />
                      {t('notifications.clear')}
                    </button>
                  ) : (
                    <span className="nt-cleared">{t('notifications.cleared')}</span>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/**
 * The facts under the sentence: who and what, never when.
 *
 * The times are the meta line's job, because two dates printed one above the other with no label are two dates a
 * person cannot tell apart — the meeting's own time and the moment the row was written read the same. Each kind
 * prints its own facts; a kind this build does not know prints nothing rather than a row of empty separators.
 */
function factsLine(row: NotificationRow, say: Translate): ReactNode {
  const f = row.facts;
  switch (row.kind) {
    case 'badge_pending':
      return say('notifications.facts.badge', { member: f.member_name ?? '', badge: f.badge_name ?? '', unit: f.unit_name ?? '' });
    case 'meeting_register_missing':
      return say('notifications.facts.meeting', { meeting: f.meeting_title ?? '', unit: f.unit_name ?? '' });
    case 'invoice_overdue':
      return (
        <>
          {/* The number is an LTR token inside an RTL sentence: left to the bidi algorithm, 2026/2027-0003 reads as
              2027/2026-0003, which is a different invoice. `bdi` isolates it, so the digits keep their order and the
              sentence keeps its direction. */}
          <bdi dir="ltr" className="nt-token">{f.invoice_number ?? ''}</bdi>
          {' — '}
          {say('notifications.facts.invoice', {
            member: f.member_name ?? '',
            amount: formatMoneyMinor(f.balance_minor ?? 0),
            count: f.days_late ?? 0,
          })}
        </>
      );
    case 'admission_received':
      return say('notifications.facts.admission', { name: f.applicant_name ?? '', reference: f.reference ?? '' });
    default:
      return '';
  }
}

/** The moment the thing itself happened, as far as the row knows it. */
function eventInstant(row: NotificationRow): string | null {
  const f = row.facts;
  if (row.kind === 'badge_pending') return f.awarded_at ?? null;
  if (row.kind === 'meeting_register_missing') return f.starts_at ?? null;
  if (row.kind === 'invoice_overdue') return f.due_on ?? null;
  return null;
}

/** What that moment is called, per kind: when the badge was recorded, when the meeting was, when the money was due. */
function eventLabelKey(kind: string): string {
  if (kind === 'badge_pending') return 'notifications.meta.recorded';
  if (kind === 'invoice_overdue') return 'notifications.meta.due';
  return 'notifications.meta.event';
}

/** A date with no clock (`invoices.due_on`) is drawn as a date; anything with a time is drawn with its time. */
function eventValue(value: string, locale: 'ar' | 'en'): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? formatDate(value, locale) : formatDateTime(value, locale);
}

/** Two instants in the same minute are the same instant to a reader: one line, not two. */
function sameMinute(a: string, b: string): boolean {
  const one = Date.parse(a);
  const two = Date.parse(b);
  if (Number.isNaN(one) || Number.isNaN(two)) return a.slice(0, 16) === b.slice(0, 16);
  return Math.floor(one / 60000) === Math.floor(two / 60000);
}
