import type { App } from 'electron';
import { PRODUCT_NAME } from '../release/identity.js';

/**
 * Starting with Windows: a value under the person's own `Run` key, which Task Manager and Settings
 * list as a startup app and can switch off. `installer/installer.nsh` removes it by the same name.
 */
export function setWindowsLogin(app: Pick<App, 'setLoginItemSettings'>, enabled: boolean, executable = process.execPath): void {
  app.setLoginItemSettings({ openAtLogin: enabled, name: PRODUCT_NAME, path: executable, args: ['--hidden'] });
}
