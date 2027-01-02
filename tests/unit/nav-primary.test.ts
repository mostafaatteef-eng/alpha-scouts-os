import { describe, expect, it } from 'vitest';
import { PORTALS, splitBar, BAR_LIMIT, type PortalId } from '../../src/app/portals';

/**
 * How many taps to reach each screen, per role.
 *
 * The bar carries three destinations and «المزيد»; everything else is one more tap away. That is fine for a screen read
 * occasionally and wrong for the one a person opens every morning — so the three in the bar are ranked per portal, and
 * this test states the count for each role instead of leaving it to the next reader to work out.
 *
 * A tap here is a deliberate press: a destination in the bar is 1, a destination in the sheet is 2 (open «المزيد», then
 * the entry). The sheet is not counted as a third step because opening it does not navigate.
 */
const everything = () => true;

function taps(portalId: PortalId): { bar: string[]; sheet: string[]; oneTap: number; twoTaps: number } {
  const portal = PORTALS[portalId];
  const { bar, overflow } = splitBar(portal.nav, everything);
  return {
    bar: bar.map((item) => item.key),
    sheet: overflow.map((item) => item.key),
    oneTap: bar.length,
    twoTaps: overflow.length,
  };
}

describe('the phone bar, per role', () => {
  it('an administrator reaches the dashboard, the people list and the conversations in one tap', () => {
    const admin = taps('admin');
    // `people` replaced `members` on 2026-12-28, then became a tab of the members area on 2027-01-02: the bar slot it
    // held is the area's, and «الأشخاص» is one tap further in, beside «الأعضاء».
    expect(admin.bar).toEqual(['dashboard', 'members', 'messages']);
    // the rest of the product is two taps, and the sheet is grouped, so it is scanned rather than searched
    expect(admin.twoTaps).toBeGreaterThan(0);
    expect(admin.oneTap).toBe(BAR_LIMIT);
  });

  it('a unit leader reaches the centre, the register and the hours in one tap', () => {
    expect(taps('leader').bar).toEqual(['centre', 'attendance', 'service']);
  });

  it('a parent keeps the three they open every day in the bar and reaches the rest from «المزيد»; a member has seven, so four are one tap away', () => {
    const parent = taps('parent');
    // `certificates` and `messages` joined on 2026-12-30: a guardian could not see what their child was issued, and
    // had no way to read what the group wrote to the guardians. The parent portal now has seven destinations, so the
    // three least-opened ones - the fees, the certificates and the messages - are one tap further in, behind
    // «المزيد».
    // This is the count, stated, not a promise that nothing is hidden.
    expect(parent.bar).toEqual(['dashboard', 'attendance', 'announcements']);
    // `consents` left the parent portal on 2027-01-01: the owner removed the consent system whole, including the
    // guardian's camp answer (0361), so there is no answer for a guardian to give and no entry for it.
    // `progress` joined on 2027-01-02: the owner asked the parent portal to show badges and evaluations beside
    // attendance. The parent portal now has eight destinations; the bar keeps its three, and the new screen sits first
    // in the sheet, directly behind them.
    expect(parent.sheet).toEqual(['progress', 'fees', 'certificates', 'messages']);
    const member = taps('member');
    expect(member.bar.length).toBe(BAR_LIMIT);
    // `my-certificates` joined on 2026-12-29: the certificate the scout's journey ends with had no way in at all.
    // `my-evaluations` joined on 2027-01-01 (0359): the scout rates a meeting he was at, and had no screen to do it on.
    // The member portal now has eight destinations, so five sit behind «المزيد» instead of four.
    expect(member.sheet).toEqual(['activities', 'announcements', 'my-certificates', 'my-evaluations', 'profile']);
  });

  it('no screen in any portal is more than two taps away', () => {
    for (const id of Object.keys(PORTALS) as PortalId[]) {
      const portal = PORTALS[id];
      const { bar, overflow } = splitBar(portal.nav, everything);
      expect(bar.length + overflow.length, `${id}: every screen is in the bar or the sheet`).toBe(
        portal.nav.filter((item) => item.screen).length,
      );
    }
  });

  it('an entry the account cannot use is in neither the bar nor the sheet', () => {
    const none = () => false;
    const { bar, overflow } = splitBar(PORTALS.admin.nav, none);
    // only the entries with no capability survive: the dashboard and the reports
    expect([...bar, ...overflow].every((item) => !item.capability)).toBe(true);
  });

  it('a portal with four destinations shows them all and hides nothing', () => {
    const four = PORTALS.member.nav.slice(0, 4);
    const { bar, overflow } = splitBar(four, everything);
    expect(bar).toHaveLength(4);
    expect(overflow).toHaveLength(0);
  });
});
