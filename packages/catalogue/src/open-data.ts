import type { CatalogueCollection, CatalogueEntry, Rarity } from './types.js';
import { isLoadableRef } from './images.js';
import { matchKey } from './keys.js';

/**
 * The catalogue, built from an open dataset.
 *
 * CSGO-API (github.com/ByMykel/CSGO-API, MIT) publishes what Valve's own game files say about every
 * item as plain JSON. This module turns those files into the entries the rest of the app is keyed
 * by, and it is pure: files in, a generation out. The network half is `open-source.ts`, and the
 * build script that bundles a copy in the app (`scripts/build-catalogue.ts`) calls the same function,
 * so a first launch with no network names items exactly as a synced one does.
 *
 * Nothing here is guessed. A row whose shape is not the one expected is skipped and counted, and a
 * file that yields nothing at all refuses the whole build: half a catalogue reads as "Valve never
 * released these".
 */

export const OPEN_DATA_FILES = [
  'skins', 'stickers', 'keychains', 'highlights', 'collections', 'crates', 'keys', 'collectibles',
  'agents', 'graffiti', 'patches', 'music_kits', 'base_weapons', 'tools'
] as const;
export type OpenDataFile = (typeof OPEN_DATA_FILES)[number];
export type OpenDataBodies = Readonly<Record<OpenDataFile, unknown>>;

/** The rare special items a case can drop, by the collection its ordinary skins belong to: what five Coverts trade up into. */
export type GoldPool = { collectionId: string; crate: string; items: ReadonlyArray<{ defIndex: number; paintIndex: number | null }> };

export type OpenGeneration = {
  entries: CatalogueEntry[];
  collections: CatalogueCollection[];
  goldPools: GoldPool[];
  /** Rows that were not the expected shape. A handful is ordinary; it is reported, never hidden. */
  skipped: number;
};

type Row = Record<string, unknown>;

const NORMAL = 4;
const STAR = 3;
const STATTRAK = 9;
const SOUVENIR = 12;
const GENUINE = 1;
/** An opened terminal, still in the inventory while its offers last. */
const VOLATILE = 14;

const STICKER_ITEM = 1209;
const MUSIC_KIT_ITEM = 1314;
const GRAFFITI_ITEM = 1348;
const CHARM_ITEM = 1355;
const PATCH_ITEM = 4609;

/** The knife each side is issued, which is no market's item. */
const DEFAULT_KNIVES: ReadonlySet<number> = new Set([42, 59]);

const CATEGORY: Readonly<Record<string, string>> = {
  Rifles: 'Rifle', Pistols: 'Pistol', SMGs: 'SMG', Heavy: 'Heavy', Knives: 'Knife', Gloves: 'Gloves', Equipment: 'Equipment'
};

const ECON_IMAGE = /^https:\/\/community\.(?:akamai|cloudflare|fastly)\.steamstatic\.com\/economy\/image\/([A-Za-z0-9_-]{16,1024})(?:\/.*)?$/;

/** Sold in no market and carried in no dataset, but in every inventory that holds one. */
const UTILITIES: ReadonlyArray<{ defIndex: number; name: string; category: string }> = [
  { defIndex: 43, name: 'Flashbang', category: 'Grenade' }, { defIndex: 44, name: 'High Explosive Grenade', category: 'Grenade' },
  { defIndex: 45, name: 'Smoke Grenade', category: 'Grenade' }, { defIndex: 46, name: 'Molotov', category: 'Grenade' },
  { defIndex: 47, name: 'Decoy Grenade', category: 'Grenade' }, { defIndex: 48, name: 'Incendiary Grenade', category: 'Grenade' },
  { defIndex: 49, name: 'C4 Explosive', category: 'Equipment' }, { defIndex: 57, name: 'Medi-Shot', category: 'Equipment' }
];

function rows(body: unknown, file: string): Row[] {
  if (!Array.isArray(body) || body.length === 0) throw new Error(`open catalogue: ${file}.json holds no rows`);
  return body.filter((row): row is Row => typeof row === 'object' && row !== null && !Array.isArray(row));
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

/** A numeric id, which the dataset writes as a number in one file and a string of digits in the next. */
function id(value: unknown): number | null {
  const number = typeof value === 'number' ? value : typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : NaN;
  return Number.isInteger(number) && number >= 0 ? number : null;
}

function finite(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function rarityOf(value: unknown): Rarity | null {
  if (typeof value !== 'object' || value === null) return null;
  const row = value as Row;
  const rarityId = text(row['id']);
  const name = text(row['name']);
  const colour = text(row['color']);
  return rarityId && name && colour ? { id: rarityId, name, colour } : null;
}

/** A picture as this app stores one, or null for one it would not load. */
export function imageRef(value: unknown): string | null {
  const url = text(value);
  if (url === null) return null;
  const hash = ECON_IMAGE.exec(url)?.[1];
  const ref = hash ? `econ:${hash}` : url;
  return isLoadableRef(ref) ? ref : null;
}

function firstCollection(value: unknown): string | null {
  if (!Array.isArray(value) || value.length === 0) return null;
  return text((value[0] as Row | null)?.['id']);
}

/** `Karambit | Doppler` under its star: `★ StatTrak™ Karambit | Doppler`, `StatTrak™ AK-47 | Redline`. */
function qualityName(name: string, prefix: 'StatTrak™' | 'Souvenir'): string {
  return name.startsWith('★ ') ? `★ ${prefix} ${name.slice(2)}` : `${prefix} ${name}`;
}

export function buildOpenCatalogue(files: OpenDataBodies): OpenGeneration {
  const entries = new Map<string, CatalogueEntry>();
  let skipped = 0;
  /** The first row to claim a key keeps it: two crates of one def index are one item in an inventory. */
  const put = (entry: CatalogueEntry): void => { if (!entries.has(entry.key)) entries.set(entry.key, entry); };
  const plain = (row: Row, options: {
    defIndex: number | null; category: string; quality?: number; kit?: string; marketable?: boolean; collectionId?: string | null; name?: string | null;
  }): void => {
    const name = options.name ?? text(row['market_hash_name']) ?? text(row['name']);
    if (options.defIndex === null || name === null) { skipped += 1; return; }
    put({
      key: matchKey({ defIndex: options.defIndex, quality: options.quality ?? NORMAL, kit: options.kit ?? null }),
      marketHashNameBase: name, wearSuffixed: false, category: options.category, rarity: rarityOf(row['rarity']),
      collectionId: options.collectionId ?? null, phase: null, minFloat: null, maxFloat: null, image: imageRef(row['image']),
      marketable: options.marketable ?? true
    });
  };

  const skinKeys = new Map<string, { defIndex: number; paintIndex: number | null }>();
  for (const row of rows(files.skins, 'skins')) {
    const weapon = row['weapon'] as Row | null;
    const defIndex = id(weapon?.['weapon_id']);
    const paintIndex = id(row['paint_index']);
    const name = text(row['name']);
    const category = CATEGORY[text((row['category'] as Row | null)?.['name']) ?? ''];
    if (defIndex === null || name === null || category === undefined) { skipped += 1; continue; }
    const rowId = text(row['id']);
    if (rowId) skinKeys.set(rowId, { defIndex, paintIndex });
    const star = name.startsWith('★');
    const base = {
      wearSuffixed: paintIndex !== null, category, rarity: rarityOf(row['rarity']), collectionId: firstCollection(row['collections']),
      phase: text(row['phase']), minFloat: finite(row['min_float']), maxFloat: finite(row['max_float']), image: imageRef(row['image']), marketable: true
    };
    put({ ...base, key: matchKey({ defIndex, paintIndex, quality: star ? STAR : NORMAL }), marketHashNameBase: name });
    if (row['stattrak'] === true) {
      // A knife stays quality 3 when StatTrak™; the kill counter's type is what tells the two apart.
      put({ ...base, key: matchKey({ defIndex, paintIndex, quality: star ? STAR : STATTRAK, kit: star ? '81=0' : null }), marketHashNameBase: qualityName(name, 'StatTrak™') });
    }
    if (row['souvenir'] === true && !star) {
      put({ ...base, key: matchKey({ defIndex, paintIndex, quality: SOUVENIR }), marketHashNameBase: qualityName(name, 'Souvenir') });
    }
  }

  for (const row of rows(files.base_weapons, 'base_weapons')) {
    const defIndex = id(row['def_index']);
    const name = text(row['name']);
    const label = text((row['category'] as Row | null)?.['name']) ?? '';
    // A knife with no finish is sold and comes with the skins above; the ones left here are issued to everyone.
    const category = CATEGORY[label] ?? null;
    if (defIndex === null || name === null || category === null || name.startsWith('★')) { skipped += 1; continue; }
    // Every other knife here is one of the sold ones without its star, and is already in.
    if (category === 'Knife' && !DEFAULT_KNIVES.has(defIndex)) continue;
    const gloves = category === 'Gloves' || category === 'Knife';
    put({
      key: matchKey({ defIndex, quality: gloves ? STAR : NORMAL }), marketHashNameBase: name, wearSuffixed: false, category,
      rarity: rarityOf(row['rarity']), collectionId: null, phase: null, minFloat: null, maxFloat: null, image: imageRef(row['image']), marketable: true
    });
  }

  for (const row of rows(files.stickers, 'stickers')) {
    const kit = id(row['def_index']);
    if (kit === null) { skipped += 1; continue; }
    plain(row, { defIndex: STICKER_ITEM, category: 'Sticker', kit: `113=${kit}`, collectionId: firstCollection(row['collections']), marketable: text(row['market_hash_name']) !== null });
  }
  for (const row of rows(files.patches, 'patches')) {
    const kit = id(row['def_index']);
    if (kit === null) { skipped += 1; continue; }
    plain(row, { defIndex: PATCH_ITEM, category: 'Patch', kit: `113=${kit}` });
  }
  for (const row of rows(files.graffiti, 'graffiti')) {
    const kit = id(row['def_index']);
    if (kit === null) { skipped += 1; continue; }
    const tint = id(row['color_index']);
    plain(row, { defIndex: GRAFFITI_ITEM, category: 'Graffiti', kit: tint === null ? `113=${kit}` : `113=${kit},233=${tint}`, marketable: text(row['market_hash_name']) !== null });
  }
  for (const row of rows(files.keychains, 'keychains')) {
    const kit = id(row['def_index']);
    if (kit === null) { skipped += 1; continue; }
    plain(row, { defIndex: CHARM_ITEM, category: 'Charm', kit: `299=${kit}`, collectionId: firstCollection(row['collections']) });
  }
  for (const row of rows(files.highlights, 'highlights')) {
    const reel = id(row['def_index']);
    const kit = highlightKit(text(row['tournament_event']));
    if (reel === null || kit === null) { skipped += 1; continue; }
    plain(row, { defIndex: CHARM_ITEM, category: 'Charm', quality: SOUVENIR, kit: `299=${kit},314=${reel}` });
  }
  for (const row of rows(files.music_kits, 'music_kits')) {
    const kit = id(row['def_index']);
    const name = text(row['name']);
    if (kit === null || name === null) { skipped += 1; continue; }
    plain(row, { defIndex: MUSIC_KIT_ITEM, category: 'Music Kit', quality: name.startsWith('StatTrak™') ? STATTRAK : NORMAL, kit: `166=${kit}`, name: text(row['market_hash_name']) ?? (name.includes('Music Kit |') ? name : `Music Kit | ${name}`), marketable: row['exclusive'] !== true && text(row['market_hash_name']) !== null });
  }
  for (const row of rows(files.agents, 'agents')) {
    plain(row, { defIndex: id(row['def_index']), category: 'Agent', collectionId: firstCollection(row['collections']) });
  }
  for (const row of rows(files.crates, 'crates')) {
    const name = text(row['name']);
    const defIndex = id(row['def_index']);
    plain(row, { defIndex, category: 'Container', marketable: text(row['market_hash_name']) !== null });
    // A terminal keeps its def index when it is activated and changes quality; it cannot be sold then.
    if (name !== null && /^Sealed .+ Terminal$/.test(name)) {
      plain(row, { defIndex, category: 'Container', quality: VOLATILE, marketable: false, name: name.replace(/^Sealed /, 'Active ') });
    }
  }
  for (const row of rows(files.keys, 'keys')) plain(row, { defIndex: id(row['def_index']), category: 'Key', marketable: row['marketable'] !== false });
  for (const row of rows(files.tools, 'tools')) plain(row, { defIndex: id(row['def_index']), category: 'Tool' });
  for (const row of rows(files.collectibles, 'collectibles')) {
    plain(row, { defIndex: id(row['def_index']), category: 'Collectible', quality: row['genuine'] === true ? GENUINE : NORMAL, marketable: text(row['market_hash_name']) !== null });
  }
  for (const item of UTILITIES) {
    put({
      key: matchKey({ defIndex: item.defIndex, quality: NORMAL }), marketHashNameBase: item.name, wearSuffixed: false, category: item.category,
      rarity: null, collectionId: null, phase: null, minFloat: null, maxFloat: null, image: null, marketable: true
    });
  }

  const collections: CatalogueCollection[] = [];
  const collectionOfCrate = new Map<string, string[]>();
  for (const row of rows(files.collections, 'collections')) {
    const collectionId = text(row['id']);
    const name = text(row['name']);
    if (collectionId === null || name === null) { skipped += 1; continue; }
    const released = text(row['release_date']);
    collections.push({ id: collectionId, name, image: imageRef(row['image']), releaseDate: released !== null && /^\d{4}-\d{2}-\d{2}$/.test(released) ? released : null });
    for (const crate of Array.isArray(row['crates']) ? row['crates'] as Row[] : []) {
      const crateId = text(crate?.['id']);
      if (crateId) collectionOfCrate.set(crateId, [...(collectionOfCrate.get(crateId) ?? []), collectionId]);
    }
  }

  const goldPools: GoldPool[] = [];
  const pooled = new Set<string>();
  for (const row of rows(files.crates, 'crates')) {
    const rare = Array.isArray(row['contains_rare']) ? row['contains_rare'] as Row[] : [];
    const crateId = text(row['id']);
    const crate = text(row['name']);
    if (rare.length === 0 || crateId === null || crate === null || !/Case|Terminal/i.test(crate)) continue;
    const items = rare.flatMap((item) => {
      const known = skinKeys.get(text(item?.['id']) ?? '');
      return known ? [known] : [];
    });
    if (items.length === 0) continue;
    for (const collectionId of collectionOfCrate.get(crateId) ?? []) {
      if (pooled.has(collectionId)) continue;
      pooled.add(collectionId);
      goldPools.push({ collectionId, crate, items });
    }
  }

  return { entries: [...entries.values()], collections, goldPools, skipped };
}

/**
 * The charm kit an event's highlight reels hang on. Valve issues one per tournament and the dataset
 * names the reel but not the kit, so the pairs are kept here; an event not listed is skipped, and its
 * reels show by identity until a release adds the pair.
 */
const HIGHLIGHT_KITS: Readonly<Record<string, number>> = { 'Austin 2025': 36, 'Budapest 2025': 83, 'Cologne 2026': 84 };
function highlightKit(event: string | null): number | null {
  return event === null ? null : HIGHLIGHT_KITS[event] ?? null;
}
