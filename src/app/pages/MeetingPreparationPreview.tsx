/** Development harness for the preparation sheet: the real screen over a fixed repository that remembers a save. */
import { useState } from 'react';
import { setMeetingsRepository } from '../../core/meetings';
import { meetingsFixture } from '../preview/meetingsFixtures';
import { MeetingPreparation } from './MeetingPreparation';

export function MeetingPreparationPreview() {
  const [repo] = useState(() => meetingsFixture());
  setMeetingsRepository(repo);
  return (
    <div style={{ padding: 24, minHeight: '100vh' }}>
      <MeetingPreparation previewMeetingId="m-1" />
    </div>
  );
}
