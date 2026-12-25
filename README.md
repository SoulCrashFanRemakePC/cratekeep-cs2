# Cratekeep

A free, open source desktop app for Counter-Strike 2 inventories on Linux. It keeps your storage
units sorted by rule, shows every item's price on six marketplaces side by side, works out trade-ups,
and tells you what your trading has actually made. It works with several Steam accounts at once, and
everything it knows stays on your computer.

![Crates: each storage unit drawn as its thousand places](docs/screenshots/crates.png)

![Inventory: what you hold, what it is worth and what you can do with it](docs/screenshots/inventory.png)

## What it does

- **Crates.** Every storage unit on every account, drawn as its thousand places and coloured by what
  is inside. Write rules such as "cases into Cases 01, then Cases 02" or "stickers under $2 into
  Stickers, keeping one of each out". A rule shows what it would move before it moves anything, and can
  run by itself when new items arrive. Open a crate to search what is in it, pick what you want and take it out.
- **Market.** About 24,000 items with their price on Steam, Skinport, CSFloat, Market.CSGO, Waxpeer and
  LIS-SKINS, the cheapest marked, with sales and the week's movement. Watch items and set price alerts.
- **Trade-ups.** Lay out a contract from what you hold or might buy. It gives the odds, the float of each
  outcome, the cost, the average return after fees and the chance to gain, under the rules in force since
  October 2025. It also searches your skins for contracts that gain on average.
- **Profit.** Purchases matched to sales, first in, first out, from Steam's market history and CSFloat,
  with anything you bought elsewhere added by hand. By month, by item, and as a CSV file.
- **Inventory, listings, buy orders, trades, the in-game store.** Everything you hold with its price, by name or as tiles. List, reprice, cancel, buy and transfer
  in bulk on Steam and CSFloat. This is the engine Cratekeep takes from
  [CSlytics](https://github.com/Xpar65/cslytics-desktop).
- **On the desktop.** Tray icon, notifications, start at login, KWallet or GNOME Keyring for sign-ins, five
  themes, and a search box for everything on Ctrl+K.

## Install

| System | File | How |
| --- | --- | --- |
| Arch, CachyOS, EndeavourOS, Manjaro | `cratekeep-x64.pacman` | `sudo pacman -U cratekeep-x64.pacman` |
| Debian, Ubuntu, Mint | `cratekeep-amd64.deb` | `sudo apt install ./cratekeep-amd64.deb` |
| Anything else | `cratekeep-x86_64.AppImage` | `chmod +x` it and open it |

There is no automatic update. To update, install a newer file over the old one; your data stays.

**To look around without signing in**, run `cratekeep --demo`, or press *Try the demo* on the first page.
The demo has made-up accounts and real prices, in a profile of its own.

## Signing in

Sign in by QR code from the Steam mobile app, or with your password and a Steam Guard code. Cratekeep
never asks for a `shared_secret`, an `identity_secret` or a `.maFile`, and never stores your password.
Trade and listing confirmations stay on your phone.

Storage units and the rest of the game's inventory are read over the same connection the game itself
uses. While Cratekeep holds it, launching CS2 on that account takes it over, and Cratekeep waits.

Valve does not publish or support that connection, and does not endorse this app or any like it. Tools
of this kind have been in common use for years, but whether to use one on your account is your decision.

## Where your data is

Everything is under `~/.config/Cratekeep`:

| File | What it holds |
| --- | --- |
| `credentials.enc.json` | Sign-ins, encrypted by your keyring. Without a keyring, by `vault.key` beside it, which protects a backup but not a computer someone else controls; Settings says which you have |
| `trading.sqlite` | What Steam and CSFloat said, and everything you asked the app to do |
| `library.sqlite` | Your rules, saved contracts, purchases, watched items and alerts |
| `market.sqlite` | Prices. Safe to delete |

There is no Cratekeep server, account, telemetry or crash reporting. The app contacts only:

- Steam, its image servers and the CS2 Game Coordinator
- the price lists of Skinport, CSFloat, Market.CSGO, Waxpeer and LIS-SKINS, whole and once an hour, which tells them
  nothing about what you own
- `csfloat.com` for your CSFloat account, if you connect one
- `raw.githubusercontent.com` for the item list and some pictures
- `open.er-api.com` for the day's exchange rates

## What to know about the figures

- Inventory value is the middle of Steam's lowest listing and highest buy order, unless you choose a
  marketplace in Settings. The Steam column on the Market page comes from Waxpeer's list, which can run
  some hours behind Steam.
- Valve does not publish the odds within a case's knives and gloves. Trade-ups from Covert skins assume an
  even chance of each, and say so.
- A sale whose purchase is not on record counts as money received and not as profit.
- Steam's market history is read a few pages at a time, so a long one takes a while to come in whole.
- A trade-up is finished in the game. Cratekeep takes the skins out of storage for you and stops there,
  because the contract cannot be undone.

## Build it yourself

Needs Node 22.13 or later and pnpm 10.

```sh
pnpm install
pnpm demo        # build and open the demo
pnpm dev         # run with reload, against a development profile
pnpm test        # the tests
pnpm typecheck
pnpm package     # AppImage, pacman, deb and tar.gz in apps/desktop/dist
```

Packaging the pacman file needs `bsdtar` (`libarchive`). `pnpm catalogue` refreshes the item list that ships
inside the app. [CONTRIBUTING.md](CONTRIBUTING.md) says how the code is laid out.

## Licence and credits

GNU Affero General Public License, version 3 only: see [LICENSE](LICENSE). Cratekeep is a modified version
of CSlytics by Liam Cunneen, whose engine does the hard part; [NOTICE](NOTICE) lists what changed and what
else it is built on. Not affiliated with Valve, Steam or any marketplace.
