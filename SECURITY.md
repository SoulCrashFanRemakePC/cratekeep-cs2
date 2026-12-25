# Security

Cratekeep holds Steam sign-in tokens and, if you add one, a CSFloat API key. A flaw that could leak
them, or act on an account without its owner asking, is the most serious kind of bug it can have.

Report one privately with [Report a vulnerability](https://github.com/SoulCrashFanRemakePC/cratekeep-cs2/security/advisories/new), not in a public issue. Say
which version, what an attacker needs (a place on the network, a file on the machine, a crafted item or listing) and what they get.

What the app relies on:

- Sign-ins are encrypted by KWallet, GNOME Keyring or Windows (DPAPI) through Electron's `safeStorage`. On a
  Linux with neither keyring running they are encrypted with AES-256-GCM under a random key in the profile, readable by the user
  alone, and Settings says so.
- The window has no network access: its content policy allows only its own files, and every request is made
  by the main process to a fixed list of hosts.
- The packaged program cannot be run as Node, ignores `NODE_OPTIONS`, and refuses a debugger on the command line.
- Nothing downloads or runs code. There is no updater.

A copy that asks for a Steam Guard secret or a `.maFile` is not Cratekeep.
