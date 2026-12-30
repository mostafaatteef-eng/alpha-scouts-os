import { useCallback, useEffect, useMemo, useState } from 'react';
import { guard } from '../guard';
import { useTranslation } from 'react-i18next';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { Inbox, Megaphone, MessageSquarePlus, Send } from 'lucide-react';
import { EmptyState } from '../components/EmptyState';
import {
  getMessagingRepository,
  type Audience,
  type InboxRow,
  type MessagingCapabilities,
  type MessagingProblem,
  type MessagingSummary,
  type Recipient,
} from '../../core/messaging';
import { formatDateTime, formatNumber } from '../../core/format';
import { useAreaBase } from '../portalBase';
import './messages.css';

type State = { kind: 'loading' } | { kind: 'failed'; messageKey: string } | { kind: 'ready' };

type Filter = 'all' | 'unread' | 'direct' | 'broadcast';

type Compose = 'none' | 'direct' | 'broadcast';

/** Which control a refusal belongs under. A code with no field is shown above the form. */
const PROBLEM_FIELD: Record<string, 'recipient' | 'audience' | 'subject' | 'body' | null> = {
  recipient_required: 'recipient',
  recipient_self: 'recipient',
  recipient_not_found: 'recipient',
  recipient_not_staff: 'recipient',
  audience_kind_invalid: 'audience',
  audience_target_required: 'audience',
  audience_empty: 'audience',
  subject_required: 'subject',
  subject_too_long: 'subject',
  body_required: 'body',
  body_too_long: 'body',
  conversation_not_found: null,
};

const EMPTY_FORM = { to: '', subject: '', body: '', audience: '' };

/**
 * The inbox.
 *
 * One screen with two jobs: read what is waiting, and start something. What it may draw comes from
 * `app.messaging_capabilities` — an account without the module is sent back to the dashboard rather than shown a page
 * that then refuses it, and a compose form for a message the server would reject is never rendered.
 *
 * The four counters above the list are the server's own numbers (`app.messaging_summary`), and the badge on each row is
 * the same function for one conversation. Nothing here counts messages.
 */
export function Messages() {
  const { t, i18n } = useTranslation();
  const base = useAreaBase();
  const locale = i18n.language === 'en' ? 'en' : 'ar';
  const repo = getMessagingRepository();
  const navigate = useNavigate();

  const [state, setState] = useState<State>({ kind: 'loading' });
  const [caps, setCaps] = useState<MessagingCapabilities | null>(null);
  const [summary, setSummary] = useState<MessagingSummary | null>(null);
  const [rows, setRows] = useState<InboxRow[]>([]);
  const [filter, setFilter] = useState<Filter>('all');
  const [compose, setCompose] = useState<Compose>('none');
  const [recipients, setRecipients] = useState<Recipient[]>([]);
  const [audiences, setAudiences] = useState<Audience[]>([]);
  const [form, setForm] = useState(EMPTY_FORM);
  const [problem, setProblem] = useState<MessagingProblem | null>(null);
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);

  const load = useCallback(async () => {
    setState({ kind: 'loading' });
    const answers = await guard(() => Promise.all([repo.capabilities(), repo.summary(), repo.inbox()]), () => setState({ kind: 'failed', messageKey: 'messaging.states.error' }));
    if (!answers) return;
    const [capabilities, counts, inbox] = answers;
    if (!capabilities.ok) {
      setState({ kind: 'failed', messageKey: capabilities.messageKey });
      return;
    }
    setCaps(capabilities.data);
    setSummary(counts.ok ? counts.data : null);
    setRows(inbox.ok ? inbox.data : []);
    setState({ kind: 'ready' });
  }, [repo]);

  useEffect(() => {
    void load();
  }, [load, attempt]);

  // The two pickers are only fetched when the form that needs them is opened: an account that may only read never
  // asks the server for a recipient list it cannot use.
  useEffect(() => {
    if (compose !== 'direct') return;
    let alive = true;
    void repo.recipients().then((result) => {
      if (alive && result.ok) setRecipients(result.data);
    });
    return () => {
      alive = false;
    };
  }, [compose, repo]);

  useEffect(() => {
    if (compose !== 'broadcast') return;
    let alive = true;
    void repo.audiences().then((result) => {
      if (alive && result.ok) setAudiences(result.data.filter((row) => row.allowed));
    });
    return () => {
      alive = false;
    };
  }, [compose, repo]);

  const visible = useMemo(() => {
    if (filter === 'unread') return rows.filter((row) => row.unread > 0);
    if (filter === 'direct') return rows.filter((row) => row.kind === 'direct');
    if (filter === 'broadcast') return rows.filter((row) => row.kind === 'broadcast');
    return rows;
  }, [rows, filter]);

  const open = (kind: Compose) => {
    setProblem(null);
    setForm(EMPTY_FORM);
    setCompose((current) => (current === kind ? 'none' : kind));
  };

  const submit = async () => {
    setBusy(true);
    setProblem(null);
    const result =
      compose === 'direct'
        ? await repo.sendDirect(form.to, form.body)
        : await repo.broadcast(
            (form.audience.split(':')[0] ?? 'leadership') as Audience['kind'],
            form.audience.split(':')[1] ? form.audience.split(':')[1] : null,
            form.subject,
            form.body,
          );
    setBusy(false);

    if (!result.ok) {
      setProblem(result.problem);
      return;
    }
    setCompose('none');
    setForm(EMPTY_FORM);
    if (result.data.conversationId) navigate(`${base}/messages/${result.data.conversationId}`);
    else setAttempt((n) => n + 1);
  };

  if (state.kind === 'loading') {
    return (
      <div className="ms-state" role="status">
        {t('messaging.states.loading')}
      </div>
    );
  }

  if (state.kind === 'failed') {
    return (
      <div className="ms-state ms-state--card">
        <h1>{t(state.messageKey)}</h1>
        {state.messageKey === 'messaging.states.noSession' && (
          <Link className="as-btn as-btn--primary" to="/login">
            {t('messaging.states.goToSignIn')}
          </Link>
        )}
      </div>
    );
  }

  // No capability, no screen. Sending the account to the dashboard is honest: the module is not part of this account's
  // product, and a page that says "not allowed" would tell them it is.
  if (caps && !caps.view) return <Navigate to={base} replace />;

  const filters: { key: Filter; labelKey: string; count: number }[] = [
    { key: 'all', labelKey: 'messaging.tabs.all', count: summary?.conversations ?? 0 },
    { key: 'unread', labelKey: 'messaging.tabs.unread', count: summary?.unreadConversations ?? 0 },
    { key: 'direct', labelKey: 'messaging.tabs.direct', count: summary?.direct ?? 0 },
    { key: 'broadcast', labelKey: 'messaging.tabs.broadcast', count: summary?.broadcast ?? 0 },
  ];

  const problemField = problem ? PROBLEM_FIELD[problem.code] ?? null : null;
  const audienceLabel = (row: Audience) =>
    row.kind === 'leadership' || row.kind === 'guardians'
      ? t(`messaging.audience.${row.kind}`)
      : (row.labelAr ?? '');

  return (
    <div className="ms-page">
      <header>
        <p className="ms-eyebrow">{t('messaging.eyebrow')}</p>
        <h1 className="ms-title">
          <Inbox aria-hidden="true" size={22} />
          {t('messaging.title')}
        </h1>
        <p className="ms-sub">{t('messaging.subtitle')}</p>
      </header>

      <dl className="ms-summary">
        <div className="ms-summary__cell is-attention">
          <dt>{t('messaging.summary.unread', { count: summary?.unread ?? 0 })}</dt>
          <dd>{formatNumber(summary?.unread ?? 0)}</dd>
        </div>
        <div className="ms-summary__cell">
          <dt>{t('messaging.summary.conversations', { count: summary?.conversations ?? 0 })}</dt>
          <dd>{formatNumber(summary?.conversations ?? 0)}</dd>
        </div>
        <div className="ms-summary__cell">
          <dt>{t('messaging.summary.unreadConversations', { count: summary?.unreadConversations ?? 0 })}</dt>
          <dd>{formatNumber(summary?.unreadConversations ?? 0)}</dd>
        </div>
        <div className="ms-summary__cell">
          <dt>{t('messaging.summary.broadcast', { count: summary?.broadcast ?? 0 })}</dt>
          <dd>{formatNumber(summary?.broadcast ?? 0)}</dd>
        </div>
      </dl>

      <div className="ms-toolbar">
        <nav className="ms-tabs" aria-label={t('messaging.tabs.label')}>
          {filters.map((tab) => (
            <button
              key={tab.key}
              type="button"
              className={`ms-tab${filter === tab.key ? ' is-on' : ''}`}
              aria-pressed={filter === tab.key}
              onClick={() => setFilter(tab.key)}
            >
              {t(tab.labelKey)}
              <span className="ms-tab__count">{formatNumber(tab.count)}</span>
            </button>
          ))}
        </nav>

        <div className="ms-actions">
          {caps?.send && (
            <button type="button" className="as-btn as-btn--ghost" onClick={() => open('direct')}>
              <MessageSquarePlus aria-hidden="true" size={16} />
              {t('messaging.actions.newDirect')}
            </button>
          )}
          {caps?.broadcast && (
            <button type="button" className="as-btn as-btn--ghost" onClick={() => open('broadcast')}>
              <Megaphone aria-hidden="true" size={16} />
              {t('messaging.actions.newBroadcast')}
            </button>
          )}
        </div>
      </div>

      {compose !== 'none' && (
        <section className="ms-card" aria-label={t(`messaging.compose.${compose}.title`)}>
          <h2 className="ms-card__title">{t(`messaging.compose.${compose}.title`)}</h2>
          <p className="ms-hint">{t(`messaging.compose.${compose}.hint`)}</p>

          {problem && !problemField && <p className="ms-problem">{t(`messaging.problem.${problem.code}`, problem.params)}</p>}

          {compose === 'direct' ? (
            <label className="ms-field">
              <span>{t('messaging.compose.direct.recipient')}</span>
              <select
                className="ms-control"
                value={form.to}
                onChange={(event) => setForm({ ...form, to: event.target.value })}
              >
                <option value="">{t('messaging.compose.direct.choose')}</option>
                {recipients.map((person) => (
                  <option key={person.userId} value={person.userId}>
                    {person.roleNameAr ? `${person.fullNameAr} — ${person.roleNameAr}` : person.fullNameAr}
                  </option>
                ))}
              </select>
              {problemField === 'recipient' && problem && (
                <span className="ms-problem">{t(`messaging.problem.${problem.code}`, problem.params)}</span>
              )}
            </label>
          ) : (
            <>
              <label className="ms-field">
                <span>{t('messaging.compose.broadcast.audience')}</span>
                <select
                  className="ms-control"
                  value={form.audience}
                  onChange={(event) => setForm({ ...form, audience: event.target.value })}
                >
                  <option value="">{t('messaging.compose.broadcast.choose')}</option>
                  {audiences.map((row) => (
                    <option key={`${row.kind}:${row.targetId ?? ''}`} value={`${row.kind}:${row.targetId ?? ''}`}>
                      {audienceLabel(row)}
                    </option>
                  ))}
                </select>
                {problemField === 'audience' && problem && (
                  <span className="ms-problem">{t(`messaging.problem.${problem.code}`, problem.params)}</span>
                )}
              </label>
              <label className="ms-field">
                <span>{t('messaging.compose.broadcast.subject')}</span>
                <input
                  className="ms-control"
                  value={form.subject}
                  maxLength={160}
                  onChange={(event) => setForm({ ...form, subject: event.target.value })}
                />
                {problemField === 'subject' && problem && (
                  <span className="ms-problem">{t(`messaging.problem.${problem.code}`, problem.params)}</span>
                )}
              </label>
            </>
          )}

          <label className="ms-field">
            <span>{t('messaging.compose.body')}</span>
            <textarea
              className="ms-control ms-control--body"
              rows={4}
              maxLength={4000}
              value={form.body}
              onChange={(event) => setForm({ ...form, body: event.target.value })}
            />
            {problemField === 'body' && problem && (
              <span className="ms-problem">{t(`messaging.problem.${problem.code}`, problem.params)}</span>
            )}
          </label>

          <div className="ms-form-actions">
            <button type="button" className="as-btn as-btn--primary" disabled={busy} onClick={() => void submit()}>
              <Send aria-hidden="true" size={16} />
              {t('messaging.actions.send')}
            </button>
            <button type="button" className="as-btn as-btn--ghost" onClick={() => setCompose('none')}>
              {t('messaging.actions.cancel')}
            </button>
          </div>
        </section>
      )}

      <section className="ms-card" aria-label={t('messaging.list.label')}>
        <div className="ms-card__head">
          <h2 className="ms-card__title">{t(`messaging.tabs.${filter}`)}</h2>
          <span className="ms-card__count">{t('messaging.list.count', { count: visible.length })}</span>
        </div>

        {visible.length === 0 ? (
          <EmptyState mark="messages" title={rows.length === 0 ? t('messaging.list.empty') : t('messaging.list.noMatch')} />
        ) : (
          <ul className="ms-list">
            {visible.map((row) => (
              <li key={row.conversationId} className="ms-item">
                <Link className="ms-item__link" to={`${base}/messages/${row.conversationId}`}>
                  <span className="ms-item__who">
                    <span className="ms-item__name">
                      {row.kind === 'direct'
                        ? (row.otherName ?? t('messaging.list.unknownSender'))
                        : (row.subjectAr ?? '')}
                    </span>
                    <span className="ms-item__meta">
                      {row.kind === 'broadcast'
                        ? t('messaging.list.broadcastTo', {
                            audience:
                              row.audienceKind === 'leadership' || row.audienceKind === 'guardians'
                                ? t(`messaging.audience.${row.audienceKind}`)
                                : (row.audienceNameAr ?? ''),
                          })
                        : t('messaging.list.direct')}
                    </span>
                  </span>
                  <span className="ms-item__preview">
                    {row.lastIsMine && <span className="ms-item__mine">{t('messaging.list.you')}</span>}
                    {row.lastBody ?? t('messaging.list.noMessages')}
                  </span>
                  <span className="ms-item__when">{row.lastAt ? formatDateTime(row.lastAt, locale) : ''}</span>
                  {row.unread > 0 && (
                    <span className="ms-badge" aria-label={t('messaging.list.unreadLabel', { count: row.unread })}>
                      {formatNumber(row.unread)}
                    </span>
                  )}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
