import { describe, expect, it } from 'vitest';
import {
  addDays,
  cairoClock,
  cairoDay,
  cairoMidnightUtc,
  cairoOffsetMinutes,
  cairoWallToUtc,
  dayBoundsUtc,
  monthGrid,
  shiftMonth,
  startOfWeek,
  utcToCairoWall,
  weekDays,
  weekdayIndex,
} from '../../src/core/calendar/week';

/**
 * The calendar's arithmetic, and the two days a year that break naive date code.
 *
 * Egypt reinstated daylight saving in 2023: clocks move forward on the last Friday of April and back on the last
 * Thursday of October. Every expectation below is what a person in Cairo would read off a clock, computed through the
 * time zone rather than by adding +2 — because +2 is wrong for half the year.
 */
describe('Cairo\'s day', () => {
  it('is the day a person in Cairo is living, not the UTC date', () => {
    // 22:30 UTC on 23 April is 00:30 on 24 April in Cairo (DST, +3).
    expect(cairoDay('2026-04-23T22:30:00Z')).toBe('2026-04-24');
    expect(cairoClock('2026-04-23T22:30:00Z')).toBe('01:30');
    // 21:30 UTC is still the evening of the 23rd (23:30, +2 before the change).
    expect(cairoDay('2026-04-23T21:30:00Z')).toBe('2026-04-23');
    expect(cairoClock('2026-04-23T21:30:00Z')).toBe('23:30');
  });

  it('reads the offset from the time zone, so it is +2 in winter and +3 in summer', () => {
    expect(cairoOffsetMinutes(Date.parse('2026-01-15T12:00:00Z'))).toBe(120);
    expect(cairoOffsetMinutes(Date.parse('2026-07-15T12:00:00Z'))).toBe(180);
    // The last Friday of April 2026 is the 24th: the change happens at 00:00 local, which is 22:00 UTC on the 23rd.
    expect(cairoOffsetMinutes(Date.parse('2026-04-23T21:59:00Z'))).toBe(120);
    expect(cairoOffsetMinutes(Date.parse('2026-04-23T22:01:00Z'))).toBe(180);
    // The last Thursday of October 2026 is the 29th: 24:00 local is 21:00 UTC, and the clocks go back an hour.
    expect(cairoOffsetMinutes(Date.parse('2026-10-29T20:59:00Z'))).toBe(180);
    expect(cairoOffsetMinutes(Date.parse('2026-10-29T21:01:00Z'))).toBe(120);
  });

  it('reads the same wall clock twice on the night the clocks go back', () => {
    // 23:30 happened twice on 29 October 2026: once at +3 and once at +2. Both are 23:30 in Cairo, and a calendar that
    // hides that would silently move one of them.
    expect(cairoClock('2026-10-29T20:30:00Z')).toBe('23:30');
    expect(cairoClock('2026-10-29T21:30:00Z')).toBe('23:30');
    expect(cairoDay('2026-10-29T20:30:00Z')).toBe('2026-10-29');
    expect(cairoDay('2026-10-29T21:30:00Z')).toBe('2026-10-29');
    expect(cairoDay('2026-10-29T22:30:00Z')).toBe('2026-10-30');
  });
});

describe('where a Cairo day starts and ends', () => {
  it('starts at 22:00 UTC the evening before, on the day the clocks go forward', () => {
    // Cairo's 00:00 does not exist on 24 April 2026; the day begins at 01:00, which is 22:00 UTC on the 23rd.
    expect(cairoMidnightUtc('2026-04-24')).toBe('2026-04-23T22:00:00.000Z');
    expect(dayBoundsUtc('2026-04-24').to).toBe(cairoMidnightUtc('2026-04-25'));
    expect(dayBoundsUtc('2026-04-24').from).toBe('2026-04-23T22:00:00.000Z');
  });

  it('starts at 22:00 UTC in summer and 22:00 UTC in winter for an ordinary day', () => {
    expect(cairoMidnightUtc('2026-07-01')).toBe('2026-06-30T21:00:00.000Z');
    expect(cairoMidnightUtc('2026-01-10')).toBe('2026-01-09T22:00:00.000Z');
  });

  it('turns a typed Cairo wall clock into the instant to store, and back again', () => {
    expect(cairoWallToUtc('2026-12-27T17:00')).toBe('2026-12-27T15:00:00.000Z');
    expect(cairoWallToUtc('2026-07-01T17:00')).toBe('2026-07-01T14:00:00.000Z');
    expect(utcToCairoWall('2026-07-01T14:00:00.000Z')).toBe('2026-07-01T17:00');
    expect(utcToCairoWall(cairoWallToUtc('2026-10-29T23:30'))).toBe('2026-10-29T23:30');
  });
});

describe('weeks and months', () => {
  it('starts the week on the day the organisation chose, and Saturday is the default', () => {
    // 27 December 2026 is a Sunday.
    expect(weekdayIndex('2026-12-27')).toBe(0);
    expect(startOfWeek('2026-12-27', 6)).toBe('2026-12-26');
    expect(startOfWeek('2026-12-27', 0)).toBe('2026-12-27');
    expect(startOfWeek('2026-12-27', 1)).toBe('2026-12-21');
    expect(weekDays('2026-12-27', 6)).toEqual([
      '2026-12-26', '2026-12-27', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01',
    ]);
  });

  it('draws six weeks that cover the month, starting on the chosen day', () => {
    const grid = monthGrid('2026-12-27', 6);
    expect(grid).toHaveLength(6);
    expect(grid.every((row) => row.length === 7)).toBe(true);
    expect(grid[0][0]).toBe('2026-11-28');
    expect(grid[5][6]).toBe('2027-01-08');
    // Every day of December appears exactly once.
    const december = grid.flat().filter((day) => day.startsWith('2026-12'));
    expect(december).toHaveLength(31);
    expect(new Set(december).size).toBe(31);
  });

  it('moves a day and a month without drifting across a time zone', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(shiftMonth('2026-12-27', 1)).toBe('2027-01-01');
    expect(shiftMonth('2026-01-31', -1)).toBe('2025-12-01');
  });
});
