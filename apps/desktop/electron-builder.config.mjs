// @ts-check
/**
 * The packages, for the system this runs on. Linux: an AppImage that runs anywhere, a pacman package
 * for Arch and what is built on it, a .deb, and a plain archive. Windows: one installer.
 *
 * `appId`, `productName` and the profile folder must match `src/main/release/identity.ts`; the profile
 * holds each person's trading record, so none of them changes once a build is in use. There is no
 * update feed: a new version is installed by whoever installed the last one.
 */

/** @type {import('electron-builder').Configuration} */
const config = {
  appId: 'io.github.soulcrashfanremakepc.Cratekeep',
  productName: 'Cratekeep',
  copyright: 'Copyright © Liam Cunneen and the Cratekeep contributors',
  directories: { output: process.env.CRATEKEEP_PACKAGE_DIR?.trim() || 'dist' },
  // The build output and the runtime icon and catalogue; the manifest comes on its own. Dependencies
  // are the manifest's `dependencies`, which are exactly what main loads at runtime.
  files: ['out/**/*', 'resources/**/*'],
  extraFiles: [{ from: '../../LICENSE', to: 'LICENSE.cratekeep.txt' }, { from: '../../NOTICE', to: 'NOTICE.cratekeep.txt' }],
  // `desktopName` is what Wayland knows the window by, and so has to be the name of the installed `.desktop` file.
  extraMetadata: { name: 'cratekeep', productName: 'Cratekeep', desktopName: 'io.github.soulcrashfanremakepc.Cratekeep.desktop' },
  // Nothing here is native: SQLite is `node:sqlite`, built into Electron's Node.
  npmRebuild: false,
  asar: true,
  electronLanguages: ['en-US', 'en-GB'],
  // The packaged program is this app and nothing else: it is not a Node to run a script with, takes no
  // debugger from the outside, and loads its code from its own archive only.
  electronFuses: {
    runAsNode: false,
    enableNodeOptionsEnvironmentVariable: false,
    enableNodeCliInspectArguments: false,
    onlyLoadAppFromAsar: true
  },
  // The current AppImage runtime carries its own FUSE client, so the file runs without `fuse2` installed.
  toolsets: { appimage: '1.0.3' },
  // For the person who runs it and nobody else, so it asks for no administrator. It is not signed, which
  // Windows says out loud the first time; the site and the README explain what to press.
  win: { target: [{ target: 'nsis', arch: ['x64'] }], icon: 'resources/icon.png' },
  nsis: {
    oneClick: true,
    perMachine: false,
    artifactName: 'cratekeep-setup-${arch}.${ext}',
    shortcutName: 'Cratekeep',
    createDesktopShortcut: true,
    deleteAppDataOnUninstall: false,
    differentialPackage: false,
    include: 'installer/installer.nsh'
  },
  linux: {
    target: ['AppImage', 'pacman', 'deb', 'tar.gz'].map((target) => ({ target, arch: ['x64'] })),
    executableName: 'cratekeep',
    syncDesktopName: true,
    icon: 'build/icons',
    category: 'Utility',
    packageCategory: 'games',
    synopsis: 'Counter-Strike 2 inventory, storage and trading',
    description: 'Sort storage units by rule, compare marketplaces, plan trade-ups and see what your trading made. Works with several Steam accounts and keeps everything on this computer.',
    maintainer: 'SoulCrashFanRemakePC <367621560+SoulCrashFanRemakePC@users.noreply.github.com>',
    vendor: 'Cratekeep contributors',
    // No version in the name: a script, a shortcut or a login entry that points at the file outlives an update.
    artifactName: 'cratekeep-${arch}.${ext}',
    desktop: {
      entry: { Name: 'Cratekeep', GenericName: 'CS2 inventory manager', Keywords: 'cs2;counter-strike;steam;inventory;skins;storage;trade;csfloat;', StartupWMClass: 'cratekeep', StartupNotify: 'true', Actions: 'Demo;' },
      desktopActions: { Demo: { Name: 'Open the demo', Exec: 'cratekeep --demo' } }
    }
  },
  // pacman keeps a description to one line, where a .deb has a short one and a long one under it.
  pacman: { fpm: ['--description=Counter-Strike 2 inventory, storage and trading'], depends: ['alsa-lib', 'gtk3', 'libnotify', 'libsecret', 'libxss', 'nss', 'xdg-utils'], compression: 'zstd' },
  deb: { depends: ['libgtk-3-0t64 | libgtk-3-0', 'libnotify4', 'libnss3', 'libxss1', 'libxtst6', 'xdg-utils', 'libatspi2.0-0t64 | libatspi2.0-0', 'libuuid1', 'libsecret-1-0', 'libasound2t64 | libasound2'] },
  publish: null
};

export default config;
