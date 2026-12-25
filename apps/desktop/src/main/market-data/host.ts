import { existsSync, readFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import type { AccountOrderBook, ClockPort } from '@cratekeep/ports';
import {
  HttpMarketDataSource, MarketDataScheduler, MarketDataStore, MarketSchemaNewerError, OracleMarketDataSource, OracleMarketWorld, fitCurve,
  type FeedId, type FetchLike, type FillEntry, type FitListing, type FxRates, type MarketDataSource, type OrderBook, type PriceHistory, type SchedulerEvent,
  type SchedulerStatus, type StoredBook, type StoredCurve, type StoredHistory, type StoredPrice
} from '@cratekeep/market-data';
import type { PriceSource } from '../../shared/api.js';
import type { FillState } from '../../shared/market.js';
import type { CsfloatMarketSeed } from './csfloat-market.js';
import { QuoteRefresher } from './quotes.js';

/**
 * Main's composition of the market-data package: the cache file, the source, the scheduler for
 * Steam's books, the marketplaces' price lists and the exchange rates, in one object the IPC
 * handlers talk to.
 *
 * The cache is `market.sqlite` beside `settings.json`; main is its only writer and the engine
 * runtime never opens it. A file stamped above this build is moved aside, never deleted, and a
 * fresh one opened: the valuation history stays in the file set aside, and the trading record is
 * untouched. A profile holding `market-seed.json` gets the Oracle source instead of the network,
 * which is how the demo prices a made-up inventory.
 */

export const MARKET_FILE = 'market.sqlite';
export const MARKET_SEED_FILE = 'market-seed.json';

export type MarketSeed = {
  strict?: boolean;
  currency?: number;
  books?: Record<string, OrderBook>;
  /** Names whose book moves on every read, through these books in turn. */
  cycles?: Record<string, OrderBook[]>;
  /** A sales series by name, in place of the synthetic thirty days. */
  histories?: Record<string, PriceHistory>;
  absent?: string[];
  /** An account's own read of a book, by account id then name, in whatever currency it says (plan D17); `null` is a session that answers none. */
  accountBooks?: Record<string, Record<string, OrderBook | null>>;
  fx?: FxRates | null;
  /** CSFloat's market by name, in place of the reads an account's key would make (`CsfloatMarket`); a name not seeded is an empty market. */
  csfloat?: CsfloatMarketSeed;
  /** The marketplaces' price lists, as each one would answer. */
  feeds?: Partial<Record<FeedId, unknown>>;
};

export const SYSTEM_CLOCK: ClockPort = { now: () => new Date(), sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)) };
const FX_REFRESH_MS = 12 * 60 * 60_000;
const HISTORY_FRESH_MS = 24 * 60 * 60_000;
/** CSFloat's listings move all day; a curve fitted from them is worth keeping for a few hours. */
const CURVE_FRESH_MS = 3 * 60 * 60_000;
/** How long the open page's read may wait for the scheduler before it answers with the book held. */
export const WATCH_WAIT_MS = 10_000;
/** How old a marketplace's list may be and still price a name: past two days it is history, not a price. */
export const QUOTE_USABLE_MS = 48 * 60 * 60_000;

export class MarketDataHost {
  readonly store: MarketDataStore;
  readonly source: MarketDataSource;
  readonly scheduler: MarketDataScheduler;
  /** The marketplaces' public price lists, read hourly. */
  readonly quotes: QuoteRefresher;
  /** Set when the profile carried a seed: a journey's deterministic market. */
  readonly oracle: OracleMarketWorld | null;
  private readonly clock: ClockPort;
  private fillComplete = false;
  private running: Promise<void> | null = null;
  private fxTimer: ReturnType<typeof setInterval> | null = null;
  private readonly inflight = new Map<string, Promise<unknown>>();
  /** A journey's seeded CSFloat market, when the profile carried a seed; null on a live profile. */
  readonly seededCsfloat: CsfloatMarketSeed | null;
  /** A journey's seeded books of an account's own; empty on a live profile. */
  private readonly seededBooks: Readonly<Record<string, Readonly<Record<string, OrderBook | null>>>>;

  constructor(
    userData: string,
    private readonly options: {
      fetch: FetchLike;
      userAgent: string;
      /** Where prices come from now: Steam's own books, one marketplace, or whichever asks least. */
      priceSource: () => PriceSource;
      /** CSFloat's listings for a name with the person's own key; `null` when there is no key or no answer. */
      csfloatListings?: (name: string) => Promise<readonly FitListing[] | null>;
      /** A marketplace's list landed or failed: the window re-reads what it priced from it. */
      onQuotes?: () => void;
      onEvent?: (event: SchedulerEvent) => void;
      clock?: ClockPort;
      log?: (message: string, detail?: unknown) => void;
    }
  ) {
    this.store = MarketDataHost.openStore(join(userData, MARKET_FILE), options.log ?? (() => undefined));
    const seed = MarketDataHost.readSeed(join(userData, MARKET_SEED_FILE));
    if (seed === null) {
      this.oracle = null;
      this.source = new HttpMarketDataSource(options.fetch, { userAgent: options.userAgent });
    } else {
      const world = new OracleMarketWorld();
      world.strict = seed.strict === true;
      if (seed.currency !== undefined) world.defaultCurrency = seed.currency;
      for (const [name, book] of Object.entries(seed.books ?? {})) world.setBook(name, book);
      for (const [name, books] of Object.entries(seed.cycles ?? {})) world.setCycle(name, books);
      for (const [name, history] of Object.entries(seed.histories ?? {})) world.histories.set(name, { kind: 'value', value: history });
      for (const name of seed.absent ?? []) world.setAbsent(name);
      if (seed.fx !== undefined) world.fx = seed.fx === null ? { kind: 'absent' } : { kind: 'value', value: seed.fx };
      for (const [id, body] of Object.entries(seed.feeds ?? {})) world.feeds.set(id as FeedId, body);
      this.oracle = world;
      this.source = new OracleMarketDataSource(world);
    }
    this.seededBooks = seed?.accountBooks ?? {};
    this.seededCsfloat = seed === null ? null : seed.csfloat ?? {};
    this.clock = options.clock ?? SYSTEM_CLOCK;
    this.scheduler = new MarketDataScheduler({
      source: this.source,
      store: this.store,
      clock: this.clock,
      onEvent: (event) => {
        if (event.kind === 'fill-complete') this.fillComplete = true;
        // A lowered rate or a stop is why prices are slow, and the log is where that is answered.
        if (event.kind === 'rate') options.log?.(`market order-book rate ${event.rps} rps: ${event.reason}`);
        if (event.kind === 'stopped') options.log?.(`market order-book reads stopped until ${event.until}: ${event.reason}`);
        options.onEvent?.(event);
      }
    });
    this.quotes = new QuoteRefresher({
      source: this.source, store: this.store, clock: this.clock,
      ...(options.onQuotes ? { onChange: options.onQuotes } : {}), ...(options.log ? { log: options.log } : {})
    });
  }

  private static openStore(path: string, log: (message: string, detail?: unknown) => void): MarketDataStore {
    try {
      return MarketDataStore.open(path);
    } catch (error) {
      if (error instanceof MarketSchemaNewerError) {
        const aside = `${path}.newer-${new Date().toISOString().replace(/[:.]/g, '-')}`;
        try {
          renameSync(path, aside);
          log(`market.sqlite was written by a newer build (schema ${error.found}); moved to ${aside} and a fresh cache opened`);
          return MarketDataStore.open(path);
        } catch (second) {
          log('market.sqlite could not be moved aside; prices are kept in memory for this run', second);
        }
      } else {
        log('market.sqlite could not be opened; prices are kept in memory for this run', error);
      }
      return MarketDataStore.memory();
    }
  }

  private static readSeed(path: string): MarketSeed | null {
    if (!existsSync(path)) return null;
    try {
      const parsed = JSON.parse(readFileSync(path, 'utf8')) as unknown;
      return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as MarketSeed : null;
    } catch {
      return null;
    }
  }

  start(): void {
    if (this.running) return;
    this.running = this.scheduler.run().catch((error) => this.options.log?.('market scheduler stopped', error));
    void this.refreshFx();
    this.quotes.start();
    this.fxTimer = setInterval(() => void this.refreshFx(), FX_REFRESH_MS);
  }

  async stop(): Promise<void> {
    if (this.fxTimer) clearInterval(this.fxTimer);
    this.fxTimer = null;
    this.quotes.stop();
    this.scheduler.stop();
    await this.running;
    this.running = null;
    this.store.close();
  }

  setVisible(visible: boolean): void {
    this.scheduler.setVisible(visible);
  }

  /**
   * The names the person holds, replacing the last set; the fill starts over for any that lack a
   * book. Only Steam's own books are read this way, so with a marketplace chosen as the price source
   * the caller holds nothing and Steam is not asked.
   */
  hold(entries: readonly FillEntry[]): void {
    this.fillComplete = false;
    this.scheduler.setHeld(entries);
  }

  /**
   * What the chosen source lists these names at, from the lists held. With Steam as the source this
   * is the Steam price Waxpeer publishes beside its own, which stands in for a name until Steam's own
   * book for it has been read.
   */
  listed(names: readonly string[], source: PriceSource = this.options.priceSource()): Map<string, StoredPrice> {
    const oldest = this.clock.now().getTime() - QUOTE_USABLE_MS;
    const rows = this.store.prices(source, names);
    for (const [name, row] of rows) if (Date.parse(row.asOf) < oldest) rows.delete(name);
    return rows;
  }

  /** When the source's list last answered; `null` when it never has. */
  listedAt(source: PriceSource = this.options.priceSource()): string | null {
    const metas = this.store.quoteMeta().filter((meta) => meta.fetchedAt !== null && (source === 'lowest' || meta.venue === source));
    return metas.length === 0 ? null : metas.map((meta) => meta.fetchedAt!).sort()[metas.length - 1]!;
  }

  /**
   * What the fill is doing now, for the portfolio's status line. A trickle read in the air is not
   * the fill: only the fill's own queue and in-flight reads make it `filling`.
   */
  fill(): FillState {
    const status = this.scheduler.status();
    if (status.stoppedUntil !== null) return 'stopped';
    if (status.slowedUntil !== null) return 'slowed';
    if (status.paused) return 'paused';
    if (status.fillQueued > 0 || status.fillInFlight > 0) return 'filling';
    if (this.fillComplete || status.fillTotal === 0) return status.reads === 0 && status.fillTotal === 0 ? 'idle' : 'complete';
    return 'filling';
  }

  /**
   * True once every held name has been asked this fill, whatever each answered: the gate on showing
   * a total at all (plan D16). A stop or a pause does not unmake it; a new held set does.
   */
  valued(): boolean {
    const status = this.scheduler.status();
    return this.fillComplete && status.fillQueued === 0 && status.fillInFlight === 0;
  }

  status(): SchedulerStatus {
    return this.scheduler.status();
  }

  async refreshFx(): Promise<void> {
    const answer = await this.source.fx();
    if (answer.parsed.kind === 'ok') this.store.putFx(answer.parsed.value, new Date().toISOString());
    else this.options.log?.(`exchange rates were not read: ${answer.parsed.kind === 'unknown' ? answer.parsed.detail : 'absent'}`);
  }

  /** The newest book held for a name, at once, after asking for a fresh one on the demand lane: what the page opens with. */
  ask(name: string): StoredBook | null {
    this.scheduler.demand([name]);
    return this.store.book(name) ?? null;
  }

  /**
   * The open Items page's live read. It asks for the name on the demand lane and answers once that
   * read has landed, so the page shows the book Steam has just served, not the one before it. A
   * name observed within the scheduler's five seconds is not read again, and the call answers at
   * once with that book. The wait is bounded because a paused or stopped scheduler holds the read:
   * the page then gets the held book, shows its age, and asks again.
   */
  async watch(name: string): Promise<StoredBook | null> {
    this.scheduler.demand([name]);
    await Promise.race([this.scheduler.settled(name), this.clock.sleep(WATCH_WAIT_MS)]);
    return this.store.book(name) ?? null;
  }

  /**
   * A journey's seeded book of an account's own, in place of the runtime's session read: only a
   * profile holding `market-seed.json` has any, and a name not seeded is a session answering none.
   */
  seededAccountBook(accountId: string, name: string): AccountOrderBook | null {
    const book = this.seededBooks[accountId]?.[name] ?? null;
    return book === null ? null : { ...book, observedAt: this.clock.now().toISOString() };
  }

  /** The series for a name, fetched on first open and again once it is a day old. One fetch at a time per name. */
  ensureHistory(name: string): Promise<StoredHistory | null> {
    const current = this.store.history(name);
    if (current && Date.now() - Date.parse(current.fetchedAt) < HISTORY_FRESH_MS) return Promise.resolve(current);
    return this.once(`history:${name}`, async () => {
      const answer = await this.source.history(name);
      if (answer.parsed.kind === 'ok') this.store.putHistory(name, answer.parsed.value, new Date().toISOString());
      return this.store.history(name) ?? null;
    });
  }

  /**
   * CSFloat's float curve for a name, fitted here from the listings its key can see (`fit.ts`) and
   * kept for a few hours. Steam's market shows no floats without opening every listing, so there is no
   * curve for it. A name with too few listings is recorded as having none, so it is not asked again on
   * every open; no key and no answer are recorded as nothing at all.
   */
  async ensureCurve(venue: 'csfloat' | 'steam', name: string): Promise<StoredCurve | null> {
    if (venue === 'steam') return null;
    const current = this.store.curve(venue, name) ?? null;
    if (current && this.clock.now().getTime() - Date.parse(current.fetchedAt) < CURVE_FRESH_MS) return current;
    const read = this.options.csfloatListings;
    if (read === undefined) return current;
    return this.once(`curve:${venue}:${name}`, async () => {
      const listings = await read(name).catch(() => null);
      if (listings === null) return current;
      const at = this.clock.now().toISOString();
      this.store.putCurve(venue, name, fitCurve(name, listings, at), at, null);
      return this.store.curve(venue, name) ?? null;
    });
  }

  private once<T>(key: string, work: () => Promise<T>): Promise<T> {
    const running = this.inflight.get(key);
    if (running) return running as Promise<T>;
    const started = work().finally(() => this.inflight.delete(key));
    this.inflight.set(key, started);
    return started;
  }
}
