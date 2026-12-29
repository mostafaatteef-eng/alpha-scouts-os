/** Development harness for the leader's plan: the real screen over a fixed repository that remembers an upload. */
import { useState } from 'react';
import { setPlansRepository } from '../../core/plans';
import { plansFixture } from '../preview/meetingsFixtures';
import { LeaderPlans } from './LeaderPlans';

export function LeaderPlansPreview() {
  const [repo] = useState(() => plansFixture());
  setPlansRepository(repo);
  return (
    <div style={{ padding: 24, minHeight: '100vh' }}>
      <LeaderPlans />
    </div>
  );
}
