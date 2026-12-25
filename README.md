<picture>
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/banner-light.png">
  <img src="docs/assets/banner-dark.png" alt="Cratekeep. Your Counter-Strike storage, sorted. A free, open source app for Linux and Windows.">
</picture>

[**Website**](https://soulcrashfanremakepc.github.io/cratekeep-cs2/) &nbsp; [**Download**](https://github.com/SoulCrashFanRemakePC/cratekeep-cs2/releases/latest) &nbsp; [Install](#install) &nbsp; [Before you sign in](#before-you-sign-in) &nbsp; [Build it yourself](#build-it-yourself)

[![Checks](https://github.com/SoulCrashFanRemakePC/cratekeep-cs2/actions/workflows/ci.yml/badge.svg)](https://github.com/SoulCrashFanRemakePC/cratekeep-cs2/actions/workflows/ci.yml)
[![Latest release](https://img.shields.io/github/v/release/SoulCrashFanRemakePC/cratekeep-cs2?label=release&color=2C332B)](https://github.com/SoulCrashFanRemakePC/cratekeep-cs2/releases/latest)
[![Licence: AGPL-3.0](https://img.shields.io/badge/licence-AGPL--3.0-2C332B)](LICENSE)

Cratekeep is a desktop app for Counter-Strike 2 inventories, on Linux and Windows. It puts items away in
your storage units by rule, shows every item's price on six marketplaces side by side, works out trade-ups, and tells
you what your trading has actually made. It works with several Steam accounts at once, and everything it
knows stays on your computer.

<picture>
  <source media="(prefers-color-scheme: light)" srcset="docs/screenshots/crates-light.webp">
  <img src="docs/screenshots/crates-dark.webp" alt="The Crates page: six storage units drawn as bars, one opened with 40 cases picked to take out.">
</picture>

## What it does

**Crates.** Every storage unit on every account, drawn as its thousand places and coloured by what is
inside. Write rules such as "cases into Cases 01, then Cases 02" or "stickers under $2 into Stickers,
keeping one of each out". A rule shows what it would move before it moves anything, and can run by itself
when new items arrive. Open a crate to search it, pick what you want and take it out.

**Market.** About 24,000 items with their price on Steam, Skinport, CSFloat, Market.CSGO, Waxpeer and
LIS-SKINS, the cheapest marked, with sales and the week's movement. Watch items and set price alerts.

**Trade-ups.** Lay out a contract from what you hold or might buy. It gives the odds, the float of each
outcome, the cost, the average return after fees and the chance to gain, under the rules in force since
October 2025. It also searches your skins for contracts that gain on average.

**Profit.** Purchases matched to sales, first in, first out, from Steam's market history and CSFloat, with
anything you bought elsewhere added by hand. By month, by item, and as a CSV file.

**Inventory, listings, buy orders and trades.** Everything you hold with its price, float and pattern. List,
reprice, cancel, buy and transfer between your own accounts in bulk, on Steam and CSFloat. This is the
engine Cratekeep takes from [CSlytics](https://github.com/Xpar65/cslytics-desktop).

**On the desktop.** Tray icon, notifications, start at login, sign-ins protected by KWallet, GNOME Keyring or
Windows, five themes, and a search box for everything on Ctrl+K.

<details>
<summary><b>More pictures</b>: market, trade-ups, profit, inventory</summary>

<picture>
  <source media="(prefers-color-scheme: light)" srcset="docs/screenshots/market-light.webp">
  <img src="docs/screenshots/market-dark.webp" alt="The Market page: cases with a price from each of six marketplaces.">
</picture>

<picture>
  <source media="(prefers-color-scheme: light)" srcset="docs/screenshots/trade-ups-light.webp">
  <img src="docs/screenshots/trade-ups-dark.webp" alt="The Trade-ups page: ten skins going in, two that could come out, and what the contract returns on average.">
</picture>

<picture>
  <source media="(prefers-color-scheme: light)" srcset="docs/screenshots/profit-light.webp">
  <img src="docs/screenshots/profit-dark.webp" alt="The Profit page: what was made on sales, by month and by item.">
</picture>

<picture>
  <source media="(prefers-color-scheme: light)" srcset="docs/screenshots/inventory-light.webp">
  <img src="docs/screenshots/inventory-dark.webp" alt="The Inventory page: a list of skins with prices, one of them selected.">
</picture>

</details>

## Install

| System | File | How |
| --- | --- | --- |
| Arch, CachyOS, EndeavourOS, Manjaro | [`cratekeep-x64.pacman`](https://github.com/SoulCrashFanRemakePC/cratekeep-cs2/releases/latest/download/cratekeep-x64.pacman) | `sudo pacman -U cratekeep-x64.pacman` |
| Debian, Ubuntu, Mint | [`cratekeep-amd64.deb`](https://github.com/SoulCrashFanRemakePC/cratekeep-cs2/releases/latest/download/cratekeep-amd64.deb) | `sudo apt install ./cratekeep-amd64.deb` |
| Any other Linux | [`cratekeep-x86_64.AppImage`](https://github.com/SoulCrashFanRemakePC/cratekeep-cs2/releases/latest/download/cratekeep-x86_64.AppImage) | `chmod +x` it and open it |
| Windows 10 and 11 | [`cratekeep-setup-x64.exe`](https://github.com/SoulCrashFanRemakePC/cratekeep-cs2/releases/latest/download/cratekeep-setup-x64.exe) | Open it. It installs for you alone and needs no administrator |

**Windows warns the first time.** The installer is not signed, because a certificate costs money every year, so
Windows says it protected your PC. Press *More info*, then *Run anyway*. To check the file first, compare
`Get-FileHash cratekeep-setup-x64.exe` with `SHA256SUMS.txt`.

For 64-bit Intel and AMD computers. Each release also has a plain `tar.gz` and `SHA256SUMS.txt`. The files are
built from the tagged source by [this workflow](.github/workflows/release.yml), in the open.

There is no automatic update. To update, install a newer file over the old one; your data stays.

**To look around without signing in**, press *Try the demo* on the first page, or run `cratekeep --demo` on Linux.
The demo has made-up accounts and real prices, in a profile of its own.

## Before you sign in

> [!IMPORTANT]
> Cratekeep is new. It has been tested on made-up accounts and not yet on real ones. Start with a few cheap
> items, and [report what goes wrong](https://github.com/SoulCrashFanRemakePC/cratekeep-cs2/issues).

Sign in by QR code from the Steam mobile app, or with your password and a Steam Guard code. Cratekeep
never asks for a `shared_secret`, an `identity_secret` or a `.maFile`, and never stores your password.
Trade and listing confirmations stay on your phone.

Storage units and the rest of the game's inventory are read over the same connection the game itself
uses. While Cratekeep holds it, launching CS2 on that account takes it over, and Cratekeep waits.

Valve does not publish or support that connection, and does not endorse this app or any like it. Tools
of this kind have been in common use for years, but whether to use one on your account is your decision.

## Where your data is

Everything is under `~/.config/Cratekeep` on Linux and `%APPDATA%\Cratekeep` on Windows. Uninstalling leaves it there.

| File | What it holds |
| --- | --- |
| `credentials.enc.json` | Sign-ins, encrypted by your keyring, or by your Windows account. On a Linux with no keyring, by `vault.key` beside it, which protects a backup but not a computer someone else controls; Settings says which you have |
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
pnpm package     # the packages for the system you are on, in apps/desktop/dist
```

Packaging the pacman file needs `bsdtar` (`libarchive`). `pnpm catalogue` refreshes the item list that ships
inside the app. [CONTRIBUTING.md](CONTRIBUTING.md) says how the code is laid out.

## Licence and credits

GNU Affero General Public License, version 3 only: see [LICENSE](LICENSE). Cratekeep is a modified version
of CSlytics by Liam Cunneen, whose engine does the hard part; [NOTICE](NOTICE) lists what changed and what
else it is built on. Not affiliated with Valve, Steam or any marketplace.
