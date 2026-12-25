/** This build and the machine it runs on, as main answers `app.info`. Nothing in it leaves the computer. */
export type AppInfo = {
  version: string;
  packaged: boolean;
  /** Running on made-up data: no Steam, no network, a profile of its own. */
  demo: boolean;
  electron: string;
  chromium: string;
  platform: string;
  /** Where this profile's files are. */
  profile: string;
  /** What encrypts saved sign-ins on this computer. */
  vault: VaultProtection;
};

/**
 * `keyring` is the desktop's own (KWallet, GNOME Keyring or any other Secret Service); `file` is a key
 * kept in the profile and readable by this user alone, which is what is left when no keyring answers.
 */
export type VaultProtection = { kind: 'keyring'; name: string } | { kind: 'file' };
