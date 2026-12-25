import { z } from 'zod';
import type { BaseSum, Converted, Trend, VenueQuoteId } from '@cratekeep/market-data';

/**
 * What Cratekeep adds to the trading desktop: crates and the rules that fill them, trade-ups, what was
 * made and lost, and the whole market at a glance. The shapes both processes speak, and the commands
 * the window sends for them. All of it is main's: the engine sees only the ordinary storage commands a
 * rule or a contract sends, by the same path a press of a button takes.
 */

const accountId = z.string().min(1).max(64);
const accountIds = z.array(accountId).min(1).max(32);
const cents = z.number().int().min(0).max(100_000_000);

export const QUALITIES = ['any', 'normal', 'stattrak', 'souvenir'] as const;
export type RuleQuality = (typeof QUALITIES)[number];

/** What a rule takes. An empty list asks nothing; every part that asks something must hold. Prices are US cents. */
export const ruleMatchSchema = z.object({
  words: z.array(z.string().trim().min(1).max(80)).max(24),
  categories: z.array(z.string().min(1).max(40)).max(24),
  rarities: z.array(z.string().min(1).max(64)).max(24),
  collections: z.array(z.string().min(1).max(120)).max(48),
  quality: z.enum(QUALITIES),
  minFloat: z.number().min(0).max(1).nullable(),
  maxFloat: z.number().min(0).max(1).nullable(),
  minCents: cents.nullable(),
  maxCents: cents.nullable()
}).strict();
export type RuleMatch = z.infer<typeof ruleMatchSchema>;
export const EMPTY_MATCH: RuleMatch = {
  words: [], categories: [], rarities: [], collections: [], quality: 'any', minFloat: null, maxFloat: null, minCents: null, maxCents: null
};

export const ruleDraftSchema = z.object({
  id: z.string().uuid().nullable(),
  name: z.string().trim().min(1).max(60),
  accountId,
  /** The units it fills, in order: the next one takes over when the first is full. */
  casketIds: z.array(z.string().min(1).max(64)).min(1).max(20),
  match: ruleMatchSchema,
  /** How many of each item stay in the inventory. */
  keep: z.number().int().min(0).max(1000),
  /** Runs by itself when new items arrive; otherwise only when asked. */
  auto: z.boolean()
}).strict();
export type RuleDraft = z.infer<typeof ruleDraftSchema>;
export type StorageRule = Omit<RuleDraft, 'id'> & { id: string; position: number; createdAt: string };

export type PlannedItem = { name: string; imageUrl: string | null; rarity: { name: string; colour: string } | null; quantity: number; unitCents: number | null };
/** What one rule would put in one unit now. */
export type PlannedMove = { ruleId: string; ruleName: string; accountId: string; casketId: string; label: string; quantity: number; items: PlannedItem[] };
export type RulePlan = {
  moves: PlannedMove[];
  quantity: number;
  /** Items a rule wants that fit in none of its units. */
  overflow: number;
  /** Items a rule wants that cannot move now: listed, trade-protected or already on their way. */
  held: number;
  /** Rules that could not be planned, and why, in words. */
  problems: Array<{ ruleId: string; ruleName: string; reason: string }>;
};
export type RuleRun = { id: string; at: string; trigger: 'asked' | 'auto'; accountId: string; quantity: number; summary: string; error: string | null };

export type CrateContent = { category: string; quantity: number };
/** A storage unit as the Crates page draws it. */
export type Crate = {
  accountId: string; casketId: string; label: string; count: number; capacity: number;
  /** Whether what is inside has been read whole; until then `contents` and `value` are of the part that has. */
  complete: boolean;
  contents: CrateContent[];
  value: BaseSum;
  top: PlannedItem[];
  rules: Array<{ id: string; name: string; auto: boolean }>;
};
/** One row of an opened crate: a kind with its count, or one skin with its float. */
export type CrateItem = {
  key: string; name: string; imageUrl: string | null; rarity: { name: string; colour: string } | null; category: string | null;
  marketHashName: string | null; float: number | null;
  /** How many can be taken out now, and how many are already on their way. */
  quantity: number; moving: number;
  /** What one sells for, in the answer's `base`; null when nobody prices it. */
  unitCents: number | null;
};
export type CrateContentsAnswer = { base: string; items: CrateItem[]; /** Free places in the account's inventory. */ room: number; /** Whether the whole unit has been read. */ complete: boolean };
export const cratePickSchema = z.object({ key: z.string().min(1).max(200), quantity: z.number().int().min(1).max(1_000) }).strict();
export type CratePick = z.infer<typeof cratePickSchema>;

/**
 * What everything held sells for, for the inventory's own lists: a sum for each group under
 * `accountId:matchKey`, and one price for each market name. In `base`, by the source chosen in Settings.
 */
export type HeldPrices = {
  base: string;
  groups: Record<string, { cents: number; /** Units with a price, and units in all. */ priced: number; quantity: number; /** How many wears the group holds. */ wears: number }>;
  names: Record<string, number>;
};

export type CratesAnswer = { base: string; crates: Crate[]; loose: number };

// ── trade-ups ────────────────────────────────────────────────────────────────────────────────

/** One skin in a contract: one held, or one being thought about. */
export const contractInputSchema = z.object({
  /** The engine's handle for a held item; null for one that is only planned. */
  localId: z.string().max(64).nullable(),
  accountId: accountId.nullable(),
  key: z.string().min(3).max(64),
  float: z.number().min(0).max(1),
  /** What it cost or would cost, in US cents, when that is not the market's price. */
  costCents: cents.nullable()
}).strict();
export type ContractInput = z.infer<typeof contractInputSchema>;

export type ContractSkin = {
  key: string; name: string; marketHashName: string; imageUrl: string | null;
  rarity: { id: string; name: string; colour: string } | null; collection: { id: string; name: string } | null;
  minFloat: number; maxFloat: number; float: number; priceCents: number | null; stattrak: boolean; souvenir: boolean;
};
export type HeldSkin = ContractSkin & { localId: string; accountId: string; casketId: string | null; casketLabel: string | null; tier: number; blocked: string | null };
export type ContractOutcome = ContractSkin & { chance: number; profitCents: number | null };
export type ContractResult = {
  /** Why these skins are no contract, in words; the figures below are then empty. */
  problem: string | null;
  size: 5 | 10;
  tier: number | null;
  stattrak: boolean;
  inputs: ContractSkin[];
  outcomes: ContractOutcome[];
  /** The average of the inputs' floats, each measured within its own skin's range: 0 is best. */
  averageWear: number | null;
  costCents: number;
  /** Inputs with no price, which the cost leaves out. */
  unpricedInputs: number;
  /** What it returns on average after the selling fee, in US cents. */
  expectedCents: number | null;
  profitCents: number | null;
  /** The chance that what comes out is worth more than what went in. */
  winChance: number | null;
  best: ContractOutcome | null;
  worst: ContractOutcome | null;
  /** The odds within a case's knives and gloves are not published; an even roll is assumed and said. */
  estimated: boolean;
};
export type FoundContract = { inputs: ContractInput[]; result: ContractResult; title: string };
export type SavedContract = { id: string; name: string; inputs: ContractInput[]; feePercent: number; savedAt: string };

// ── profit ───────────────────────────────────────────────────────────────────────────────────

export type Lot = { id: string; name: string; quantity: number; unitCents: number; currency: string; boughtAt: string; note: string };
export type ProfitItem = {
  name: string; imageUrl: string | null; rarity: { name: string; colour: string } | null;
  bought: number; sold: number; held: number;
  spentCents: number; receivedCents: number;
  /** Sales matched to what those units cost, first bought first sold. */
  realisedCents: number | null;
  /** Units sold with no purchase on record, whose cost nobody knows. */
  unmatchedSold: number;
  /** Of what is held, how many have a known cost, what that was, and what they are worth now. */
  costedHeld: number; costBasisCents: number; valueCents: number | null; unrealisedCents: number | null;
};
export type ProfitMonth = { month: string; spentCents: number; receivedCents: number; realisedCents: number };
export type ProfitAnswer = {
  base: string;
  totals: {
    spentCents: number; receivedCents: number; realisedCents: number; unrealisedCents: number; costBasisCents: number; costedUnits: number;
    unmatchedSold: number; unpricedEvents: number;
  };
  months: ProfitMonth[];
  items: ProfitItem[];
  lots: Lot[];
  /** When the earliest and latest recorded trades were; null with none. */
  from: string | null; to: string | null;
  /** How much of Steam's market history has been read, over these accounts; `remaining` is null while Steam has not said how much there is. */
  history: { read: number; remaining: number | null; whole: boolean };
};

// ── market ───────────────────────────────────────────────────────────────────────────────────

export const MARKET_SORTS = ['name', 'steam', 'lowest', 'gap', 'trend', 'volume', 'units'] as const;
export type MarketSort = (typeof MARKET_SORTS)[number];
export const marketQuerySchema = z.object({
  search: z.string().max(120),
  category: z.string().max(40).nullable(),
  scope: z.enum(['all', 'held', 'watched']),
  accountIds: z.array(accountId).max(32),
  minCents: cents.nullable(),
  maxCents: cents.nullable(),
  /** Leaves out names few people sell: the fewest units across every marketplace. */
  minUnits: z.number().int().min(0).max(100_000),
  sort: z.enum(MARKET_SORTS),
  direction: z.enum(['asc', 'desc']),
  offset: z.number().int().min(0).max(200_000),
  limit: z.number().int().min(1).max(200)
}).strict();
export type MarketQuery = z.infer<typeof marketQuerySchema>;
export type MarketRow = {
  name: string; imageUrl: string | null; category: string | null; rarity: { name: string; colour: string } | null;
  asks: Partial<Record<VenueQuoteId, number>>;
  bidCents: number | null;
  lowest: { venue: VenueQuoteId; cents: number } | null;
  /** How far the lowest marketplace is under Steam, as a percentage of Steam's price. */
  gapPercent: number | null;
  trendPercent: number | null;
  avg7dCents: number | null;
  volume30d: number;
  units: number;
  held: number;
  watched: boolean;
  alerts: number;
};
export type VenueList = { venue: VenueQuoteId; fetchedAt: string | null; count: number; error: string | null };
export type MarketAnswer = { base: string; rate: number | null; total: number; rows: MarketRow[]; lists: VenueList[]; busy: boolean; categories: string[] };
export type CompareRow = { venue: VenueQuoteId; askCents: number | null; bidCents: number | null; askUnits: number; bidUnits: number; at: string; converted: Converted | null };
export type CompareAnswer = { name: string; base: string; rows: CompareRow[]; trend: Trend | null; trendPercent: number | null; watched: boolean; alerts: PriceAlert[] };

export const ALERT_VENUES = ['lowest', 'steam', 'skinport', 'csfloat', 'marketcsgo', 'waxpeer', 'lisskins'] as const;
export const alertDraftSchema = z.object({
  name: z.string().min(1).max(256),
  venue: z.enum(ALERT_VENUES),
  direction: z.enum(['below', 'above']),
  cents: z.number().int().min(1).max(100_000_000)
}).strict();
export type AlertDraft = z.infer<typeof alertDraftSchema>;
export type PriceAlert = AlertDraft & { id: string; createdAt: string; firedAt: string | null; firedCents: number | null; currentCents: number | null; imageUrl: string | null };

// ── commands ─────────────────────────────────────────────────────────────────────────────────

const id = z.string().uuid();
export const workshopCommands = [
  z.object({ type: z.literal('crates.read'), accountIds }).strict(),
  z.object({ type: z.literal('crates.contents'), accountId, casketId: z.string().min(1).max(64) }).strict(),
  z.object({ type: z.literal('crates.takeOut'), accountId, casketId: z.string().min(1).max(64), picks: z.array(cratePickSchema).min(1).max(1_000) }).strict(),
  /** Prices for what is held, under the same filter the list on screen has. */
  z.object({ type: z.literal('prices.held'), accountIds, filter: z.record(z.string(), z.unknown()).optional() }).strict(),
  z.object({ type: z.literal('rules.list') }).strict(),
  z.object({ type: z.literal('rules.save'), rule: ruleDraftSchema }).strict(),
  z.object({ type: z.literal('rules.delete'), id }).strict(),
  z.object({ type: z.literal('rules.order'), ids: z.array(id).max(200) }).strict(),
  /** What the rules would do now; with a draft, what that one would, saved or not. Sends nothing. */
  z.object({ type: z.literal('rules.plan'), accountIds, ruleId: id.optional(), draft: ruleDraftSchema.optional() }).strict(),
  z.object({ type: z.literal('rules.run'), accountIds, ruleId: id.optional() }).strict(),
  z.object({ type: z.literal('rules.runs') }).strict(),
  z.object({ type: z.literal('tradeup.held'), accountIds }).strict(),
  z.object({ type: z.literal('tradeup.search'), text: z.string().max(120), tier: z.number().int().min(0).max(5).nullable(), stattrak: z.boolean().nullable() }).strict(),
  z.object({ type: z.literal('tradeup.evaluate'), inputs: z.array(contractInputSchema).max(10), feePercent: z.number().min(0).max(50) }).strict(),
  z.object({ type: z.literal('tradeup.find'), accountIds, feePercent: z.number().min(0).max(50), tier: z.number().int().min(0).max(5).nullable() }).strict(),
  z.object({ type: z.literal('tradeup.saved') }).strict(),
  z.object({ type: z.literal('tradeup.save'), name: z.string().trim().min(1).max(60), inputs: z.array(contractInputSchema).min(1).max(10), feePercent: z.number().min(0).max(50) }).strict(),
  z.object({ type: z.literal('tradeup.forget'), id }).strict(),
  z.object({ type: z.literal('profit.read'), accountIds }).strict(),
  z.object({ type: z.literal('profit.addLot'), name: z.string().trim().min(1).max(256), quantity: z.number().int().min(1).max(100_000), unitCents: cents, currency: z.string().regex(/^[A-Z]{3}$/), boughtAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), note: z.string().max(200) }).strict(),
  z.object({ type: z.literal('profit.removeLot'), id }).strict(),
  z.object({ type: z.literal('market.table'), query: marketQuerySchema }).strict(),
  z.object({ type: z.literal('market.compare'), name: z.string().min(1).max(256) }).strict(),
  z.object({ type: z.literal('market.refreshLists') }).strict(),
  z.object({ type: z.literal('market.watch'), name: z.string().min(1).max(256), watched: z.boolean() }).strict(),
  z.object({ type: z.literal('alerts.list') }).strict(),
  z.object({ type: z.literal('alerts.add'), alert: alertDraftSchema }).strict(),
  z.object({ type: z.literal('alerts.remove'), id }).strict(),
  /** Writes a CSV where the person says, by the desktop's own save dialog. */
  z.object({ type: z.literal('export.csv'), what: z.enum(['inventory', 'profit', 'market']), accountIds: z.array(accountId).max(32), query: marketQuerySchema.optional() }).strict()
] as const;

export type WorkshopCommand = z.infer<(typeof workshopCommands)[number]>;
export const WORKSHOP_TYPES: ReadonlySet<string> = new Set(workshopCommands.map((command) => command.shape.type.value));
/** The surface a change to any of this is announced on. */
export const WORKSHOP_SURFACE = 'workshop';
