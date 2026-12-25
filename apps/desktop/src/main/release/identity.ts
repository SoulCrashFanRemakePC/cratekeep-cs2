import { join } from 'node:path';

/**
 * The installed app's identity. The profile folder holds each person's trading record and saved
 * sign-ins, so none of this may change once a build is in use.
 *
 * No Electron import: the pure half, so a unit test can read it.
 */
export const APP_ID = 'io.github.soulcrashfanremakepc.Cratekeep';
/** What 1.0.0 and 1.0.1 called themselves, before there was an address to be named after. */
export const OLD_APP_ID = 'io.github.cratekeep.Cratekeep';
export const SOURCE_URL = 'https://github.com/SoulCrashFanRemakePC/cratekeep-cs2';
export const PRODUCT_NAME = 'Cratekeep';
/** What the window and the launcher entry both call themselves, so a dock groups them. */
export const WM_CLASS = 'cratekeep';

/** The folder under `~/.config` a packaged copy keeps its profile in. */
export const PACKAGED_PROFILE_FOLDER = 'Cratekeep';
export const DEMO_PROFILE_FOLDER = 'Cratekeep Demo';

/**
 * Where a copy keeps its profile, or `null` to leave Electron's own choice.
 *
 * A packaged copy is pinned so that no later rename in a manifest can move it, and the demo always has
 * a folder of its own: made-up accounts must never sit beside real ones. `--user-data-dir` wins.
 */
export function profileDirectory(options: { packaged: boolean; explicitUserDataDir: boolean; appData: string; demo: boolean }): string | null {
  if (options.explicitUserDataDir) return null;
  if (options.demo) return join(options.appData, DEMO_PROFILE_FOLDER);
  return options.packaged ? join(options.appData, PACKAGED_PROFILE_FOLDER) : null;
}

/** The `User-Agent` every price list and the item catalogue is asked with: which app, and nothing about who. */
export function clientUserAgent(version: string, platform: string, arch: string): string {
  return `${PRODUCT_NAME}/${version} (${platform}; ${arch}; open source inventory manager)`;
}
