import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { attributeValue, wearTier, type CatalogueEntry, type StoredGeneration } from '@cratekeep/catalogue';
import type { MarketDataStore } from '@cratekeep/market-data';
import type { DemoAccount, DemoFile, DemoItem } from '@cratekeep/demo-steam';
import { Library, LIBRARY_FILE } from '../workshop/library.js';
import { EMPTY_MATCH } from '../../shared/workshop.js';

/**
 * The demo's profile: two made-up traders with full storage units, a year of buying and selling, and a
 * few storage rules, written once into a folder of its own. Prices are the real ones, read from the
 * same public lists as always; the people and what they own are invented.
 */
export function seedDemoProfile(userData: string, bundle: string): void {
  const file = join(userData, 'demo-steam.json');
  if (existsSync(file)) return;
  mkdirSync(userData, { recursive: true });
  const generation = JSON.parse(gunzipSync(readFileSync(bundle)).toString('utf8')) as StoredGeneration;
  const world = buildDemo(generation.entries, new Date());
  writeFileSync(file, JSON.stringify(world), 'utf8');
  const library = Library.open(join(userData, LIBRARY_FILE));
  const now = new Date().toISOString();
  const [main, alt] = world.accounts as [DemoAccount, DemoAccount];
  const unit = (account: DemoAccount, label: string): string => account.units.find((entry) => entry.label === label)!.id;
  library.saveRule({ id: null, name: 'Cases', accountId: main.id, casketIds: [unit(main, 'Cases 01'), unit(main, 'Cases 02')], match: { ...EMPTY_MATCH, categories: ['Container'] }, keep: 0, auto: false }, now);
  library.saveRule({ id: null, name: 'Stickers under $2', accountId: main.id, casketIds: [unit(main, 'Stickers')], match: { ...EMPTY_MATCH, categories: ['Sticker'], maxCents: 200 }, keep: 1, auto: false }, now);
  library.saveRule({ id: null, name: 'Trade-up fodder', accountId: main.id, casketIds: [unit(main, 'Trade-up fodder')], match: { ...EMPTY_MATCH, rarities: ['Mil-Spec Grade', 'Restricted'], maxCents: 300 }, keep: 0, auto: false }, now);
  library.addLot({ name: '★ Karambit | Doppler (Factory New)', quantity: 1, unitCents: 98_500, currency: 'USD', boughtAt: '2026-03-14', note: 'Trade with a friend' });
  for (const name of ['Fever Case', 'AK-47 | Redline (Field-Tested)', 'Kilowatt Case']) library.watch(name, true, now);
  library.addAlert({ name: 'AK-47 | Redline (Field-Tested)', venue: 'lowest', direction: 'below', cents: 1_500 }, now);
  void alt;
  library.close();
}

/** The same numbers every time, so a screenshot, a test and a bug report are all of one world. */
function generator(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6D2B79F5) >>> 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296;
  };
}

type Want = { name: string; count: number; unit?: string; float?: [number, number] };

const MAIN: Want[] = [
  { name: 'Kilowatt Case', count: 412, unit: 'Cases 01' }, { name: 'Dreams & Nightmares Case', count: 286, unit: 'Cases 01' }, { name: 'Recoil Case', count: 240, unit: 'Cases 01' },
  { name: 'Revolution Case', count: 318, unit: 'Cases 02' }, { name: 'Fracture Case', count: 120, unit: 'Cases 02' }, { name: 'Clutch Case', count: 64, unit: 'Cases 02' },
  { name: 'Fever Case', count: 38 }, { name: 'Gallery Case', count: 24 }, { name: 'Kilowatt Case', count: 31 }, { name: 'Glove Case', count: 6 },
  { name: 'Sticker | Crown (Foil)', count: 3 }, { name: 'Sticker | Battle Scarred (Holo)', count: 2 },
  { name: 'Sticker | Natus Vincere | Copenhagen 2024', count: 46, unit: 'Stickers' }, { name: 'Sticker | FaZe Clan | Copenhagen 2024', count: 52, unit: 'Stickers' },
  { name: 'Sticker | Team Spirit | Copenhagen 2024', count: 37, unit: 'Stickers' }, { name: 'Sticker | G2 Esports | Copenhagen 2024', count: 41, unit: 'Stickers' },
  { name: 'Sticker | MOUZ | Copenhagen 2024', count: 9 }, { name: 'Sticker | Vitality | Copenhagen 2024', count: 12 },
  { name: '★ Karambit | Doppler', count: 1, float: [0.008, 0.03] }, { name: '★ Sport Gloves | Vice', count: 1, float: [0.2, 0.3] }, { name: 'AWP | Asiimov', count: 1, float: [0.19, 0.35] },
  { name: 'AK-47 | Redline', count: 3, float: [0.15, 0.3] }, { name: 'M4A1-S | Printstream', count: 1, float: [0.04, 0.12] }, { name: 'StatTrak™ AK-47 | Bloodsport', count: 1, float: [0.05, 0.2] },
  { name: 'Desert Eagle | Printstream', count: 1, float: [0.08, 0.2] }, { name: 'USP-S | Kill Confirmed', count: 1, float: [0.1, 0.3] }, { name: 'AWP | Neo-Noir', count: 1, float: [0.05, 0.15] },
  { name: 'Glock-18 | Fade', count: 1, float: [0.01, 0.06] }, { name: "Sir Bloody Miami Darryl | The Professionals", count: 1 }, { name: "Charm | Lil' Ava", count: 2 },
  { name: 'M4A1-S | Black Lotus', count: 4, float: [0.05, 0.3] }, { name: 'AK-47 | Slate', count: 6, float: [0.05, 0.4] }, { name: 'USP-S | Jawbreaker', count: 5, float: [0.05, 0.4] },
  { name: 'Zeus x27 | Olympus', count: 3, float: [0.05, 0.3] }, { name: 'AK-47 | Head Shot', count: 2, float: [0.1, 0.4] }, { name: 'M4A4 | Temukau', count: 1, float: [0.05, 0.3] },
  { name: 'AWP | Duality', count: 3, float: [0.05, 0.4] }, { name: 'Glock-18 | Umbral Rabbit', count: 4, float: [0.05, 0.4] }, { name: 'MAC-10 | Sakkaku', count: 3, float: [0.05, 0.4] },
  { name: 'P90 | Neoqueen', count: 3, float: [0.05, 0.4] }, { name: 'MP9 | Featherweight', count: 7, float: [0.02, 0.4] }, { name: 'SCAR-20 | Fragments', count: 5, float: [0.02, 0.4] }, { name: 'P250 | Re.built', count: 6, float: [0.02, 0.4] },
  { name: 'MAG-7 | Insomnia', count: 8, float: [0.02, 0.4] }, { name: 'MP5-SD | Liquidation', count: 6, float: [0.02, 0.4] }, { name: 'Dual Berettas | Hideout', count: 5, unit: 'Trade-up fodder', float: [0.02, 0.4] },
  { name: 'MAC-10 | Light Box', count: 9, unit: 'Trade-up fodder', float: [0.02, 0.4] }, { name: 'Tec-9 | Slag', count: 7, unit: 'Trade-up fodder', float: [0.02, 0.4] }, { name: 'XM1014 | Irezumi', count: 8, unit: 'Trade-up fodder', float: [0.02, 0.4] },
  { name: 'Nova | Dark Sigil', count: 6, unit: 'Trade-up fodder', float: [0.02, 0.4] }, { name: 'SSG 08 | Dezastre', count: 5, unit: 'Trade-up fodder', float: [0.02, 0.4] },
  { name: 'M4A1-S | Hyper Beast', count: 2, float: [0.05, 0.4] }, { name: 'AWP | Chromatic Aberration', count: 2, float: [0.05, 0.4] }, { name: 'AK-47 | Ice Coaled', count: 2, float: [0.05, 0.3] }, { name: 'P250 | Visions', count: 3, float: [0.05, 0.3] }
];
const ALT: Want[] = [
  { name: 'Snakebite Case', count: 190, unit: 'Longs' }, { name: 'Prisma 2 Case', count: 84, unit: 'Longs' }, { name: 'Fracture Case', count: 77, unit: 'Longs' }, { name: 'Kilowatt Case', count: 55 }, { name: 'Fever Case', count: 12 },
  { name: 'AWP | Redline', count: 1, float: [0.1, 0.3] }, { name: 'M4A4 | Desolate Space', count: 1, float: [0.1, 0.3] }, { name: 'Butterfly', count: 0 }, { name: 'AK-47 | Vulcan', count: 1, float: [0.2, 0.35] },
  { name: 'Five-SeveN | Monkey Business', count: 1, float: [0.2, 0.4] }, { name: 'Sticker | Cloud9 | Copenhagen 2024', count: 18 }
];

export function buildDemo(entries: readonly CatalogueEntry[], now: Date): DemoFile {
  const random = generator(20_261);
  const byName = new Map<string, CatalogueEntry>();
  for (const entry of entries) if (!byName.has(entry.marketHashNameBase)) byName.set(entry.marketHashNameBase, entry);
  let asset = 48_100_000_000;
  const nextId = (): string => String(asset += 1 + Math.floor(random() * 90));

  const account = (id: string, steamId64: string, accountName: string, personaName: string, walletCents: number, wants: readonly Want[], labels: readonly string[]): DemoAccount => {
    const units = labels.map((label) => ({ id: nextId(), label }));
    const items: DemoItem[] = [];
    for (const want of wants) {
      const entry = byName.get(want.name);
      if (!entry) continue;
      const [defIndex, paint, quality, kit] = entry.key.split(':') as [string, string, string, string];
      for (let index = 0; index < want.count; index += 1) {
        const low = Math.max(want.float?.[0] ?? 0, entry.minFloat ?? 0);
        const high = Math.max(low + 0.001, Math.min(want.float?.[1] ?? 1, entry.maxFloat ?? 1));
        const wear = entry.wearSuffixed ? low + random() * (high - low) : null;
        const tier = wearTier(wear);
        items.push({
          id: nextId(), defIndex: Number(defIndex), quality: Number(quality), marketHashName: tier && entry.wearSuffixed ? `${entry.marketHashNameBase} (${tier.label})` : entry.marketHashNameBase,
          ...(paint === '' ? {} : { paintIndex: Number(paint), paintWear: wear!, paintSeed: Math.floor(random() * 1_000) }),
          ...(kit === '' ? {} : { attributes: kit.split(',').map((pair) => { const [attribute, value] = pair.split('=').map(Number); return { defIndex: attribute!, value: attributeValue({ value }) }; }) }),
          casketId: want.unit ? units.find((unit) => unit.label === want.unit)!.id : null
        });
      }
    }
    return { id, steamId64, accountName, personaName, avatarHash: '0'.repeat(40), walletCents, currency: 1, items, units, history: past(random, now), listings: [], buyOrders: [
      { id: nextId(), name: 'Fever Case', cents: 61, quantity: 100 }, { id: nextId(), name: 'AK-47 | Redline (Field-Tested)', cents: 1_720, quantity: 2 }
    ] };
  };
  const main = account('demo_main', '76561198000000101', 'harbour_main', 'Harbour', 18_442, MAIN, ['Cases 01', 'Cases 02', 'Stickers', 'Trade-up fodder', 'Empty']);
  const alt = account('demo_alt', '76561198000000202', 'harbour_alt', 'Harbour (alt)', 2_310, ALT, ['Longs']);
  for (const [name, receive] of [['AK-47 | Redline', 2_150], ['AWP | Neo-Noir', 4_300]] as const) {
    const item = main.items.find((entry) => entry.marketHashName.startsWith(name) && entry.casketId == null);
    if (item) main.listings.push({ id: nextId(), assetId: item.id, receiveCents: receive, buyerCents: Math.round(receive * 1.15) });
  }
  return { version: 1, accounts: [main, alt] };
}

/** Roughly fourteen months of a small trader's buying and selling: some of it good, some not. */
function past(random: () => number, now: Date): DemoAccount['history'] {
  const out: DemoAccount['history'] = [];
  const goods: Array<[string, number]> = [
    ['Kilowatt Case', 62], ['Fever Case', 88], ['Revolution Case', 48], ['Recoil Case', 34], ['AK-47 | Slate (Field-Tested)', 410], ['AWP | Asiimov (Field-Tested)', 13_900],
    ['M4A1-S | Printstream (Minimal Wear)', 21_400], ['AK-47 | Redline (Field-Tested)', 2_250], ['USP-S | Kill Confirmed (Field-Tested)', 5_300], ['Desert Eagle | Printstream (Field-Tested)', 4_100],
    ['Glock-18 | Fade (Factory New)', 148_000], ['AWP | Neo-Noir (Minimal Wear)', 4_600]
  ];
  let id = 7_100_000_000_000_000 + Math.floor(random() * 1_000_000);
  for (const [name, middle] of goods) {
    const rounds = middle < 1_000 ? 16 : middle < 10_000 ? 5 : 2;
    for (let round = 0; round < rounds; round += 1) {
      const boughtDays = 20 + Math.floor(random() * 400);
      const bought = Math.max(3, Math.round(middle * (0.78 + random() * 0.3)));
      const at = new Date(now.getTime() - boughtDays * 86_400_000 + Math.floor(random() * 80_000_000));
      out.push({ id: String(id += 7), type: 4, at: at.toISOString(), name, cents: bought });
      if (random() < 0.62) {
        const sold = new Date(at.getTime() + (3 + random() * Math.min(90, boughtDays - 5)) * 86_400_000);
        if (sold < now) out.push({ id: String(id += 7), type: 3, at: sold.toISOString(), name, cents: Math.max(3, Math.round(bought * (0.86 + random() * 0.42))) });
      }
    }
  }
  return out;
}

/**
 * A real account's market history is read a page every couple of minutes, to go easy on Steam. The demo
 * has no Steam to go easy on, so its record is whole within a few seconds. Two calls, well apart: a read
 * that sees another waiting hands its turn over after one page.
 */
export async function readDemoHistory(invoke: (command: { type: 'market.history'; accountId: string }) => Promise<unknown>): Promise<void> {
  for (const wait of [9_000, 25_000]) {
    await new Promise((resolve) => setTimeout(resolve, wait));
    for (const accountId of ['demo_main', 'demo_alt']) await invoke({ type: 'market.history', accountId }).catch(() => undefined);
  }
}

/**
 * Three months of what the demo accounts were worth, worked backwards from their first real figure: a
 * record like this takes three months to make, and an empty chart shows nobody what it is for.
 */
export async function seedDemoValues(store: MarketDataStore): Promise<void> {
  let before = '';
  for (let attempt = 0; attempt < 30; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 8_000));
    const points = store.valuationPoints(['demo_main', 'demo_alt'], null);
    if (points.length > 24) return;
    // Prices are still arriving when the first figure is written; the past is drawn once two readings agree.
    const figures = JSON.stringify(points.map((point) => point.parts));
    const settled = new Set(points.map((point) => point.accountId)).size === 2 && figures === before;
    before = figures;
    if (!settled) continue;
    for (const [index, accountId] of ['demo_main', 'demo_alt'].entries()) {
      const latest = points.filter((point) => point.accountId === accountId).at(-1)!;
      const from = Date.parse(latest.at);
      const steps = [...Array.from({ length: 7 * 24 }, (_, hour) => hour + 1), ...Array.from({ length: 84 }, (_, day) => (day + 8) * 24)];
      let drift = 0;
      for (const hours of steps) {
        const at = new Date(from - hours * 3_600_000).toISOString();
        const days = hours / 24;
        // A slow climb, one dip, and the small unevenness a market has: every step starts where the last one ended.
        drift = drift * 0.985 + (noise(hours, index) - 0.5) * (hours <= 168 ? 0.0055 : 0.017);
        const factor = 1 - days * 0.0019 + 0.03 * Math.sin((days + index * 9) / 11) * Math.min(1, days / 6) + drift;
        store.putValuationPoint({ ...latest, at, recordedAt: at, parts: latest.parts.map((part) => ({
          ...part, cents: part.series === 'wallet' ? part.cents : Math.max(1, Math.round(part.cents * factor)) })) });
      }
    }
    return;
  }
}

function noise(step: number, account: number): number {
  const value = Math.sin(step * 127.1 + account * 311.7) * 43758.5453;
  return value - Math.floor(value);
}
