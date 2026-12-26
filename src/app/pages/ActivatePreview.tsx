import { useEffect, useState } from 'react';
import { Activate } from './Activate';
import { setActivationRepository, type ActivationRepository } from '../../core/activation';

/**
 * Development harness for the public activation page.
 *
 * `#/dev/activate?state=fail` renders the refusal, `?state=done` the confirmation. Nothing here talks
 * to the function: activation needs a deployed function and a real code.
 */
const stub = (mode: 'ok' | 'fail'): ActivationRepository => ({
  isConfigured: true,
  async candidates() {
    return { ok: true, page: { rows: [], total: 0 } };
  },
  async issue() {
    return { ok: true, codes: [] };
  },
  async activate() {
    return mode === 'ok' ? { ok: true } : { ok: false, reason: 'invalid' };
  },
});

export function ActivatePreview() {
  const [ready, setReady] = useState(false);
  const state = new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('state');
  useEffect(() => {
    setActivationRepository(stub(state === 'fail' ? 'fail' : 'ok'));
    setReady(true);
    return () => setActivationRepository(null);
  }, [state]);
  return ready ? <Activate /> : null;
}
