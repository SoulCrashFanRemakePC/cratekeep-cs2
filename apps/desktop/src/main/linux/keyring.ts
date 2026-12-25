import { existsSync } from 'node:fs';
import type { App, SafeStorage } from 'electron';
import type { VaultProtection } from '../../shared/app-info.js';

/**
 * Which keyring encrypts saved sign-ins.
 *
 * Chromium picks one from the desktop's name, and on a desktop it does not know (Hyprland, sway, niri,
 * river, i3) it silently picks none at all: "basic text", a key everybody has. Those desktops very often
 * do run a Secret Service, so for them this asks for it by name before the app is ready, which is the
 * only moment the choice can be made. `--password-store=` on the command line always wins.
 */
const KNOWN_TO_CHROMIUM = /kde|plasma|gnome|unity|xfce|cinnamon|deepin|pantheon|ukui|lxqt|mate|budgie/i;

export function choosePasswordStore(app: Pick<App, 'commandLine'>, demo: boolean, env: NodeJS.ProcessEnv = process.env): void {
  if (process.platform !== 'linux' || app.commandLine.hasSwitch('password-store')) return;
  // The demo has no sign-ins, and must not ask anyone to unlock a keyring for them.
  if (demo) { app.commandLine.appendSwitch('password-store', 'basic'); return; }
  const desktop = `${env.XDG_CURRENT_DESKTOP ?? ''} ${env.DESKTOP_SESSION ?? ''}`;
  if (KNOWN_TO_CHROMIUM.test(desktop)) return;
  app.commandLine.appendSwitch('password-store', 'gnome-libsecret');
}

const KEYRING_NAMES: Readonly<Record<string, string>> = {
  gnome_libsecret: 'your system keyring (Secret Service)',
  kwallet: 'KWallet', kwallet5: 'KWallet', kwallet6: 'KWallet'
};

/** What is protecting sign-ins now. `basic_text` and `unknown` are no protection, so the file key is used instead. */
export function vaultProtection(storage: SafeStorage): VaultProtection {
  if (process.platform !== 'linux') return storage.isEncryptionAvailable() ? { kind: 'keyring', name: process.platform === 'win32' ? 'your Windows account' : 'your operating system' } : { kind: 'file' };
  const backend = storage.getSelectedStorageBackend();
  const name = KEYRING_NAMES[backend];
  return name !== undefined && storage.isEncryptionAvailable() ? { kind: 'keyring', name } : { kind: 'file' };
}

/** Whether a packaged copy is running from an AppImage, and from which file. */
export function appImagePath(env: NodeJS.ProcessEnv = process.env): string | null {
  const path = env.APPIMAGE;
  return path && existsSync(path) ? path : null;
}
