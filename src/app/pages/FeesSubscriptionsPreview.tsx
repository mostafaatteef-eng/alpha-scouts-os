/**
 * Development harness for the FeesSubscriptions screen: the real component over fixed fixtures, no backend and no session.
 * A write in the harness changes the fixture rows, so a save that does nothing is visible here rather than in production.
 */
import { setFeesRepository } from '../../core/fees';
import { makeFeesRepository } from '../preview/feesFixtures';
import { FeesSubscriptions } from './FeesSubscriptions';

export function FeesSubscriptionsPreview() {
  setFeesRepository(makeFeesRepository());
  return (
    <div style={{ padding: 24, minHeight: '100vh' }}>
      <FeesSubscriptions />
    </div>
  );
}
