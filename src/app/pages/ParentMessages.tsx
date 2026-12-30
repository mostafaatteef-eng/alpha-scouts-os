import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Megaphone } from 'lucide-react';
import { formatDateTime } from '../../core/format';
import { getGuardianMessageRepository, type GuardianMessage } from '../../core/guardians/messages';
import './parent-portal.css';
import { guard } from '../guard';

/**
 * The messages the organisation wrote to its guardians.
 *
 * A guardian is not a party to a conversation: the organisation addresses every guardian at once (0325), and this
 * screen is that audience read back. So there is no reply box and no "read by" — both of those belong to a
 * conversation, and pretending otherwise would promise a two-way thread the product does not have.
 */
type Load =
  | { kind: 'loading' }
  | { kind: 'failed'; messageKey: string }
  | { kind: 'ready'; messages: GuardianMessage[] };

export function ParentMessages() {
  const { t, i18n } = useTranslation();
  const arabic = i18n.language !== 'en';
  const repo = getGuardianMessageRepository();
  const [load, setLoad] = useState<Load>({ kind: 'loading' });

  const read = useCallback(async () => {
    if (!repo.isConfigured) {
      setLoad({ kind: 'failed', messageKey: 'parent.states.not_configured' });
      return;
    }
    setLoad({ kind: 'loading' });
    const result = await guard(() => repo.load(), () => setLoad({ kind: 'failed', messageKey: 'parent.states.error' }));
    if (!result) return;
    setLoad(result.ok ? { kind: 'ready', messages: result.data } : { kind: 'failed', messageKey: result.messageKey });
  }, [repo]);

  useEffect(() => {
    void read();
  }, [read]);

  return (
    <div className="pp-page">
      <header className="pp-head">
        <h1>{t('parent.messages.title')}</h1>
        <p>{t('parent.messages.subtitle')}</p>
      </header>

      {load.kind === 'loading' ? <p className="pp-state">{t('parent.states.loading')}</p> : null}

      {load.kind === 'failed' ? (
        <div className="pp-state">
          <p>{t(load.messageKey)}</p>
          <button type="button" className="as-btn as-btn--primary" onClick={() => void read()}>
            {t('parent.states.retry')}
          </button>
        </div>
      ) : null}

      {load.kind === 'ready' && load.messages.length === 0 ? (
        <div className="pp-state">
          <Megaphone size={20} aria-hidden="true" />
          <p>{t('parent.messages.empty')}</p>
        </div>
      ) : null}

      {load.kind === 'ready' && load.messages.length > 0 ? (
        <ul className="pp-list">
          {load.messages.map((message) => (
            <li key={`${message.conversationId}-${message.sentAt}`} className="pp-item">
              <h2>{message.subjectAr}</h2>
              <p className="pp-item__meta">
                {formatDateTime(message.sentAt, arabic ? 'ar' : 'en')}
                {message.senderName ? ` · ${message.senderName}` : ''}
              </p>
              <p className="pp-item__body">{message.body}</p>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
