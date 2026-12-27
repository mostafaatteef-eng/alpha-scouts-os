/**
 * Development harness for the FeesPayment screen: the real component over fixed fixtures, no backend and no session.
 * A write in the harness changes the fixture rows, so a save that does nothing is visible here rather than in production.
 */
import { setFeesRepository } from '../../core/fees';
import { makeFeesRepository } from '../preview/feesFixtures';
import { FeesPayment } from './FeesPayment';

export function FeesPaymentPreview() {
  setFeesRepository(makeFeesRepository());
  return (
    <div style={{ padding: 24, minHeight: '100vh' }}>
      <FeesPayment />
    </div>
  );
}
