import { writeFile } from 'node:fs/promises';
import { convert, currencyById, momentumPercent, unitPrice, type FxRates, type VenueQuoteId } from '@cratekeep/market-data';
import type { PageEnvelope, HistoryPageRow, InventoryPositionRow, PositionsEnvelope } from '@cratekeep/engine';
import { cachedImageUrl } from '@cratekeep/catalogue';
import { baseCurrencyOf, type DesktopSettings, type EngineCommand } from '../../shared/api.js';
import type {
  Crate, CrateContentsAnswer, CratePick, CratesAnswer, HeldPrices, CompareAnswer, ContractInput, ContractResult, FoundContract, HeldSkin, MarketAnswer, MarketQuery, PriceAlert, ProfitAnswer, RulePlan, StorageRule, WorkshopCommand
} from '../../shared/workshop.js';
import type { CatalogueMediator } from '../catalogue/mediator.js';
import type { MarketDataHost } from '../market-data/host.js';
import type { Library, StoredAlert } from './library.js';
import { toCsv } from './csv.js';
import { STORAGE_UNIT, UNIT_CAPACITY, allHoldings, allUnits, heldBack, type Invoke, type NamedHolding } from './inventory.js';
import { MarketTable } from './market-table.js';
import { lotEvent, matchProfit, type HeldPosition, type TradeEvent } from './profit.js';
import { commandsFor, planRules, type FullPlan } from './rules.js';
import { SkinIndex } from './skins.js';
import { INVENTORY_CAPACITY, crateItems, planTakeOut, takeOutCommands } from './take-out.js';
import { TIER_NAMES, evaluateContract, findContracts, tierOf, type Candidate, type MathInput } from './tradeup-math.js';

/**
 * Cratekeep's own half of the app: crates and rules, trade-ups, profit, the market and price alerts.
 *
 * Everything it knows comes from the engine's record, the item catalogue, the price cache and the
 * person's own library, and everything it does to an account goes out as an ordinary storage command
 * through the engine, which checks it, paces it, shows it under Work and can stop it.
 */
export type WorkshopDeps = {
  library: Library;
  host: MarketDataHost;
  catalogue: CatalogueMediator;
  settings: () => DesktopSettings;
  invoke: Invoke;
  /** Tells the window something here changed. */
  onChange: () => void;
  /** A desktop notification; the settings decide whether it is shown. */
  notify: (title: string, body: string, target: 'crates' | 'market') => void;
  /** Asks where to save, by the desktop's own dialog; null when the person closed it. */
  saveAs: (suggested: string) => Promise<string | null>;
  now?: () => Date;
  log?: (message: string, detail?: unknown) => void;
};

/** How long after the last inventory change a rule that runs by itself waits: a trade of forty items is one run, not forty. */
export const AUTO_DELAY_MS = 45_000;
/** And how long it then leaves the account alone, so a rule can never chase its own tail. */
export const AUTO_PAUSE_MS = 5 * 60_000;

/** States in which an item's piece of work is over, and the item is free again. */
const SETTLED: ReadonlySet<string> = new Set(['COMPLETE', 'DONE', 'REJECTED', 'FAILED', 'BLOCKED', 'STOPPED', 'REFUSED']);

/** Connecting reads several things at once; the units are opened after that has settled. */
export const UNITS_DELAY_MS = 1_500;

export class Workshop {
  private readonly skins: SkinIndex;
  private readonly table: MarketTable;
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly quietUntil = new Map<string, number>();
  private readonly running = new Set<string>();
  /** Accounts whose units have been looked at in this run of the app, and the ones about to be. */
  private readonly opened = new Set<string>();
  private readonly opening = new Map<string, ReturnType<typeof setTimeout>>();

  constructor(private readonly deps: WorkshopDeps) {
    this.skins = new SkinIndex(deps.catalogue.catalogue);
    this.table = new MarketTable(deps.host.store, deps.catalogue.catalogue);
  }

  stop(): void {
    for (const timer of [...this.timers.values(), ...this.opening.values()]) clearTimeout(timer);
    this.timers.clear();
    this.opening.clear();
  }

  answer(command: WorkshopCommand): Promise<unknown> | unknown {
    const { library } = this.deps;
    const now = this.now().toISOString();
    const changed = <T>(value: T): T => { this.deps.onChange(); return value; };
    switch (command.type) {
      case 'crates.read': return this.crates(command.accountIds);
      case 'crates.contents': return this.contents(command.accountId, command.casketId);
      case 'crates.takeOut': return this.takeOut(command.accountId, command.casketId, command.picks);
      case 'prices.held': return this.heldPrices(command.accountIds, command.filter);
      case 'rules.list': return library.rules();
      case 'rules.save': return changed(library.saveRule(command.rule, now));
      case 'rules.delete': library.deleteRule(command.id); return changed(library.rules());
      case 'rules.order': library.orderRules(command.ids); return changed(library.rules());
      case 'rules.plan': {
        const draft = command.draft;
        const rules: StorageRule[] = draft
          ? [{ ...draft, id: draft.id ?? 'draft', position: 0, createdAt: now }]
          : library.rules().filter((rule) => command.accountIds.includes(rule.accountId) && (command.ruleId === undefined || rule.id === command.ruleId));
        return this.plan(rules).then(({ members: _members, ...plan }): RulePlan => plan);
      }
      case 'rules.run': return this.run(command.accountIds, 'asked', command.ruleId);
      case 'rules.runs': return library.runs();
      case 'tradeup.held': return this.heldSkins(command.accountIds);
      case 'tradeup.search': return this.skins.search(command.text, command.tier, command.stattrak, this.priceOf());
      case 'tradeup.evaluate': return this.evaluate(command.inputs, command.feePercent);
      case 'tradeup.find': return this.find(command.accountIds, command.feePercent, command.tier);
      case 'tradeup.saved': return library.contracts();
      case 'tradeup.save': library.saveContract(command.name, command.inputs, command.feePercent, now); return changed(library.contracts());
      case 'tradeup.forget': library.forgetContract(command.id); return changed(library.contracts());
      case 'profit.read': return this.profit(command.accountIds);
      case 'profit.addLot': {
        const { type: _type, ...lot } = command;
        library.addLot(lot);
        return changed(null);
      }
      case 'profit.removeLot': library.removeLot(command.id); return changed(null);
      case 'market.table': return this.market(command.query);
      case 'market.compare': return this.compare(command.name);
      case 'market.refreshLists': return this.deps.host.quotes.refresh().then(() => null);
      case 'market.watch': library.watch(command.name, command.watched, now); return changed(null);
      case 'alerts.list': return this.alerts();
      case 'alerts.add': library.addAlert(command.alert, now); this.checkAlerts(); return changed(this.alerts());
      case 'alerts.remove': library.removeAlert(command.id); return changed(this.alerts());
      case 'export.csv': return this.export(command);
    }
  }

  // ── what the rest of main tells it ──

  /** The marketplaces' lists moved: the table is rebuilt when next asked for, and the alerts are looked at. */
  pricesChanged(): void {
    this.table.invalidate();
    this.checkAlerts();
  }

  catalogueChanged(): void {
    this.table.invalidate();
  }

  /**
   * An account's storage units were listed. The list says how many things each unit holds and not what
   * they are, so a unit that has never been opened is read once, without being asked: until it is, the
   * crates have no colours, the totals are short and a contract cannot see what it could use.
   */
  unitsChanged(accountId: string): void {
    if (this.opened.has(accountId)) return;
    clearTimeout(this.opening.get(accountId));
    this.opening.set(accountId, setTimeout(() => {
      this.opening.delete(accountId);
      void (async () => {
        const units = await allUnits(this.deps.invoke, [accountId]);
        if (units.length === 0) return;
        this.opened.add(accountId);
        if (units.some((unit) => !unit.complete && unit.reportedCount > 0)) await this.deps.invoke({ type: 'storage.sync', accountId });
      })().catch((error: unknown) => {
        // The next notice about this account's units asks again.
        this.opened.delete(accountId);
        this.deps.log?.('storage units were not read', error);
      });
    }, UNITS_DELAY_MS));
  }

  /** An account's inventory moved. Rules that run by themselves are looked at once it has been still for a while. */
  inventoryChanged(accountId: string): void {
    if (!this.deps.library.rules().some((rule) => rule.accountId === accountId && rule.auto)) return;
    clearTimeout(this.timers.get(accountId));
    const quiet = (this.quietUntil.get(accountId) ?? 0) - this.now().getTime();
    this.timers.set(accountId, setTimeout(() => {
      this.timers.delete(accountId);
      void this.run([accountId], 'auto').catch((error: unknown) => this.deps.log?.('storage rules did not run', error));
    }, Math.max(AUTO_DELAY_MS, quiet)));
  }

  private now(): Date {
    return (this.deps.now ?? (() => new Date()))();
  }

  private fx(): FxRates | null {
    return this.deps.host.store.latestFx() ?? null;
  }

  /** What a name sells at, in US cents, by the price source chosen in Settings; a sum over many names reads the cache once. */
  private priceOf(names?: readonly string[]): (name: string) => number | null {
    const known = new Map<string, number | null>();
    const read = (batch: readonly string[]): void => {
      const { source } = this.deps.settings().prices;
      const fx = this.fx();
      const books = source === 'steam' ? this.deps.host.store.books(batch) : new Map();
      const listed = this.deps.host.listed(batch.filter((name) => !books.has(name)), source);
      for (const name of batch) {
        const book = books.get(name);
        const mid = book ? unitPrice(book) : null;
        // Steam's book comes in the currency of whoever asked; the sums here are all in dollars.
        const inUsd = mid === null || book === undefined ? null : book.currency === 1 ? mid.cents : fx === null ? null : convert(mid.cents, codeOf(book.currency), 'USD', fx)?.cents ?? null;
        known.set(name, inUsd ?? listed.get(name)?.lowestAskCents ?? null);
      }
    };
    if (names !== undefined) read([...new Set(names)]);
    return (name) => {
      if (!known.has(name)) read([name]);
      return known.get(name) ?? null;
    };
  }

  // ── crates and rules ──

  private async crates(accountIds: readonly string[]): Promise<CratesAnswer> {
    const [holdings, units] = await Promise.all([allHoldings(this.deps.invoke, this.deps.catalogue, accountIds), allUnits(this.deps.invoke, accountIds)]);
    const base = baseCurrencyOf(this.deps.settings());
    const fx = this.fx();
    const priceOf = this.priceOf(holdings.flatMap((row) => (row.marketHashName === null ? [] : [row.marketHashName])));
    const rules = this.deps.library.rules();
    const inside = new Map<string, NamedHolding[]>();
    for (const row of holdings) {
      if (row.location !== 'CASKET' || row.casketId === null) continue;
      const key = `${row.accountId}\u0000${row.casketId}`;
      const list = inside.get(key);
      if (list) list.push(row); else inside.set(key, [row]);
    }
    const crates = units.map((unit): Crate => {
      const rows = inside.get(`${unit.accountId}\u0000${unit.casketId}`) ?? [];
      const contents = new Map<string, number>();
      const items = new Map<string, Crate['top'][number]>();
      let usd = 0;
      for (const row of rows) {
        const category = row.category ?? 'Other';
        contents.set(category, (contents.get(category) ?? 0) + row.quantity);
        const cents = row.marketHashName === null ? null : priceOf(row.marketHashName);
        usd += (cents ?? 0) * row.quantity;
        const item = items.get(row.name) ?? { name: row.name, imageUrl: row.imageUrl, rarity: row.rarity ? { name: row.rarity.name, colour: row.rarity.colour } : null, quantity: 0, unitCents: cents };
        item.quantity += row.quantity;
        items.set(row.name, item);
      }
      const converted = base === 'USD' ? usd : fx === null ? null : convert(usd, 'USD', base, fx)?.cents ?? null;
      return {
        accountId: unit.accountId, casketId: unit.casketId, label: unit.label ?? 'Storage unit', count: unit.reportedCount, capacity: UNIT_CAPACITY, complete: unit.complete,
        contents: [...contents].map(([category, quantity]) => ({ category, quantity })).sort((left, right) => right.quantity - left.quantity),
        value: { cents: converted, complete: converted !== null, missingCurrencies: converted === null ? ['USD'] : [] },
        top: [...items.values()].sort((left, right) => (right.unitCents ?? 0) * right.quantity - (left.unitCents ?? 0) * left.quantity).slice(0, 6),
        rules: rules.filter((rule) => rule.accountId === unit.accountId && rule.casketIds.includes(unit.casketId)).map((rule) => ({ id: rule.id, name: rule.name, auto: rule.auto }))
      };
    });
    const loose = holdings.filter((row) => row.location === 'MAIN' && row.defIndex !== STORAGE_UNIT).reduce((sum, row) => sum + row.quantity, 0);
    return { base, crates: crates.sort((left, right) => left.accountId.localeCompare(right.accountId) || left.label.localeCompare(right.label, undefined, { numeric: true })), loose };
  }

  /** What one unit holds, what the account's inventory has room for, and what is already being moved. */
  private async inside(accountId: string, casketId: string): Promise<{ rows: NamedHolding[]; room: number; moving: Set<string> }> {
    const [rows, main, work] = await Promise.all([
      allHoldings(this.deps.invoke, this.deps.catalogue, [accountId], { location: 'CASKET', casketId }),
      this.deps.invoke({ type: 'inventory.page', accountIds: [accountId], pageSize: 1, filter: { location: 'MAIN' } } as EngineCommand) as Promise<PageEnvelope<unknown>>,
      this.deps.invoke({ type: 'work.open', accountIds: [accountId] } as EngineCommand) as Promise<{ rows: Array<{ localId: string | null; memberState: string; commandKind: string; quantity: number }> }>
    ]);
    const open = work.rows.filter((row) => row.localId !== null && !SETTLED.has(row.memberState));
    // A thing on its way out of any unit has its place in the inventory already spoken for.
    const coming = open.filter((row) => row.commandKind === 'RETRIEVE').reduce((sum, row) => sum + row.quantity, 0);
    const held = main.kind === 'page' ? main.total.quantity : INVENTORY_CAPACITY;
    return { rows, room: Math.max(0, INVENTORY_CAPACITY - held - coming), moving: new Set(open.map((row) => row.localId!)) };
  }

  private async contents(accountId: string, casketId: string): Promise<CrateContentsAnswer> {
    const [{ rows, room, moving }, units] = await Promise.all([this.inside(accountId, casketId), allUnits(this.deps.invoke, [accountId])]);
    const { base, priceIn } = this.inBase(rows.flatMap((row) => (row.marketHashName === null ? [] : [row.marketHashName])));
    return { base, room, items: crateItems(rows, priceIn, moving), complete: units.find((unit) => unit.casketId === casketId)?.complete ?? false };
  }

  private async takeOut(accountId: string, casketId: string, picks: readonly CratePick[]): Promise<{ quantity: number }> {
    const { rows, room, moving } = await this.inside(accountId, casketId);
    const members = planTakeOut(rows, picks, room, moving);
    // A rule that runs by itself must not put straight back what a person has just taken out.
    this.quietUntil.set(accountId, this.now().getTime() + AUTO_PAUSE_MS);
    for (const command of takeOutCommands(members)) await this.deps.invoke(command);
    this.deps.onChange();
    return { quantity: members.reduce((sum, member) => sum + member.quantity, 0) };
  }

  /** `priceOf`, answered in the person's own currency; a price with no exchange rate is no price. */
  private inBase(names: readonly string[]): { base: string; priceIn: (name: string) => number | null } {
    const base = baseCurrencyOf(this.deps.settings());
    const fx = this.fx();
    const priceOf = this.priceOf(names);
    return {
      base,
      priceIn: (name) => {
        const cents = priceOf(name);
        return cents === null || base === 'USD' ? cents : fx === null ? null : convert(cents, 'USD', base, fx)?.cents ?? null;
      }
    };
  }

  private async heldPrices(accountIds: readonly string[], filter: Record<string, unknown> | undefined): Promise<HeldPrices> {
    const resolved = this.deps.catalogue.resolveFilter(filter);
    const answer = await this.deps.invoke({ type: 'inventory.positions', accountIds: [...accountIds], ...(resolved === undefined ? {} : { filter: resolved }) } as EngineCommand) as PositionsEnvelope;
    const out: HeldPrices = { base: baseCurrencyOf(this.deps.settings()), groups: {}, names: {} };
    // Above the engine's cap there is no whole answer, and the list says so itself.
    if (answer.kind !== 'positions') return out;
    const rows = this.deps.catalogue.enrich(answer.rows as unknown as Array<Record<string, unknown>>) as unknown as Array<InventoryPositionRow & { marketHashName: string | null }>;
    const { priceIn } = this.inBase(rows.flatMap((row) => (row.marketHashName === null ? [] : [row.marketHashName])));
    for (const row of rows) {
      const cents = row.marketHashName === null ? null : priceIn(row.marketHashName);
      if (row.marketHashName !== null && cents !== null) out.names[row.marketHashName] = cents;
      const key = `${row.accountId}:${row.matchKey}`;
      const group = out.groups[key] ??= { cents: 0, priced: 0, quantity: 0, wears: 0 };
      group.quantity += row.quantity;
      group.wears += 1;
      if (cents !== null) { group.cents += cents * row.quantity; group.priced += row.quantity; }
    }
    return out;
  }

  private async plan(rules: readonly StorageRule[]): Promise<FullPlan> {
    const accounts = [...new Set(rules.map((rule) => rule.accountId))];
    if (accounts.length === 0) return { moves: [], quantity: 0, overflow: 0, held: 0, problems: [], members: new Map() };
    const [holdings, units] = await Promise.all([
      allHoldings(this.deps.invoke, this.deps.catalogue, accounts, { location: 'MAIN' }), allUnits(this.deps.invoke, accounts)
    ]);
    return planRules({ rules, holdings, units, priceOf: this.priceOf(holdings.flatMap((row) => (row.marketHashName === null ? [] : [row.marketHashName]))), now: this.now() });
  }

  private async run(accountIds: readonly string[], trigger: 'asked' | 'auto', ruleId?: string): Promise<{ quantity: number; error: string | null }> {
    let quantity = 0;
    const errors: string[] = [];
    for (const accountId of accountIds) {
      if (this.running.has(accountId)) continue;
      const rules = this.deps.library.rules().filter((rule) => rule.accountId === accountId && (ruleId === undefined || rule.id === ruleId) && (trigger === 'asked' || rule.auto));
      if (rules.length === 0) continue;
      this.running.add(accountId);
      this.quietUntil.set(accountId, this.now().getTime() + AUTO_PAUSE_MS);
      try {
        const plan = await this.plan(rules);
        if (plan.quantity === 0) continue;
        for (const { command } of commandsFor(plan)) await this.deps.invoke(command);
        quantity += plan.quantity;
        const summary = plan.moves.map((move) => `${move.quantity.toLocaleString('en')} into ${move.label}`).join(', ');
        this.deps.library.recordRun({ at: this.now().toISOString(), trigger, accountId, quantity: plan.quantity, summary, error: null });
        if (trigger === 'auto') this.deps.notify('Storage rules', `Putting away ${plan.quantity.toLocaleString('en')} ${plan.quantity === 1 ? 'item' : 'items'}: ${summary}.`, 'crates');
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        errors.push(message);
        this.deps.library.recordRun({ at: this.now().toISOString(), trigger, accountId, quantity: 0, summary: 'Nothing was moved', error: message });
        if (trigger === 'auto') this.deps.notify('Storage rules stopped', message, 'crates');
      } finally {
        this.running.delete(accountId);
        this.deps.onChange();
      }
    }
    return { quantity, error: errors[0] ?? null };
  }

  // ── trade-ups ──

  private async heldSkins(accountIds: readonly string[]): Promise<HeldSkin[]> {
    const [holdings, units] = await Promise.all([allHoldings(this.deps.invoke, this.deps.catalogue, accountIds), allUnits(this.deps.invoke, accountIds)]);
    const labels = new Map(units.map((unit) => [`${unit.accountId}\u0000${unit.casketId}`, unit.label ?? 'Storage unit']));
    const priceOf = this.priceOf(holdings.flatMap((row) => (row.marketHashName === null ? [] : [row.marketHashName])));
    const rules = this.skins.rules(priceOf);
    const now = this.now();
    return holdings.flatMap((row): HeldSkin[] => {
      if (row.paintWear === null || row.collection === null) return [];
      const tier = tierOf(row.rarity?.id);
      if (tier === null) return [];
      const input = this.skins.input({ localId: row.localId, accountId: row.accountId, key: row.matchKey, float: row.paintWear, costCents: null }, priceOf);
      if (input === null || rules.outcomesOf(row.collection.id, tier, input.stattrak).length === 0) return [];
      const { costCents: _cost, ...skin } = input;
      return [{
        ...skin, float: row.paintWear, tier, localId: row.localId, accountId: row.accountId, casketId: row.casketId,
        casketLabel: row.casketId === null ? null : labels.get(`${row.accountId}\u0000${row.casketId}`) ?? 'Storage unit', blocked: heldBack(row, now)
      }];
    }).sort((left, right) => left.tier - right.tier || left.name.localeCompare(right.name) || left.float - right.float);
  }

  private evaluate(inputs: readonly ContractInput[], feePercent: number): ContractResult {
    const priceOf = this.priceOf();
    const known = inputs.flatMap((input): MathInput[] => { const skin = this.skins.input(input, priceOf); return skin === null ? [] : [skin]; });
    const accounts = new Set(inputs.flatMap((input) => (input.accountId === null ? [] : [input.accountId])));
    const result = evaluateContract(known, this.skins.rules(priceOf), feePercent);
    return result.problem === null && accounts.size > 1 ? { ...result, problem: 'These skins are on different accounts. Move them to one account first.' } : result;
  }

  private async find(accountIds: readonly string[], feePercent: number, tier: number | null): Promise<FoundContract[]> {
    const priceOf = this.priceOf();
    const rules = this.skins.rules(priceOf);
    const found: FoundContract[] = [];
    // A contract is made on one account, so each is searched on its own.
    for (const accountId of accountIds) {
      const held = (await this.heldSkins([accountId])).filter((skin) => skin.blocked === null && (tier === null || skin.tier === tier));
      const byId = new Map(held.map((skin) => [skin.localId, skin]));
      const candidates: Candidate[] = held.map((skin) => ({ ...skin, id: skin.localId, costCents: null }));
      for (const contract of findContracts(candidates, rules, feePercent)) {
        found.push({
          inputs: contract.ids.map((id) => { const skin = byId.get(id)!; return { localId: id, accountId, key: skin.key, float: skin.float, costCents: null }; }),
          result: contract.result,
          title: `${TIER_NAMES[contract.result.tier ?? 0]}${contract.result.stattrak ? ' StatTrak™' : ''}: ${contract.collections.map((name) => name.replace(/^The | Collection$/g, '')).join(' and ')}`
        });
      }
    }
    return found.sort((left, right) => right.result.profitCents! - left.result.profitCents!).slice(0, 12);
  }

  // ── profit ──

  private async profit(accountIds: readonly string[]): Promise<ProfitAnswer> {
    const base = baseCurrencyOf(this.deps.settings());
    const store = this.deps.host.store;
    const inBase = (cents: number, currency: string, at: string): number | null =>
      currency === base ? cents : convert(cents, currency, base, store.fxAt(at.slice(0, 10)) ?? this.fx())?.cents ?? null;
    const events: TradeEvent[] = [];
    let unpricedEvents = 0;
    for (const row of await this.history(accountIds)) {
      if (row.hashName === null || (row.eventType !== 3 && row.eventType !== 4)) continue;
      const code = row.currency === null ? null : codeOf(row.currency);
      const cents = row.amountCents === null || !code ? null : inBase(row.amountCents, code, row.occurredAt);
      if (cents === null) { unpricedEvents += 1; continue; }
      events.push({ name: row.hashName, side: row.eventType === 3 ? 'sell' : 'buy', at: row.occurredAt, quantity: 1, cents });
    }
    for (const accountId of accountIds) {
      for (const row of await this.csfloatTrades(accountId)) {
        if (row.priceCents === null || row.state !== 'verified') continue;
        const purchase = row.reason === 'Purchase';
        const at = row.tradedAt ?? row.observedAt ?? this.now().toISOString();
        // CSFloat keeps two percent of a sale; a buyer pays the price shown.
        const cents = inBase(purchase ? row.priceCents : Math.round(row.priceCents * 0.98), 'USD', at);
        if (cents === null) { unpricedEvents += 1; continue; }
        events.push({ name: row.name, side: purchase ? 'buy' : 'sell', at, quantity: 1, cents });
      }
    }
    const lots = this.deps.library.lots();
    for (const lot of lots) {
      const cents = inBase(lot.unitCents * lot.quantity, lot.currency, lot.boughtAt);
      if (cents === null) unpricedEvents += 1; else events.push(lotEvent(lot, cents));
    }

    const holdings = await allHoldings(this.deps.invoke, this.deps.catalogue, accountIds);
    const priceOf = this.priceOf(holdings.flatMap((row) => (row.marketHashName === null ? [] : [row.marketHashName])));
    const held = new Map<string, HeldPosition>();
    for (const row of holdings) {
      if (row.marketHashName === null) continue;
      const usd = priceOf(row.marketHashName);
      const position = held.get(row.marketHashName) ?? { quantity: 0, unitCents: usd === null ? null : base === 'USD' ? usd : convert(usd, 'USD', base, this.fx())?.cents ?? null };
      position.quantity += row.quantity;
      held.set(row.marketHashName, position);
    }
    const summary = matchProfit(events, held);
    const pictures = this.pictures(summary.items.map((item) => item.name));
    const dates = events.map((event) => event.at).sort();
    return {
      base, totals: { ...summary.totals, unpricedEvents }, months: summary.months, lots,
      items: summary.items.map((item) => ({ ...item, ...pictures(item.name) })), from: dates[0] ?? null, to: dates[dates.length - 1] ?? null,
      history: await this.coverage(accountIds)
    };
  }

  private async coverage(accountIds: readonly string[]): Promise<ProfitAnswer['history']> {
    const rows = (await Promise.all(accountIds.map((accountId) => this.deps.invoke({ type: 'history.coverage', accountId }).catch(() => [])))).flat() as
      Array<{ surface: string; covered: number; remaining: number | null; stopped: string | null; complete: number }>;
    const market = rows.filter((row) => row.surface === 'steam-market-history');
    const remaining = market.map((row) => row.remaining);
    return {
      read: market.reduce((sum, row) => sum + row.covered, 0),
      remaining: remaining.some((count) => count === null) ? null : remaining.reduce<number>((sum, count) => sum + (count ?? 0), 0),
      whole: market.length > 0 && remaining.every((count) => count === 0)
    };
  }

  private async history(accountIds: readonly string[]): Promise<HistoryPageRow[]> {
    const rows: HistoryPageRow[] = [];
    let cursor: string | null = null;
    do {
      const page = await this.deps.invoke({ type: 'history.page', accountIds: [...accountIds], pageSize: 250, ...(cursor === null ? {} : { cursor }) }) as PageEnvelope<HistoryPageRow>;
      if (page.kind !== 'page') return this.history(accountIds);
      rows.push(...page.rows);
      cursor = page.nextCursor;
    } while (cursor !== null);
    return rows;
  }

  private async csfloatTrades(accountId: string): Promise<Array<{ name: string; priceCents: number | null; state: string; reason: string | null; observedAt: string | null; tradedAt?: string | null }>> {
    const rows: Awaited<ReturnType<Workshop['csfloatTrades']>> = [];
    let cursor: string | null = null;
    do {
      const page = await this.deps.invoke({ type: 'csfloat.page', accountId, book: 'sales', ...(cursor === null ? {} : { cursor }) } as EngineCommand)
        .catch(() => null) as { rows: typeof rows; nextCursor: string | null } | null;
      if (page === null) return rows;
      rows.push(...page.rows);
      cursor = page.nextCursor;
    } while (cursor !== null);
    return rows;
  }

  // ── market ──

  private async market(query: MarketQuery): Promise<MarketAnswer> {
    const held = query.accountIds.length === 0 ? new Map<string, number>() : await this.heldNames(query.accountIds);
    const alerts = new Map<string, number>();
    for (const alert of this.deps.library.alerts()) if (alert.firedAt === null) alerts.set(alert.name, (alerts.get(alert.name) ?? 0) + 1);
    const base = baseCurrencyOf(this.deps.settings());
    const { total, rows } = this.table.query(query, { held, watched: this.deps.library.watched(), alerts });
    return {
      base, rate: base === 'USD' ? 1 : this.fx()?.rates[base] ?? null, total, rows,
      lists: this.deps.host.store.quoteMeta().map((meta) => ({ venue: meta.venue, fetchedAt: meta.fetchedAt, count: meta.count, error: meta.error })),
      busy: this.deps.host.quotes.busy(), categories: this.table.categories()
    };
  }

  private async heldNames(accountIds: readonly string[]): Promise<Map<string, number>> {
    const answer = await this.deps.invoke({ type: 'inventory.positions', accountIds: [...accountIds] }).catch(() => null) as { kind?: string; rows?: Array<Record<string, unknown>> } | null;
    const out = new Map<string, number>();
    if (answer?.kind !== 'positions' || !answer.rows) return out;
    for (const row of this.deps.catalogue.enrich(answer.rows)) {
      if (row.marketHashName !== null) out.set(row.marketHashName, (out.get(row.marketHashName) ?? 0) + Number((row as Record<string, unknown>).quantity ?? 0));
    }
    return out;
  }

  private compare(name: string): CompareAnswer {
    const base = baseCurrencyOf(this.deps.settings());
    const fx = this.fx();
    const trend = this.deps.host.store.trends([name]).get(name) ?? null;
    return {
      name, base, trend, trendPercent: trend ? momentumPercent(trend) : null, watched: this.deps.library.watched().has(name),
      alerts: this.alerts().filter((alert) => alert.name === name),
      rows: this.deps.host.store.quotesFor(name).map((row) => ({
        venue: row.venue, askCents: row.askCents, bidCents: row.bidCents, askUnits: row.askUnits, bidUnits: row.bidUnits, at: row.at,
        converted: base === 'USD' || row.askCents === null ? null : convert(row.askCents, 'USD', base, fx)
      }))
    };
  }

  private priceFor(alert: Pick<StoredAlert, 'name' | 'venue'>): number | null {
    return this.deps.host.listed([alert.name], alert.venue).get(alert.name)?.lowestAskCents ?? null;
  }

  private alerts(): PriceAlert[] {
    const stored = this.deps.library.alerts();
    const pictures = this.pictures(stored.map((alert) => alert.name));
    return stored.map((alert) => ({ ...alert, currentCents: this.priceFor(alert), imageUrl: pictures(alert.name).imageUrl }));
  }

  private checkAlerts(): void {
    let fired = false;
    for (const alert of this.deps.library.alerts()) {
      if (alert.firedAt !== null) continue;
      const cents = this.priceFor(alert);
      if (cents === null || (alert.direction === 'below' ? cents > alert.cents : cents < alert.cents)) continue;
      this.deps.library.fireAlert(alert.id, this.now().toISOString(), cents);
      this.deps.notify(alert.name, `Now ${usd(cents)}${alert.venue === 'lowest' ? '' : ` on ${VENUE_WORDS[alert.venue]}`}. You asked to hear when it was ${alert.direction === 'below' ? 'at or under' : 'at or over'} ${usd(alert.cents)}.`, 'market');
      fired = true;
    }
    if (fired) this.deps.onChange();
  }

  private pictures(names: readonly string[]): (name: string) => { imageUrl: string | null; rarity: { name: string; colour: string } | null } {
    const found = new Map(this.deps.catalogue.entriesByName(names).map(([name, entry]) => [name, {
      imageUrl: cachedImageUrl(entry.image), rarity: entry.rarity ? { name: entry.rarity.name, colour: entry.rarity.colour } : null
    }]));
    return (name) => found.get(name) ?? { imageUrl: null, rarity: null };
  }

  // ── export ──

  private async export(command: Extract<WorkshopCommand, { type: 'export.csv' }>): Promise<{ path: string | null; rows: number }> {
    const day = this.now().toISOString().slice(0, 10);
    const path = await this.deps.saveAs(`cratekeep-${command.what}-${day}.csv`);
    if (path === null) return { path: null, rows: 0 };
    const dollars = (cents: number | null): number | null => (cents === null ? null : cents / 100);
    let header: string[];
    let rows: Array<Array<string | number | null>>;
    if (command.what === 'inventory') {
      const holdings = await allHoldings(this.deps.invoke, this.deps.catalogue, command.accountIds);
      const units = new Map((await allUnits(this.deps.invoke, command.accountIds)).map((unit) => [unit.casketId, unit.label ?? 'Storage unit']));
      const priceOf = this.priceOf(holdings.flatMap((row) => (row.marketHashName === null ? [] : [row.marketHashName])));
      header = ['Account', 'Item', 'Market name', 'Category', 'Rarity', 'Collection', 'Float', 'Pattern', 'Quantity', 'Where', 'Listed', 'Price USD', 'Value USD'];
      rows = holdings.map((row) => {
        const cents = row.marketHashName === null ? null : priceOf(row.marketHashName);
        return [row.accountId, row.name, row.marketHashName, row.category, row.rarity?.name ?? null, row.collection?.name ?? null, row.paintWear, row.paintSeed, row.quantity,
          row.casketId === null ? 'Inventory' : units.get(row.casketId) ?? 'Storage unit', row.steamListed ? 'Steam' : row.csfloatListed ? 'CSFloat' : '', dollars(cents), dollars(cents === null ? null : cents * row.quantity)];
      });
    } else if (command.what === 'profit') {
      const answer = await this.profit(command.accountIds);
      header = ['Item', 'Bought', 'Spent', 'Sold', 'Received', 'Realised profit', 'Sold with no known cost', 'Held', 'Held with known cost', 'Cost of those', 'Unrealised profit', 'Currency'];
      rows = answer.items.map((item) => [item.name, item.bought, dollars(item.spentCents), item.sold, dollars(item.receivedCents), dollars(item.realisedCents), item.unmatchedSold, item.held, item.costedHeld,
        dollars(item.costBasisCents), dollars(item.unrealisedCents), answer.base]);
    } else {
      const query: MarketQuery = { ...(command.query ?? { search: '', category: null, scope: 'all', accountIds: [], minCents: null, maxCents: null, minUnits: 0, sort: 'name', direction: 'asc' }), offset: 0, limit: 200_000 } as MarketQuery;
      const answer = await this.market(query);
      header = ['Item', 'Category', 'Steam USD', 'Skinport USD', 'CSFloat USD', 'Market.CSGO USD', 'Waxpeer USD', 'LIS-SKINS USD', 'Lowest elsewhere USD', 'Under Steam %', '7 days against 30 %', 'Skinport sales in 30 days', 'Held'];
      rows = answer.rows.map((row) => [row.name, row.category, ...(['steam', 'skinport', 'csfloat', 'marketcsgo', 'waxpeer', 'lisskins'] as const).map((venue: VenueQuoteId) => dollars(row.asks[venue] ?? null)),
        dollars(row.lowest?.cents ?? null), row.gapPercent, row.trendPercent, row.volume30d, row.held]);
    }
    await writeFile(path, toCsv(header, rows), 'utf8');
    return { path, rows: rows.length };
  }
}

const VENUE_WORDS: Readonly<Record<VenueQuoteId, string>> = { steam: 'Steam', skinport: 'Skinport', csfloat: 'CSFloat', marketcsgo: 'Market.CSGO', waxpeer: 'Waxpeer', lisskins: 'LIS-SKINS' };

function usd(cents: number): string {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(cents / 100);
}

/** A Steam currency number as its ISO code; empty for one this build does not know, which converts to nothing. */
function codeOf(currency: number): string {
  return currencyById(currency)?.code ?? '';
}
