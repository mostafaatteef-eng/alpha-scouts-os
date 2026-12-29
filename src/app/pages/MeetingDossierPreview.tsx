/** Development harness for the opened meeting: the real screen over a fixed repository. */
import { useState } from 'react';
import { setMeetingsRepository } from '../../core/meetings';
import { meetingsFixture } from '../preview/meetingsFixtures';
import { MeetingDossier } from './MeetingDossier';

export function MeetingDossierPreview() {
  const [repo] = useState(() => meetingsFixture());
  setMeetingsRepository(repo);
  return (
    <div style={{ padding: 24, minHeight: '100vh' }}>
      <MeetingDossier previewMeetingId="m-1" />
    </div>
  );
}
