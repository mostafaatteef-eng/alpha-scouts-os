/**
 * Development harness for service hours: the real screen over a fixed repository that remembers what it was told.
 *
 * The rows come from `serviceFixtures`, which the totals preview reads too — so the list here and the totals there are
 * two views of one set of numbers.
 */
import {
  setServiceRepository,
  type ServiceRepository,
  type ServiceWrite,
} from '../../core/service';
import {
  SERVICE_ACTIVITIES,
  SERVICE_ENTRIES,
  SERVICE_MEMBERS,
  SERVICE_UNITS,
  entriesFor,
  memberTotalsFor,
  unitTotalsFor,
  type FixtureEntry,
} from '../preview/serviceFixtures';
import { ServiceHours } from './ServiceHours';

/** A copy, so the harness can write into it without changing the module the totals preview reads. */
const rows: FixtureEntry[] = SERVICE_ENTRIES.map((row) => ({ ...row }));

/** A refusal in the shape the server writes it, so the fixture cannot invent a third shape. */
const refuse = (code: string, params: Record<string, string> = {}): ServiceWrite => ({ ok: false, problem: { code, params } });

const memberOf = (id: string) => SERVICE_MEMBERS.find((member) => member.id === id);

const fixture: ServiceRepository = {
  isConfigured: true,
  async units() {
    return { ok: true as const, data: SERVICE_UNITS };
  },
  async members(unitId) {
    return { ok: true as const, data: SERVICE_MEMBERS.filter((member) => member.unitId === unitId) };
  },
  async activities() {
    return { ok: true as const, data: SERVICE_ACTIVITIES };
  },
  async entries(unitId, _range, state) {
    return { ok: true as const, data: entriesFor(unitId, state, rows) };
  },
  async memberTotals(unitId) {
    return { ok: true as const, data: memberTotalsFor(unitId, rows) };
  },
  async unitTotals() {
    return { ok: true as const, data: unitTotalsFor(rows) };
  },
  async record(memberId, input) {
    // The harness refuses what the server refuses, with the same codes, so the screen can be reviewed in its refusal
    // state without a database.
    const hours = Number(input.hours);
    if (input.hours.trim() === '' || Number.isNaN(hours)) return refuse('hours_invalid', { hours: input.hours });
    if (hours <= 0) return refuse('hours_not_positive', { hours: String(hours) });
    const member = memberOf(memberId);
    if (!member) return refuse('member_not_found');
    const sameDay = rows.filter(
      (row) => row.memberId === memberId && row.servedOn === input.servedOn && row.state !== 'rejected',
    );
    const already = sameDay.reduce((total, row) => total + row.hours, 0);
    if (already + hours > 24) {
      return refuse('hours_over_day_limit', {
        date: input.servedOn,
        limit: '24',
        recorded: String(already),
        requested: String(hours),
      });
    }
    rows.unshift({
      id: `e-${rows.length + 1}`,
      unitId: member.unitId,
      memberId,
      servedOn: input.servedOn,
      hours,
      kind: input.kind,
      state: 'recorded',
      reason: null,
      description: input.description === '' ? null : input.description,
      activityId: input.activityId === '' ? null : input.activityId,
      corrected: false,
    });
    return { ok: true as const };
  },
  async update(entryId, input) {
    const row = rows.find((candidate) => candidate.id === entryId);
    if (!row) return refuse('entry_not_found');
    if (row.state !== 'recorded') return refuse('entry_decided', { state: row.state });
    row.hours = Number(input.hours);
    row.servedOn = input.servedOn;
    row.kind = input.kind;
    row.description = input.description === '' ? null : input.description;
    row.activityId = input.activityId === '' ? null : input.activityId;
    row.corrected = true;
    return { ok: true as const };
  },
  async decide(entryId, state, reason) {
    const row = rows.find((candidate) => candidate.id === entryId);
    if (!row) return refuse('entry_not_found');
    if (state === 'rejected' && (reason ?? '').trim() === '') return refuse('rejection_reason_required');
    row.state = state;
    row.reason = state === 'rejected' ? reason : null;
    return { ok: true as const };
  },
};

export function ServiceHoursPreview() {
  setServiceRepository(fixture);
  return (
    <div style={{ padding: 24, minHeight: '100vh' }}>
      <ServiceHours />
    </div>
  );
}
