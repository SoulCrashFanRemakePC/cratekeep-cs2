import { amber } from './amber.js';
import { blackout } from './blackout.js';
import { depot } from './depot.js';
import { manifest } from './manifest.js';
import { neon } from './neon.js';
import type { Theme } from './palette.js';

export { PALETTE_TOKENS, type Palette, type PaletteToken, type Theme } from './palette.js';

/**
 * Every theme this build ships, in the order Settings lists them.
 *
 * To add one: copy `manifest.ts` or `depot.ts` to a new file, give it a new `id`, label, description,
 * scheme and values (spreading another theme's palette and overriding a few tokens is a whole
 * theme), then add the id below and the theme to `THEMES`. Settings lists it with a preview drawn
 * in its own colours, `settings.json` accepts its id, and the window's caption buttons follow it.
 * Nothing else changes: no stylesheet names a theme. `theme-palettes.test.ts` holds every theme to
 * the same contrast floor the dark theme was designed to, and to solid window colours.
 *
 * An id is stored in `settings.json`, so it never changes once shipped. A build that reads an id it
 * does not know — written by a newer build — shows the default rather than refusing the file.
 */
export const THEME_IDS = ['depot', 'manifest', 'blackout', 'amber', 'neon'] as const;
export type ThemeId = typeof THEME_IDS[number];

export const THEMES: Readonly<Record<ThemeId, Theme>> = { depot, manifest, blackout, amber, neon };

/** Which theme stands in for each way the desktop can lean, under "Match the desktop". */
export const SYSTEM_THEMES: Readonly<Record<Theme['scheme'], ThemeId>> = { dark: 'depot', light: 'manifest' };

/** What a person chooses in Settings: a theme, or whichever one the desktop asks for. */
export const THEME_PREFERENCES = ['system', ...THEME_IDS] as const;
export type ThemePreference = typeof THEME_PREFERENCES[number];

/** The house look, and what a profile with no `settings.json` opens in. */
export const DEFAULT_THEME_PREFERENCE: ThemePreference = 'depot';

export function resolveTheme(preference: ThemePreference, systemPrefersDark: boolean): Theme {
  if (preference === 'system') return THEMES[SYSTEM_THEMES[systemPrefersDark ? 'dark' : 'light']];
  return THEMES[preference];
}

/**
 * The colours main paints outside the page: the window behind it before the first paint, and the
 * strip Electron draws minimise, maximise and close on. Taken from the palette, so a theme states
 * them once; each must be a solid colour, which the theme test checks.
 */
export function windowChrome(theme: Theme): { background: string; titlebar: string; symbols: string } {
  return {
    background: theme.palette['--cs-bg'],
    titlebar: theme.palette['--cs-titlebar-bg'],
    symbols: theme.palette['--cs-titlebar-text']
  };
}
