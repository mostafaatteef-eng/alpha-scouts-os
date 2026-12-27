import { beforeAll, describe, expect, it } from 'vitest';
import { initI18n } from '../../src/app/i18n';
import { countedUnit, shortfallText } from '../../src/core/programme';
import i18next from 'i18next';

/**
 * A counted phrase is built in one place, in the language's own rules.
 *
 * The defect this replaces: the same fact was written three ways — «ناقصتان شارتان», «ناقصك شهران», «ناقصة شارة واحدة»
 * — one of them with the adjective before the noun. Arabic changes the noun with the number (شهر واحد، شهران، 3 أشهر،
 * 11 شهرًا), so the forms live in the locales and every screen asks the same function for the sentence.
 */
let t: typeof i18next.t;

beforeAll(async () => {
  await initI18n('ar');
  t = i18next.getFixedT('ar');
});

describe('the counted phrase', () => {
  it('months: one, two, three to ten, eleven and above', () => {
    expect(countedUnit(t, 'months', 1)).toBe('شهر واحد');
    expect(countedUnit(t, 'months', 2)).toBe('شهران');
    expect(countedUnit(t, 'months', 3)).toBe('3 أشهر');
    expect(countedUnit(t, 'months', 5)).toBe('5 أشهر');
    expect(countedUnit(t, 'months', 11)).toBe('11 شهرًا');
  });

  it('badges: the same six forms, with the noun the badges take', () => {
    expect(countedUnit(t, 'badges', 1)).toBe('شارة واحدة');
    expect(countedUnit(t, 'badges', 2)).toBe('شارتان');
    expect(countedUnit(t, 'badges', 3)).toBe('3 شارات');
    expect(countedUnit(t, 'badges', 5)).toBe('5 شارات');
    expect(countedUnit(t, 'badges', 11)).toBe('11 شارة');
  });

  it('steps, and the zero form, which no chip uses but the function still answers', () => {
    expect(countedUnit(t, 'steps', 2)).toBe('خطوتان');
    expect(countedUnit(t, 'steps', 11)).toBe('11 خطوة');
    expect(countedUnit(t, 'months', 0)).toBe('مفيش شهور');
  });

  it('the chip is one neutral lead-in plus the counted phrase, never a hand-written sentence', () => {
    expect(shortfallText(t, 'months', 2)).toBe('متبقي: شهران');
    expect(shortfallText(t, 'badges', 1)).toBe('متبقي: شارة واحدة');
    expect(shortfallText(t, 'badges', 3)).toBe('متبقي: 3 شارات');
    expect(shortfallText(t, 'months', 11)).toBe('متبقي: 11 شهرًا');
  });
});
