/**
 * Development harness for the FeesArrears screen: the real component over fixed fixtures, no backend and no session.
 * A write in the harness changes the fixture rows, so a save that does nothing is visible here rather than in production.
 */
import { setFeesRepository } from '../../core/fees';
import { makeFeesRepository } from '../preview/feesFixtures';
import { FeesArrears } from './FeesArrears';

export function FeesArrearsPreview() {
  setFeesRepository(makeFeesRepository());
  return (
    <div style={{ padding: 24, minHeight: '100vh' }}>
      <FeesArrears />
    </div>
  );
}
