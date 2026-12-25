import type { Parsed } from './types.js';

/**
 * The marketplaces whose whole price list is public, and how each one spells it.
 *
 * Every feed here is one request for every item the marketplace sells, asked without a key, a
 * cookie or anything about the person. Each names its figures differently (dollars as a number,
 * dollars as text, tenths of a cent), so each has its own reader, and all of them end as the same
 * thing: integer US cents per market name. A row that does not parse is dropped and the rest kept,
 * because one odd row in twenty thousand is not a reason to have no prices; a body that yields
 * nothing is refused, because an empty list would read as "nothing is for sale".
 */
export const VENUE_IDS = ['steam', 'skinport', 'csfloat', 'marketcsgo', 'waxpeer', 'lisskins'] as const;
export type VenueQuoteId = (typeof VENUE_IDS)[number];

export type VenueInfo = {
  id: VenueQuoteId;
  label: string;
  short: string;
  /** What the marketplace says about its figure, in one line. */
  note: string;
};

export const VENUES: Readonly<Record<VenueQuoteId, VenueInfo>> = {
  steam: { id: 'steam', label: 'Steam Market', short: 'Steam', note: 'Lowest listing on the Steam Community Market' },
  skinport: { id: 'skinport', label: 'Skinport', short: 'Skinport', note: 'Lowest listing on Skinport' },
  csfloat: { id: 'csfloat', label: 'CSFloat', short: 'CSFloat', note: 'Lowest listing on CSFloat' },
  marketcsgo: { id: 'marketcsgo', label: 'Market.CSGO', short: 'M.CSGO', note: 'Lowest listing and highest buy order on Market.CSGO' },
  waxpeer: { id: 'waxpeer', label: 'Waxpeer', short: 'Waxpeer', note: 'Lowest listing on Waxpeer' },
  lisskins: { id: 'lisskins', label: 'LIS-SKINS', short: 'LIS', note: 'Lowest listing on LIS-SKINS' }
};

/** One name's price on one marketplace, in US cents. `null` is unknown, never zero. */
export type VenueQuote = { name: string; askCents: number | null; bidCents: number | null; askUnits: number; bidUnits: number };

/** How a name has been selling, from Skinport's public sales history: averages in US cents. */
export type Trend = {
  name: string;
  avg24hCents: number | null; volume24h: number;
  avg7dCents: number | null; volume7d: number;
  avg30dCents: number | null; volume30d: number;
  avg90dCents: number | null; volume90d: number;
};

/** The requests, by what they answer. The hosts here are the only ones prices are read from. */
export const FEEDS = {
  skinport: 'https://api.skinport.com/v1/items?app_id=730&currency=USD&tradable=0',
  skinportSales: 'https://api.skinport.com/v1/sales/history?app_id=730&currency=USD',
  csfloat: 'https://csfloat.com/api/v1/listings/price-list',
  marketcsgo: 'https://market.csgo.com/api/v2/prices/USD.json',
  marketcsgoOrders: 'https://market.csgo.com/api/v2/prices/orders/USD.json',
  waxpeer: 'https://api.waxpeer.com/v1/prices?game=csgo&minified=0',
  lisskins: 'https://lis-skins.com/market_export_json/csgo.json'
} as const;
export type FeedId = keyof typeof FEEDS;
export const FEED_HOSTS: ReadonlySet<string> = new Set(Object.values(FEEDS).map((url) => new URL(url).hostname));

type Row = Record<string, unknown>;

function listOf(body: unknown, key: string | null): Row[] | null {
  const value = key === null ? body : typeof body === 'object' && body !== null ? (body as Row)[key] : null;
  if (!Array.isArray(value)) return null;
  return value.filter((row): row is Row => typeof row === 'object' && row !== null);
}

/** An amount as a positive number of cents, `scale` cents to the unit it was written in. */
function cents(value: unknown, scale: number): number | null {
  const number = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN;
  if (!Number.isFinite(number) || number <= 0) return null;
  return Math.max(1, Math.round(number * scale));
}

function units(value: unknown): number {
  const number = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : 0;
  return Number.isFinite(number) && number > 0 ? Math.floor(number) : 0;
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 && value.length <= 256 ? value : null;
}

/** Keeps the cheaper of two rows for one name: a Doppler's phases are listed apart under one market name. */
function cheapest(rows: Iterable<VenueQuote>): Map<string, VenueQuote> {
  const out = new Map<string, VenueQuote>();
  for (const row of rows) {
    const held = out.get(row.name);
    if (held === undefined) { out.set(row.name, row); continue; }
    const askCents = held.askCents === null ? row.askCents : row.askCents === null ? held.askCents : Math.min(held.askCents, row.askCents);
    out.set(row.name, { ...held, askCents, askUnits: held.askUnits + row.askUnits });
  }
  return out;
}

function answer(rows: VenueQuote[], feed: string): Parsed<VenueQuote[]> {
  const kept = [...cheapest(rows.filter((row) => row.askCents !== null || row.bidCents !== null)).values()];
  return kept.length === 0 ? { kind: 'unknown', detail: `${feed}: no priced rows` } : { kind: 'ok', value: kept };
}

export function parseSkinport(body: unknown): Parsed<VenueQuote[]> {
  const rows = listOf(body, null);
  if (rows === null) return { kind: 'unknown', detail: 'skinport: not a list' };
  return answer(rows.flatMap((row) => {
    const name = text(row['market_hash_name']);
    if (name === null || (row['currency'] !== undefined && row['currency'] !== 'USD')) return [];
    return [{ name, askCents: cents(row['min_price'], 100), bidCents: null, askUnits: units(row['quantity']), bidUnits: 0 }];
  }), 'skinport');
}

export function parseCsfloatList(body: unknown): Parsed<VenueQuote[]> {
  const rows = listOf(body, null);
  if (rows === null) return { kind: 'unknown', detail: 'csfloat: not a list' };
  return answer(rows.flatMap((row) => {
    const name = text(row['market_hash_name']);
    return name === null ? [] : [{ name, askCents: cents(row['min_price'], 1), bidCents: null, askUnits: units(row['quantity']), bidUnits: 0 }];
  }), 'csfloat');
}

/** Listings and buy orders are two documents; the second is an extra, and its absence costs only the bids. */
export function parseMarketCsgo(prices: unknown, orders: unknown): Parsed<VenueQuote[]> {
  const rows = listOf(prices, 'items');
  if (rows === null || (prices as Row)['currency'] !== 'USD') return { kind: 'unknown', detail: 'market.csgo: not a USD price list' };
  const bids = new Map<string, { bidCents: number | null; bidUnits: number }>();
  if ((orders as Row | null)?.['currency'] === 'USD') {
    for (const row of listOf(orders, 'items') ?? []) {
      const name = text(row['market_hash_name']);
      if (name !== null) bids.set(name, { bidCents: cents(row['price'], 100), bidUnits: units(row['volume']) });
    }
  }
  return answer(rows.flatMap((row) => {
    const name = text(row['market_hash_name']);
    if (name === null) return [];
    const bid = bids.get(name);
    return [{ name, askCents: cents(row['price'], 100), askUnits: units(row['volume']), bidCents: bid?.bidCents ?? null, bidUnits: bid?.bidUnits ?? 0 }];
  }), 'market.csgo');
}

/** Waxpeer writes tenths of a cent, and publishes the Steam price it compares itself with: both are kept, each under its own name. */
export function parseWaxpeer(body: unknown): Parsed<{ waxpeer: VenueQuote[]; steam: VenueQuote[] }> {
  const rows = listOf(body, 'items');
  if (rows === null || (body as Row)['success'] !== true) return { kind: 'unknown', detail: 'waxpeer: not a price list' };
  const own: VenueQuote[] = [];
  const steam: VenueQuote[] = [];
  for (const row of rows) {
    const name = text(row['name']);
    if (name === null) continue;
    own.push({ name, askCents: cents(row['min'], 0.1), bidCents: null, askUnits: units(row['count']), bidUnits: 0 });
    const reference = cents(row['steam_price'], 0.1);
    if (reference !== null) steam.push({ name, askCents: reference, bidCents: null, askUnits: 0, bidUnits: 0 });
  }
  const parsed = answer(own, 'waxpeer');
  return parsed.kind === 'ok' ? { kind: 'ok', value: { waxpeer: parsed.value, steam: [...cheapest(steam).values()] } } : parsed;
}

export function parseLisSkins(body: unknown): Parsed<VenueQuote[]> {
  const rows = listOf(body, null);
  if (rows === null) return { kind: 'unknown', detail: 'lis-skins: not a list' };
  return answer(rows.flatMap((row) => {
    const name = text(row['name']);
    return name === null ? [] : [{ name, askCents: cents(row['price'], 100), bidCents: null, askUnits: units(row['count']), bidUnits: 0 }];
  }), 'lis-skins');
}

export function parseTrends(body: unknown): Parsed<Trend[]> {
  const rows = listOf(body, null);
  if (rows === null) return { kind: 'unknown', detail: 'skinport sales: not a list' };
  const out = new Map<string, Trend>();
  const span = (row: Row, key: string): { avg: number | null; volume: number } => {
    const value = row[key];
    if (typeof value !== 'object' || value === null) return { avg: null, volume: 0 };
    return { avg: cents((value as Row)['avg'], 100), volume: units((value as Row)['volume']) };
  };
  for (const row of rows) {
    const name = text(row['market_hash_name']);
    if (name === null) continue;
    const day = span(row, 'last_24_hours'); const week = span(row, 'last_7_days'); const month = span(row, 'last_30_days'); const quarter = span(row, 'last_90_days');
    const trend: Trend = {
      name, avg24hCents: day.avg, volume24h: day.volume, avg7dCents: week.avg, volume7d: week.volume,
      avg30dCents: month.avg, volume30d: month.volume, avg90dCents: quarter.avg, volume90d: quarter.volume
    };
    // A Doppler's phases are rows of one name here too: the one that sells most speaks for it.
    const held = out.get(name);
    if (held === undefined || held.volume90d < trend.volume90d) out.set(name, trend);
  }
  return out.size === 0 ? { kind: 'unknown', detail: 'skinport sales: no rows' } : { kind: 'ok', value: [...out.values()] };
}

/**
 * How far the last week's average sale stands from the last month's, as a percentage. `null` when either
 * side is a handful of sales: a sticker that sold twice did not rise forty percent.
 */
export function momentumPercent(trend: Pick<Trend, 'avg7dCents' | 'avg30dCents' | 'volume7d' | 'volume30d'>, minimum = 5): number | null {
  if (trend.avg7dCents === null || trend.avg30dCents === null || trend.volume7d < minimum || trend.volume30d < minimum) return null;
  return Math.round(((trend.avg7dCents - trend.avg30dCents) / trend.avg30dCents) * 1_000) / 10;
}
