/**
 * Development harness for «الأشخاص» inside its area: the tab bar and the people list together, over fixed rows.
 *
 * It exists because the screen is now a tab of «الأعضاء» (owner's decision 2027-01-02), and the thing worth looking at
 * is the pair: which tab is lit, and what the list says under it. Anything captured here is a harness, not live data.
 */
import { setPeopleRepository, type PeopleRepository, type PersonRow } from '../../core/people';
import { MembersTabs } from './MembersTabs';
import { People } from './People';

const rows: PersonRow[] = [
  { key: 'm-1', memberId: 'm-1', userId: 'u-1', fullName: 'أحمد سيد إبراهيم', scoutCode: 'AS-1001', loginCode: 'L-4KQ8ZM', roleCode: 'member', hasRecord: true, hasAccount: true },
  { key: 'm-2', memberId: 'm-2', userId: null, fullName: 'يوسف طارق عبد الله', scoutCode: 'AS-1003', loginCode: null, roleCode: null, hasRecord: true, hasAccount: false },
  { key: 'u-3', memberId: null, userId: 'u-3', fullName: 'أ. منى سعيد', scoutCode: null, loginCode: 'L-RHZ96R', roleCode: 'unit_leader', hasRecord: false, hasAccount: true },
  { key: 'm-4', memberId: 'm-4', userId: 'u-4', fullName: 'مريم خالد حسن', scoutCode: 'AS-1004', loginCode: 'L-NXS465', roleCode: 'member', hasRecord: true, hasAccount: true },
];

const fixture: PeopleRepository = {
  isConfigured: true,
  async list() { return { ok: true as const, rows }; },
};

setPeopleRepository(fixture);

export function PeoplePreview() {
  // The bar lights its tab from the route and the harness lives at `#/dev/preview/people`, so the bar is told the address
  // the screen really sits at; without it the screenshot would show the registry lit over the people list.
  return (
    <>
      <MembersTabs at="/admin/people" />
      <People />
    </>
  );
}
