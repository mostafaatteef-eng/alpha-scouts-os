/** Development harness for TransportRoutes: the real screen over the module's fixed transport. */
import { setTransportRepository } from '../../core/transport';
import { createTransportFixture } from './transportFixture';
import { TransportRoutes } from './TransportRoutes';

export function TransportRoutesPreview() {
  setTransportRepository(createTransportFixture());
  return (
    <div style={{ padding: 24, minHeight: '100vh' }}>
      <TransportRoutes />
    </div>
  );
}
