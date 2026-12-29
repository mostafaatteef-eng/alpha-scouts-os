/** The scout who does not lead a patrol: `my_led_patrol` answers null and the screen says the fact. */
import { useState } from 'react';
import { setPatrolsRepository } from '../../core/patrols';
import { patrolsFixture } from '../preview/meetingsFixtures';
import { PatrolRollCall } from './PatrolRollCall';

export function PatrolRollCallNonePreview() {
  const [repo] = useState(() => patrolsFixture({ leads: false }));
  setPatrolsRepository(repo);
  return (
    <div style={{ padding: 24, minHeight: '100vh' }}>
      <PatrolRollCall />
    </div>
  );
}
