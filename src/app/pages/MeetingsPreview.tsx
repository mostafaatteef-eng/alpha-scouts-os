/** Development harness for the meetings list: the real screen over a fixed repository. */
import { useState } from 'react';
import { setMeetingsRepository } from '../../core/meetings';
import { meetingsFixture } from '../preview/meetingsFixtures';
import { Meetings } from './Meetings';

export function MeetingsPreview() {
  const [repo] = useState(() => meetingsFixture());
  setMeetingsRepository(repo);
  return (
    <div style={{ padding: 24, minHeight: '100vh' }}>
      <Meetings />
    </div>
  );
}
