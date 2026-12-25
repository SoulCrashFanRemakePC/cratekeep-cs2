import { clientUserAgent } from './identity.js';
import { DESKTOP_VERSION } from './version.js';

/** This build's `User-Agent`. */
export function desktopUserAgent(): string {
  return clientUserAgent(DESKTOP_VERSION, process.platform, process.arch);
}
