/** Development harness for the patrols list: the real screen over a fixed repository. */
import { useState } from 'react';
import { setPatrolsRepository } from '../../core/patrols';
import { patrolsFixture } from '../preview/meetingsFixtures';
import { Patrols } from './Patrols';

export function PatrolsPreview() {
  const [repo] = useState(() => patrolsFixture());
  setPatrolsRepository(repo);
  return (
    <div style={{ padding: 24, minHeight: '100vh' }}>
      <Patrols />
    </div>
  );
}
