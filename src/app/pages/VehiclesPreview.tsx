/** Development harness for Vehicles: the real screen over the module's fixed transport. */
import { setTransportRepository } from '../../core/transport';
import { createTransportFixture } from './transportFixture';
import { Vehicles } from './Vehicles';

export function VehiclesPreview() {
  setTransportRepository(createTransportFixture());
  return (
    <div style={{ padding: 24, minHeight: '100vh' }}>
      <Vehicles />
    </div>
  );
}
