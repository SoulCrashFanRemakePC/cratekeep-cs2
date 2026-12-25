/**
 * Market data for the desktop: Steam's anonymous order book and price series, the marketplaces' public
 * price lists, exchange rates, a desktop-owned cache, a scheduler and a valuation. Composed by main; the engine
 * never imports it (`check:deps`), and the renderer takes the pure half through `browser.ts`.
 */
export type * from './types.js';
export { parseFxRates, parseOrderBook, parsePriceHistory } from './parse.js';
export * from './venues.js';
export { MIN_LISTINGS, fitCurve, type FitListing } from './fit.js';
export { STEAM_CURRENCIES, STEAM_CURRENCY_CODES, currencyByCode, currencyById, formatUnits, type SteamCurrency } from './currency.js';
export {
  MARKET_SCHEMA_VERSION, MarketDataStore, MarketSchemaNewerError, dayOf,
  type DailyTop, type NameStatus, type NameStatusKind, type StoredBook, type StoredCurve, type StoredFx, type StoredHistory, type StoredPrice,
  type QuoteMeta, type QuoteRow
} from './store.js';
export {
  FX_HOST, FX_RATES_URL, HttpMarketDataSource, MARKET_DATA_HOSTS, OracleMarketDataSource, OracleMarketWorld, STEAM_MARKET_HOST, orderBookUrl, priceHistoryUrl,
  type Answer, type FetchLike, type FetchResponseLike, type MarketDataSource, type OracleAnswer
} from './source.js';
export { bidAtFloat, priceAtFloat } from './curve.js';
export { DEFAULT_SCHEDULER_OPTIONS, MarketDataScheduler, type FillEntry, type SchedulerEvent, type SchedulerOptions, type SchedulerStatus } from './scheduler.js';
export {
  addSums, convert, liquidation, sumInBase, unitPrice, valuePositions,
  type BaseSum, type CategoryShare, type Converted, type CurrencySubtotal, type CurvesPriced, type Figure, type Money, type Position, type PricedPosition,
  type UnpricedPosition, type UnpricedReason, type Valuation, type ValuationInput, type ValuationPart, type ValuationSeries, type ValuationTotal, type ValuedPosition
} from './valuation.js';
export {
  BOOK_MAX_AGE_MS, HISTORY_RANGES, HOURLY_WINDOW_DAYS, grainOf, hourOf, pointOf, pointRefusal, rangeStart, valuationSeries,
  type HistoryRange, type PointPart, type PointRefusal, type PointSeries, type ValuationHistory, type ValuationHistoryPoint, type ValuationPoint, type WalletPart
} from './history.js';
