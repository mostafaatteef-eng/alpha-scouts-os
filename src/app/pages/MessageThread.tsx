import { useCallback, useEffect, useState } from 'react';
import { guard } from '../guard';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router-dom';
import { ArrowRight, CheckCheck, Send } from 'lucide-react';
import {
  getMessagingRepository,
  type MessagingCapabilities,
  type MessagingProblem,
  type Thread,
} from '../../core/messaging';
import { formatDateTime } from '../../core/format';
import { useAreaBase } from '../portalBase';
import './messages.css';

type State =
  | { kind: 'loading' }
  | { kind: 'failed'; messageKey: string }
  | { kind: 'ready'; thread: Thread };

/**
 * One conversation.
 *
 * Opening it marks it read — the receipt is the same row the sender sees and the counter reads, so "read" means one
 * thing in this module. The messages are drawn in the order the database wrote them (`seq`), and nothing on this
 * screen edits one: correcting yourself is a reply, which is what the record means.
 */
export function MessageThread({ conversationId: fixedId }: { conversationId?: string } = {}) {
  const { t, i18n } = useTranslation();
  const base = useAreaBase();
  const locale = i18n.language === 'en' ? 'en' : 'ar';
  const params = useParams();
  // The route supplies the id in the product; the preview supplies it as a prop, because a preview has no route to
  // take it from. One component, one behaviour.
  const conversationId = fixedId ?? params.conversationId ?? '';
  const repo = getMessagingRepository();

  const [state, setState] = useState<State>({ kind: 'loading' });
  const [caps, setCaps] = useState<MessagingCapabilities | null>(null);
  const [body, setBody] = useState('');
  const [problem, setProblem] = useState<MessagingProblem | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!conversationId) {
      setState({ kind: 'failed', messageKey: 'messaging.states.error' });
      return;
    }
    setState({ kind: 'loading' });
    const answers = await guard(() => Promise.all([repo.capabilities(), repo.thread(conversationId)]), () => setState({ kind: 'failed', messageKey: 'messaging.states.error' }));
    if (!answers) return;
    const [capabilities, thread] = answers;
    if (!capabilities.ok) {
      setState({ kind: 'failed', messageKey: capabilities.messageKey });
      return;
    }
    setCaps(capabilities.data);
    if (!thread.ok) {
      setState({ kind: 'failed', messageKey: thread.messageKey });
      return;
    }
    setState({ kind: 'ready', thread: thread.data });
    // Reading is a write to the receipt table; the screen does not decide whether it happened, the server does.
    // Marking the thread read is best effort: a failure here must not hide the messages that did load.
    if (capabilities.data.read) await guard(() => repo.markRead(conversationId), () => {});
  }, [conversationId, repo]);

  useEffect(() => {
    void load();
  }, [load]);

  const send = async () => {
    setBusy(true);
    setProblem(null);
    const result = await repo.send(conversationId, body);
    setBusy(false);
    if (!result.ok) {
      setProblem(result.problem);
      return;
    }
    setBody('');
    await load();
  };

  if (state.kind === 'loading') {
    return (
      <div className="ms-state" role="status">
        {t('messaging.states.loadingThread')}
      </div>
    );
  }

  if (state.kind === 'failed') {
    return (
      <div className="ms-state ms-state--card">
        <h1>{t(state.messageKey)}</h1>
        <Link className="as-btn as-btn--ghost" to={`${base}/messages`}>
          {t('messaging.actions.backToInbox')}
        </Link>
      </div>
    );
  }

  const { conversation, messages } = state.thread;
  const title =
    conversation.kind === 'broadcast'
      ? (conversation.subjectAr ?? '')
      : (conversation.participants.find((person) => !person.isMe)?.name ?? t('messaging.list.unknownSender'));

  return (
    <div className="ms-page ms-page--thread">
      <header>
        <Link className="ms-back" to={`${base}/messages`}>
          <ArrowRight aria-hidden="true" size={16} />
          {t('messaging.actions.backToInbox')}
        </Link>
        <h1 className="ms-title">{title}</h1>
        <p className="ms-sub">
          {conversation.kind === 'broadcast'
            ? t('messaging.list.broadcastTo', {
                audience:
                  conversation.audienceKind === 'leadership'
                    ? t('messaging.audience.leadership')
                    : (conversation.audienceNameAr ?? ''),
              })
            : conversation.participants.map((person) => person.name).join(' · ')}
        </p>
      </header>

      <ol className="ms-thread" aria-label={t('messaging.thread.label')}>
        {messages.map((message) => (
          <li key={message.messageId} className={`ms-message${message.mine ? ' is-mine' : ''}`}>
            <div className="ms-message__head">
              <span className="ms-message__sender">{message.mine ? t('messaging.thread.you') : message.senderName}</span>
              <span className="ms-message__when">{formatDateTime(message.createdAt, locale)}</span>
            </div>
            <p className="ms-message__body">{message.body}</p>
            {message.mine && (
              <p className="ms-message__receipt">
                <CheckCheck aria-hidden="true" size={14} />
                {message.readBy.length === 0
                  ? t('messaging.thread.notRead')
                  : t('messaging.thread.readBy', {
                      count: message.readBy.length,
                      names: message.readBy.map((receipt) => receipt.name).join(' · '),
                    })}
              </p>
            )}
          </li>
        ))}
      </ol>

      {caps?.send ? (
        <section className="ms-card" aria-label={t('messaging.thread.replyLabel')}>
          <label className="ms-field">
            <span>{t('messaging.thread.reply')}</span>
            <textarea
              className="ms-control ms-control--body"
              rows={3}
              maxLength={4000}
              value={body}
              onChange={(event) => setBody(event.target.value)}
            />
            {problem && <span className="ms-problem">{t(`messaging.problem.${problem.code}`, problem.params)}</span>}
          </label>
          <div className="ms-form-actions">
            <button type="button" className="as-btn as-btn--primary" disabled={busy} onClick={() => void send()}>
              <Send aria-hidden="true" size={16} />
              {t('messaging.actions.send')}
            </button>
          </div>
        </section>
      ) : (
        <p className="ms-hint">{t('messaging.thread.readOnly')}</p>
      )}
    </div>
  );
}
