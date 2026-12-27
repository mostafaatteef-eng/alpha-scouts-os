/** Development harness for Trips: the real screen over the module's fixed transport. */
import { setTransportRepository } from '../../core/transport';
import { createTransportFixture } from './transportFixture';
import { Trips } from './Trips';

export function TripsPreview() {
  setTransportRepository(createTransportFixture());
  return (
    <div style={{ padding: 24, minHeight: '100vh' }}>
      <Trips />
    </div>
  );
}
