# Working on Cratekeep

## Layout

```
apps/desktop            the Electron app
  src/main              windows, tray, settings, prices, and workshop/ (rules, trade-ups, profit, market)
  src/renderer          the interface (React); cratekeep.css and features/{crates,market,tradeups,profit}
  src/shared            what the two say to each other, and the themes
packages/engine         the trading engine: the only writer of trading.sqlite
packages/ports          what the engine needs from Steam and CSFloat, as interfaces
packages/adapters-*     those interfaces, for real
packages/demo-steam     those interfaces, made up: the demo
packages/catalogue      item names, floats, pictures and collections, from CSGO-API
packages/market-data    marketplaces' price lists, the price cache, valuation
packages/runtime        commands in, answers out
tests                   run with pnpm test
```

The engine records what a person wants, looks at what is so, and closes the gap; it re-checks before it
repeats anything, so a lost reply never lists or moves an item twice. New features should ask it to do things
with an ordinary command and never reach Steam on their own.

## House rules

- Colour in the interface is data: rarity, wear, kinds of thing, money. Everything else is neutral.
- A price that is not known is `null` and is left out and said to be. It is never zero.
- Anything that moves or sells items shows what it will do first.
- `pnpm typecheck` and `pnpm test` pass before a change goes in. Try it with `pnpm demo`.

Some comments cite `cslytics-app-docs`, the private notes of the project this grew from. They are not public.

## Releasing

1. Put the new version in `package.json` and `apps/desktop/package.json`, and what changed at the top of `CHANGELOG.md`.
2. Push that to `main`, then press *Run workflow* on the [Release](https://github.com/SoulCrashFanRemakePC/cratekeep-cs2/actions/workflows/release.yml) page. It builds the packages, installs and
   clicks through each on the system it is for (`scripts/try-packaged.mjs`, `scripts/try-windows-installer.ps1`), then tags and publishes that version.

The website is `docs/`, served as it is. Its pictures are taken from `pnpm demo`.

If you publish builds of a version of your own, give it another name, and change `APP_ID` in `apps/desktop/src/main/release/identity.ts` and
`appId` and `desktopName` in `electron-builder.config.mjs` to a name you control.
