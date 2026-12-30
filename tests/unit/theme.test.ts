import { describe, expect, it } from 'vitest';
import {
  THEME_STORAGE_KEY,
  isThemePreference,
  nextPreference,
  readThemePreference,
  resolveTheme,
  systemPrefersDark,
  writeThemePreference,
} from '../../src/core/theme';

/**
 * The theme's own rules. What is checked here is the part that decides what a person sees on the next visit: the
 * stored preference, the device preference when they chose "follow the device", and that a broken storage or a
 * missing `matchMedia` falls back instead of throwing.
 */
describe('theme', () => {
  it('resolves the three preferences', () => {
    expect(resolveTheme('light', true)).toBe('light');
    expect(resolveTheme('dark', false)).toBe('dark');
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme('system', false)).toBe('light');
  });

  it('cycles light, dark, follow the device, and back', () => {
    expect(nextPreference('light')).toBe('dark');
    expect(nextPreference('dark')).toBe('system');
    expect(nextPreference('system')).toBe('light');
  });

  it('reads what was stored, and only what was stored', () => {
    const storage = { getItem: (key: string) => (key === THEME_STORAGE_KEY ? 'dark' : null) };
    expect(readThemePreference(storage)).toBe('dark');
  });

  it('opens light when nothing was stored, whatever the device asks for', () => {
    // The owner's decision on 30 December: light is the first impression, dark is a choice from the toggle. `system`
    // remains a choice someone can make, and once made it is stored and wins.
    expect(readThemePreference({ getItem: () => null })).toBe('light');
    expect(readThemePreference(null)).toBe('light');
  });

  it('ignores a value that is not one of the three', () => {
    expect(readThemePreference({ getItem: () => 'sepia' })).toBe('light');
    expect(isThemePreference('sepia')).toBe(false);
    expect(isThemePreference('system')).toBe(true);
  });

  it('survives a storage that throws, which is what a browser with storage disabled does', () => {
    const throwing = {
      getItem: () => {
        throw new Error('denied');
      },
    };
    expect(readThemePreference(throwing)).toBe('system');
    expect(() =>
      writeThemePreference(
        {
          setItem: () => {
            throw new Error('denied');
          },
        },
        'dark',
      ),
    ).not.toThrow();
  });

  it('writes the preference under one key', () => {
    const written: Record<string, string> = {};
    writeThemePreference({ setItem: (k: string, v: string) => void (written[k] = v) }, 'dark');
    expect(written[THEME_STORAGE_KEY]).toBe('dark');
  });

  it('treats a missing or broken matchMedia as "not dark"', () => {
    expect(systemPrefersDark(null)).toBe(false);
    expect(systemPrefersDark({})).toBe(false);
    expect(systemPrefersDark({ matchMedia: () => ({ matches: true }) })).toBe(true);
    expect(
      systemPrefersDark({
        matchMedia: () => {
          throw new Error('unsupported');
        },
      }),
    ).toBe(false);
  });
});
