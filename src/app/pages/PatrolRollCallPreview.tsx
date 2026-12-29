/** Development harness for the roll call: the real screen over a fixed repository. */
import { useState } from 'react';
import { setPatrolsRepository } from '../../core/patrols';
import { patrolsFixture } from '../preview/meetingsFixtures';
import { PatrolRollCall } from './PatrolRollCall';

export function PatrolRollCallPreview() {
  const [repo] = useState(() => patrolsFixture());
  setPatrolsRepository(repo);
  return (
    <div style={{ padding: 24, minHeight: '100vh' }}>
      <PatrolRollCall />
    </div>
  );
}
