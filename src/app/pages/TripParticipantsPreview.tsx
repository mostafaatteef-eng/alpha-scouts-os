/** Development harness for TripParticipants: the real screen over the module's fixed transport. */
import { setTransportRepository } from '../../core/transport';
import { createTransportFixture } from './transportFixture';
import { TripParticipants } from './TripParticipants';

export function TripParticipantsPreview() {
  setTransportRepository(createTransportFixture());
  return (
    <div style={{ padding: 24, minHeight: '100vh' }}>
      <TripParticipants />
    </div>
  );
}
