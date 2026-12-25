import { cachedImageUrl, type Catalogue, type CatalogueEntry } from '@cratekeep/catalogue';
import { momentumPercent, type MarketDataStore, type Trend, type VenueQuoteId } from '@cratekeep/market-data';
import type { MarketQuery, MarketRow } from '../../shared/workshop.js';

/** Where a price can be bought at: every marketplace but Steam, whose own price is what they are measured against. */
const ELSEWHERE: readonly VenueQuoteId[] = ['skinport', 'csfloat', 'marketcsgo', 'waxpeer', 'lisskins'];
const WEAR = / \((?:Factory New|Minimal Wear|Field-Tested|Well-Worn|Battle-Scarred)\)$/;

type BaseRow = Omit<MarketRow, 'held' | 'watched' | 'alerts'> & { haystack: string };

/**
 * Every item on every marketplace, joined once per refresh and kept in memory: twenty-odd thousand
 * small rows, which filter and sort faster than a keystroke.
 */
export class MarketTable {
  private rows: BaseRow[] = [];
  private stale = true;

  constructor(private readonly store: MarketDataStore, private readonly catalogue: Catalogue) {}

  /** A list landed or a new catalogue was applied: the next question rebuilds. */
  invalidate(): void {
    this.stale = true;
  }

  categories(): string[] {
    return [...new Set(this.all().flatMap((row) => (row.category === null ? [] : [row.category])))].sort();
  }

  query(query: MarketQuery, context: { held: ReadonlyMap<string, number>; watched: ReadonlySet<string>; alerts: ReadonlyMap<string, number> }): { total: number; rows: MarketRow[] } {
    const words = query.search.normalize('NFKD').toLowerCase().split(/\s+/).filter(Boolean);
    const kept = this.all().filter((row) => {
      if (query.scope === 'held' && !context.held.has(row.name)) return false;
      if (query.scope === 'watched' && !context.watched.has(row.name) && !context.alerts.has(row.name)) return false;
      if (query.category !== null && row.category !== query.category) return false;
      if (row.units < query.minUnits) return false;
      const price = row.asks.steam ?? row.lowest?.cents ?? null;
      if (query.minCents !== null && (price === null || price < query.minCents)) return false;
      if (query.maxCents !== null && (price === null || price > query.maxCents)) return false;
      return words.every((word) => row.haystack.includes(word));
    });
    const sign = query.direction === 'asc' ? 1 : -1;
    const figure: Record<Exclude<MarketQuery['sort'], 'name'>, (row: BaseRow) => number | null> = {
      steam: (row) => row.asks.steam ?? null, lowest: (row) => row.lowest?.cents ?? null, gap: (row) => row.gapPercent,
      trend: (row) => row.trendPercent, volume: (row) => row.volume30d, units: (row) => row.units
    };
    kept.sort((left, right) => {
      if (query.sort !== 'name') {
        const a = figure[query.sort](left);
        const b = figure[query.sort](right);
        // No figure sorts last whichever way the column runs: unknown is not the smallest number.
        if (a === null || b === null) { if (a !== b) return a === null ? 1 : -1; } else if (a !== b) return (a - b) * sign;
        return left.name.localeCompare(right.name);
      }
      return left.name.localeCompare(right.name) * sign;
    });
    return {
      total: kept.length,
      rows: kept.slice(query.offset, query.offset + query.limit).map(({ haystack: _haystack, ...row }) => ({
        ...row, held: context.held.get(row.name) ?? 0, watched: context.watched.has(row.name), alerts: context.alerts.get(row.name) ?? 0
      }))
    };
  }

  private all(): BaseRow[] {
    if (!this.stale) return this.rows;
    const entries = new Map<string, CatalogueEntry>();
    for (const entry of this.catalogue.all()) if (!entries.has(entry.marketHashNameBase)) entries.set(entry.marketHashNameBase, entry);
    const trends = this.store.trends();
    const names = new Map<string, { asks: MarketRow['asks']; bidCents: number | null; units: number }>();
    for (const quote of this.store.allQuotes()) {
      const row = names.get(quote.name) ?? { asks: {}, bidCents: null, units: 0 };
      if (quote.askCents !== null) row.asks[quote.venue] = quote.askCents;
      if (quote.bidCents !== null) row.bidCents = quote.bidCents;
      row.units += quote.askUnits;
      names.set(quote.name, row);
    }
    this.rows = [...names].map(([name, row]) => {
      const entry = entries.get(name) ?? entries.get(name.replace(WEAR, ''));
      return { ...row, ...measure(row.asks, trends.get(name)), name, imageUrl: entry ? cachedImageUrl(entry.image) : null, category: entry?.category ?? null,
        rarity: entry?.rarity ? { name: entry.rarity.name, colour: entry.rarity.colour } : null, haystack: name.normalize('NFKD').toLowerCase() };
    });
    this.stale = false;
    return this.rows;
  }
}

function measure(asks: MarketRow['asks'], trend: Trend | undefined): Pick<MarketRow, 'lowest' | 'gapPercent' | 'trendPercent' | 'avg7dCents' | 'volume30d'> {
  let lowest: MarketRow['lowest'] = null;
  for (const venue of ELSEWHERE) {
    const cents = asks[venue];
    if (cents !== undefined && (lowest === null || cents < lowest.cents)) lowest = { venue, cents };
  }
  const steam = asks.steam;
  return {
    lowest,
    gapPercent: lowest === null || steam === undefined || steam === 0 ? null : Math.round((1 - lowest.cents / steam) * 1_000) / 10,
    trendPercent: trend ? momentumPercent(trend) : null, avg7dCents: trend?.avg7dCents ?? null, volume30d: trend?.volume30d ?? 0
  };
}
