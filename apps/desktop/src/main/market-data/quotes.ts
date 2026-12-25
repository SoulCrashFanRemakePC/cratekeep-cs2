import type { ClockPort } from '@cratekeep/ports';
import {
  parseCsfloatList, parseLisSkins, parseMarketCsgo, parseSkinport, parseTrends, parseWaxpeer,
  type FeedId, type MarketDataSource, type MarketDataStore, type Parsed, type VenueQuote, type VenueQuoteId
} from '@cratekeep/market-data';

/**
 * The marketplaces' public price lists, read once an hour, one after another.
 *
 * Each is one request for everything the marketplace sells, so an hour costs seven requests in all
 * and no marketplace learns what anyone holds. A list that does not arrive leaves the last one
 * where it was with a note of why, and is asked again after a quarter of an hour; the others are not
 * held up by it. At launch a list younger than an hour is not asked for again.
 */
export const QUOTES_INTERVAL_MS = 60 * 60_000;
export const QUOTES_RETRY_MS = 15 * 60_000;
/** Between two marketplaces, so a launch does not parse five long lists in one breath. */
const GAP_MS = 1_500;

type Job = { id: string; venues: readonly VenueQuoteId[]; run: () => Promise<Parsed<ReadonlyMap<VenueQuoteId, readonly VenueQuote[]>>> };

export class QuoteRefresher {
  private running = false;
  private wake: (() => void) | null = null;
  private readonly nextAt = new Map<string, number>();
  private pass: Promise<void> | null = null;
  private trendsAt = 0;

  constructor(private readonly deps: {
    source: MarketDataSource;
    store: MarketDataStore;
    clock: ClockPort;
    onChange?: () => void;
    log?: (message: string, detail?: unknown) => void;
  }) {}

  start(): void {
    if (this.running) return;
    this.running = true;
    const held = new Map(this.deps.store.quoteMeta().map((meta) => [meta.venue, meta.fetchedAt]));
    for (const job of this.jobs()) {
      const at = Math.min(...job.venues.map((venue) => { const fetched = held.get(venue); return fetched ? Date.parse(fetched) : 0; }));
      this.nextAt.set(job.id, at + QUOTES_INTERVAL_MS);
    }
    void this.loop();
  }

  stop(): void {
    this.running = false;
    this.wake?.();
  }

  /** Every list now, whatever its age: the button. A second press while one is under way joins it. */
  refresh(): Promise<void> {
    for (const job of this.jobs()) this.nextAt.set(job.id, 0);
    this.trendsAt = 0;
    return this.once();
  }

  busy(): boolean {
    return this.pass !== null;
  }

  private once(): Promise<void> {
    this.pass ??= this.due().finally(() => { this.pass = null; this.deps.onChange?.(); });
    return this.pass;
  }

  private async loop(): Promise<void> {
    while (this.running) {
      await this.once().catch((error: unknown) => this.deps.log?.('price lists: a pass failed', error));
      const next = Math.min(...this.nextAt.values());
      const wait = Math.max(30_000, next - this.now());
      await Promise.race([this.deps.clock.sleep(wait), new Promise<void>((resolve) => { this.wake = resolve; })]);
      this.wake = null;
    }
  }

  private async due(): Promise<void> {
    for (const job of this.jobs()) {
      if ((this.nextAt.get(job.id) ?? 0) > this.now()) continue;
      let parsed: Awaited<ReturnType<Job['run']>>;
      try {
        parsed = await job.run();
      } catch (error) {
        parsed = { kind: 'unknown', detail: error instanceof Error ? error.message : String(error) };
      }
      const at = this.deps.clock.now().toISOString();
      if (parsed.kind === 'ok') {
        for (const [venue, quotes] of parsed.value) this.deps.store.putQuotes(venue, quotes, at);
        this.nextAt.set(job.id, this.now() + QUOTES_INTERVAL_MS);
        this.deps.onChange?.();
      } else {
        const detail = parsed.kind === 'unknown' ? parsed.detail : 'nothing there';
        for (const venue of job.venues) this.deps.store.noteQuoteFailure(venue, at, detail);
        this.nextAt.set(job.id, this.now() + QUOTES_RETRY_MS);
        this.deps.log?.(`price list ${job.id} not read: ${detail}`);
      }
      await this.deps.clock.sleep(GAP_MS);
    }
    if (this.trendsAt <= this.now()) {
      const answer = await this.deps.source.feed('skinportSales');
      const parsed = answer.parsed.kind === 'ok' ? parseTrends(answer.parsed.value) : answer.parsed;
      if (parsed.kind === 'ok') {
        this.deps.store.putTrends(parsed.value);
        this.trendsAt = this.now() + QUOTES_INTERVAL_MS;
      } else {
        this.trendsAt = this.now() + QUOTES_RETRY_MS;
        this.deps.log?.(`sales averages not read: ${parsed.kind === 'unknown' ? parsed.detail : 'nothing there'}`);
      }
    }
  }

  private now(): number {
    return this.deps.clock.now().getTime();
  }

  private jobs(): Job[] {
    const one = (id: VenueQuoteId, feed: FeedId, parse: (body: unknown) => Parsed<VenueQuote[]>): Job => ({
      id, venues: [id],
      run: async () => {
        const answer = await this.deps.source.feed(feed);
        const parsed = answer.parsed.kind === 'ok' ? parse(answer.parsed.value) : answer.parsed;
        return parsed.kind === 'ok' ? { kind: 'ok', value: new Map([[id, parsed.value]]) } : parsed;
      }
    });
    return [
      {
        id: 'waxpeer', venues: ['waxpeer', 'steam'],
        run: async () => {
          const answer = await this.deps.source.feed('waxpeer');
          const parsed = answer.parsed.kind === 'ok' ? parseWaxpeer(answer.parsed.value) : answer.parsed;
          return parsed.kind === 'ok' ? { kind: 'ok', value: new Map<VenueQuoteId, VenueQuote[]>([['waxpeer', parsed.value.waxpeer], ['steam', parsed.value.steam]]) } : parsed;
        }
      },
      one('skinport', 'skinport', parseSkinport),
      one('csfloat', 'csfloat', parseCsfloatList),
      {
        id: 'marketcsgo', venues: ['marketcsgo'],
        run: async () => {
          const [prices, orders] = await Promise.all([this.deps.source.feed('marketcsgo'), this.deps.source.feed('marketcsgoOrders')]);
          if (prices.parsed.kind !== 'ok') return prices.parsed;
          const parsed = parseMarketCsgo(prices.parsed.value, orders.parsed.kind === 'ok' ? orders.parsed.value : null);
          return parsed.kind === 'ok' ? { kind: 'ok', value: new Map([['marketcsgo', parsed.value]]) } : parsed;
        }
      },
      one('lisskins', 'lisskins', parseLisSkins)
    ];
  }
}
