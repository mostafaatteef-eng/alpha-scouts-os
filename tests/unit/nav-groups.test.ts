import { describe, expect, it } from 'vitest';
import { PORTALS } from '../../src/app/portals';
import ar from '../../src/app/locales/ar.json';

/**
 * `Layout.tsx` prints a group heading wherever the group changes. Two shapes then print a heading twice, or a heading
 * that repeats the entry under it, and both were live on every admin screen: groups that were not contiguous in
 * `portals.ts` («المتابعة» and «البرنامج» each printed twice), and a group whose name equalled an entry inside it
 * («المخزون» over «المخزون»).
 *
 * This holds the rule as data, because that is where the mistake was: groups are contiguous, a group never shares its
 * name with an entry inside it. Hiding a lone group's heading was tried and rejected: with no separator, the lone
 * entry then reads as part of the group above it (المالية sat under الحوكمة والإعداد in the measured build).
 */
const label = (path: string): string | undefined => {
  let cursor: unknown = (ar as Record<string, unknown>).nav;
  for (const part of path.replace(/^nav\./, '').split('.')) {
    if (typeof cursor !== 'object' || cursor === null) return undefined;
    cursor = (cursor as Record<string, unknown>)[part];
  }
  return typeof cursor === 'string' ? cursor : undefined;
};

describe('portal navigation groups', () => {
  for (const [portalId, portal] of Object.entries(PORTALS)) {
    describe(portalId, () => {
      const grouped = portal.nav.filter((item) => item.group);

      it('keeps each group contiguous, so no heading is printed twice', () => {
        const seen: string[] = [];
        let previous: string | undefined;
        for (const item of portal.nav) {
          if (item.group && item.group !== previous) seen.push(item.group);
          previous = item.group;
        }
        expect(seen.filter((group, index) => seen.indexOf(group) !== index)).toEqual([]);
      });

      it('never gives a group the same name as an entry inside it', () => {
        expect(grouped.filter((item) => label(item.group!) === label(item.labelKey)).map((i) => `${i.group} = ${i.labelKey}`)).toEqual([]);
      });


      it('resolves every group label in Arabic', () => {
        expect(grouped.map((item) => label(item.group!)).filter((v) => !v)).toEqual([]);
      });
    });
  }
});
