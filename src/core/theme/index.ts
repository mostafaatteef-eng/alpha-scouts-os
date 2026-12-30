/**
 * The theme, as a preference and as a resolved value.
 *
 * Three states, not two: "follow the device" is what most people mean, and a two-state toggle that silently stops
 * following the device is a setting nobody asked for. The preference is stored; the resolved theme is what the
 * document gets, and it changes when the device does.
 *
 * Nothing here touches React, so the same rules can be tested without a browser and the HTML can apply the stored
 * preference before the first paint (see the script in `index.html`): a theme applied after the bundle loads is a
 * white flash on every visit.
 */

export type ThemePreference = 'light' | 'dark' | 'system';
export type ResolvedTheme = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'asos:theme';

/** The page background per theme, for the browser's own chrome (the address bar on a phone). */
const THEME_COLOR: Record<ResolvedTheme, string> = {
  light: '#faf7f3',
  dark: '#0f1b1c',
};

export function isThemePreference(value: unknown): value is ThemePreference {
  return value === 'light' || value === 'dark' || value === 'system';
}

/**
 * What the person chose.
 *
 * Nothing stored means light, not "follow the device": a phone set to dark used to open the portal dark, and the owner
 * asked for light as the first impression with dark available from the toggle. `system` is still a choice someone can
 * make, and a stored choice - either way - is what wins.
 */
export function readThemePreference(storage: Pick<Storage, 'getItem'> | null | undefined): ThemePreference {
  try {
    const stored = storage?.getItem(THEME_STORAGE_KEY);
    return isThemePreference(stored) ? stored : 'light';
  } catch {
    // Storage can throw when it is disabled. The preference then simply does not persist.
    return 'light';
  }
}

export function writeThemePreference(
  storage: Pick<Storage, 'setItem'> | null | undefined,
  preference: ThemePreference,
): void {
  try {
    storage?.setItem(THEME_STORAGE_KEY, preference);
  } catch {
    /* a blocked storage is not a reason to fail the screen */
  }
}

/** Whether the device asks for a dark interface. Absent or throwing `matchMedia` means light. */
export function systemPrefersDark(win: { matchMedia?: (query: string) => { matches: boolean } } | null | undefined): boolean {
  try {
    return Boolean(win?.matchMedia?.('(prefers-color-scheme: dark)').matches);
  } catch {
    return false;
  }
}

export function resolveTheme(preference: ThemePreference, deviceIsDark: boolean): ResolvedTheme {
  if (preference === 'system') return deviceIsDark ? 'dark' : 'light';
  return preference;
}

/** Light → dark → follow the device → light. The order is the order of the three states in the button's label. */
export function nextPreference(current: ThemePreference): ThemePreference {
  if (current === 'light') return 'dark';
  if (current === 'dark') return 'system';
  return 'light';
}

/** Put the resolved theme on the document, and tell the browser chrome what colour it is now. */
export function applyTheme(doc: Document, theme: ResolvedTheme): void {
  doc.documentElement.setAttribute('data-theme', theme);
  const meta = doc.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', THEME_COLOR[theme]);
}
