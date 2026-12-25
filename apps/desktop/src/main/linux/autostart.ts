import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { APP_ID, OLD_APP_ID, PRODUCT_NAME } from '../release/identity.js';
import { appImagePath } from './keyring.js';

/**
 * Starting with the session, the way every desktop on Linux agrees on: a `.desktop` file in
 * `~/.config/autostart`. Electron's own login-item call does nothing here.
 */
export function autostartFile(env: NodeJS.ProcessEnv = process.env): string {
  return join(env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'autostart', `${APP_ID}.desktop`);
}

/** A path as the `Exec` key wants it: quoted, with the characters it reserves escaped. */
function quoted(path: string): string {
  return `"${path.replace(/(["`$\\])/g, '\\$1').replace(/%/g, '%%')}"`;
}

export function autostartEntry(executable: string): string {
  return [
    '[Desktop Entry]', 'Type=Application', `Name=${PRODUCT_NAME}`, 'Comment=Storage rules and price alerts in the background',
    `Exec=${quoted(executable)} --hidden`, 'Icon=cratekeep', 'Terminal=false', 'X-GNOME-Autostart-enabled=true', ''
  ].join('\n');
}

export function writeAutostart(enabled: boolean, executable = appImagePath() ?? process.execPath, file = autostartFile()): void {
  if (!enabled) {
    rmSync(file, { force: true });
    return;
  }
  mkdirSync(join(file, '..'), { recursive: true });
  writeFileSync(file, autostartEntry(executable), { encoding: 'utf8', mode: 0o644 });
}

/** The entry an older version wrote goes under the new name, so that switching it off in Settings still switches it off. */
export function moveOldAutostart(file = autostartFile(), executable = appImagePath() ?? process.execPath): boolean {
  const old = join(dirname(file), `${OLD_APP_ID}.desktop`);
  if (!existsSync(old)) return false;
  rmSync(old, { force: true });
  writeAutostart(true, executable, file);
  return true;
}
