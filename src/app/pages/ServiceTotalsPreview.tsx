/**
 * Development harness for the service totals: the real screen over the same rows the hours screen shows.
 *
 * Every number here is computed from `serviceFixtures` — approved, waiting and rejected — so the totals can be added up
 * from the list and checked. A preview whose totals were typed by hand would agree with nothing.
 */
import { setServiceRepository, type ServiceRepository } from '../../core/service';
import { SERVICE_UNITS, memberTotalsFor, unitTotalsFor } from '../preview/serviceFixtures';
import { ServiceTotals } from './ServiceTotals';

const fixture: ServiceRepository = {
  isConfigured: true,
  async units() {
    return { ok: true as const, data: SERVICE_UNITS };
  },
  async members() {
    return { ok: true as const, data: [] };
  },
  async activities() {
    return { ok: true as const, data: [] };
  },
  async entries() {
    return { ok: true as const, data: [] };
  },
  async memberTotals(unitId) {
    return { ok: true as const, data: memberTotalsFor(unitId) };
  },
  async unitTotals() {
    return { ok: true as const, data: unitTotalsFor() };
  },
  async record() {
    return { ok: true as const };
  },
  async update() {
    return { ok: true as const };
  },
  async decide() {
    return { ok: true as const };
  },
};

export function ServiceTotalsPreview() {
  setServiceRepository(fixture);
  return (
    <div style={{ padding: 24, minHeight: '100vh' }}>
      <ServiceTotals />
    </div>
  );
}
