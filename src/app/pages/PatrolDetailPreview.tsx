/** Development harness for one patrol: the real screen over a fixed repository that remembers its writes. */
import { useState } from 'react';
import { setPatrolsRepository } from '../../core/patrols';
import { patrolsFixture } from '../preview/meetingsFixtures';
import { PatrolDetail } from './PatrolDetail';

export function PatrolDetailPreview() {
  const [repo] = useState(() => patrolsFixture());
  setPatrolsRepository(repo);
  return (
    <div style={{ padding: 24, minHeight: '100vh' }}>
      <PatrolDetail previewSubunitId="s-1" />
    </div>
  );
}
