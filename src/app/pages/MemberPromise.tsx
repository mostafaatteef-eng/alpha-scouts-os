import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BookOpen, Compass, ScrollText } from 'lucide-react';
import { getContentRepository, type MemberPromiseText } from '../../core/content';
import './promise-law.css';
import { guard } from '../guard';

/**
 * The scout's own page: the promise and the law of their stage, as published.
 *
 * It takes no member id — the server's answer is about the caller only (`app.my_promise_law`), so the screen has no id
 * to get wrong. It shows **only what is published and assigned to their stage**: a draft is invisible here, which is
 * the point of the whole workflow. And when nothing has been published for the stage yet, it says so plainly instead
 * of drawing an empty frame that could mean anything.
 */
type Load = { kind: 'loading' } | { kind: 'failed'; messageKey: string } | { kind: 'ready'; data: MemberPromiseText[] };

export function MemberPromise() {
  const { t, i18n } = useTranslation();
  const arabic = i18n.language !== 'en';
  const repo = getContentRepository();
  const [state, setState] = useState<Load>({ kind: 'loading' });

  const load = useCallback(async () => {
    setState({ kind: 'loading' });
    const answer = await guard(() => repo.myPromise(), () => setState({ kind: 'failed', messageKey: 'promise.states.unknown' }));
    if (!answer) return;
    setState(answer.ok ? { kind: 'ready', data: answer.data } : { kind: 'failed', messageKey: answer.messageKey });
  }, [repo]);

  useEffect(() => { void load(); }, [load]);

  return (
    <section className="pl-page pl-member" dir={arabic ? 'rtl' : 'ltr'}>
      <header className="pl-head">
        <div>
          <h1>{t('content.member.title')}</h1>
          <p className="pl-lede">{t('content.member.lede')}</p>
        </div>
      </header>

      {state.kind === 'loading' && <p className="pl-state">{t('content.states.loading')}</p>}
      {state.kind === 'failed' && <p className="pl-banner pl-bad" role="alert">{t(state.messageKey)}</p>}
      {state.kind === 'ready' && state.data.length === 0 && (
        <p className="pl-empty"><ScrollText size={18} aria-hidden /> {t('content.member.empty')}</p>
      )}

      {state.kind === 'ready' && state.data.map((item) => (
        <article key={item.itemId} className="pl-promise">
          <h2>
            {item.subkind === 'law' ? <ScrollText size={18} aria-hidden /> : item.subkind === 'principles' ? <Compass size={18} aria-hidden /> : <BookOpen size={18} aria-hidden />}
            {arabic ? item.titleAr : item.titleEn ?? item.titleAr}
          </h2>
          <p className="pl-promise-text">{arabic ? item.textAr : item.textEn ?? item.textAr}</p>
          {item.educationalNote && <p className="pl-promise-note">{item.educationalNote}</p>}
          {item.applications.length > 0 && (
            <>
              <h3>{t('content.member.applications')}</h3>
              <ul className="pl-chips">
                {item.applications.map((line) => <li key={line}>{line}</li>)}
              </ul>
            </>
          )}
          <p className="pl-meta">
            {t('content.board.revision', { revision: item.revision })}
            {item.effectiveFrom ? ` · ${t('content.member.since', { date: item.effectiveFrom })}` : ''}
            {item.reference ? ` · ${t('content.board.source')}: ${item.reference}` : ''}
          </p>
        </article>
      ))}
    </section>
  );
}
