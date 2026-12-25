import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import type {
  AccountId, AccountOrderBook, Authed, CasketRead, EnginePorts, GcEvent, GcStatus, MarketBuyOrder, MarketListing, MutationOutcome, MyHistoryActionsPage,
  MyListingsPage, RawEconItem, SteamAuthPort, SteamGcPort, SteamMarketPort, SteamPersonaPort, SteamTradePort, SteamInGameStorePort, StorageUnit, ClockPort
} from '@cratekeep/ports';

/**
 * A make-believe Steam: accounts, inventories, storage units, listings and a trading past, kept in a
 * file and answered through the same ports the real one is.
 *
 * It is what `--demo` runs on and what the tests drive, so everything above it is the shipped engine:
 * a storage rule in the demo is planned, sent, paced, observed and settled exactly as on a real
 * account, and only the far end is pretend. It talks to nothing. Moves take a fraction of a second,
 * the way the Game Coordinator's do, and what was done is still done after a restart.
 */
export type DemoItem = RawEconItem & { marketHashName: string };
export type DemoAccount = {
  id: string; steamId64: string; accountName: string; personaName: string; avatarHash: string;
  walletCents: number; currency: number;
  items: DemoItem[];
  units: Array<{ id: string; label: string | null }>;
  history: Array<{ id: string; type: 3 | 4; at: string; name: string; cents: number }>;
  listings: Array<{ id: string; assetId: string; receiveCents: number; buyerCents: number }>;
  buyOrders: Array<{ id: string; name: string; cents: number; quantity: number }>;
};
export type DemoFile = { version: 1; accounts: DemoAccount[] };

const UNIT = 1201;
const CAPACITY = 1_000;
const ok = (evidence: string): MutationOutcome => ({ kind: 'SUBMITTED', evidence, raw: null });
const no = (reason: string): MutationOutcome => ({ kind: 'DEFINITIVELY_REJECTED', reason, raw: null });

class EventQueue {
  private readonly held: GcEvent[] = [];
  private waiting: ((event: GcEvent) => void) | null = null;

  push(event: GcEvent): void {
    if (this.waiting) { const wake = this.waiting; this.waiting = null; wake(event); } else this.held.push(event);
  }

  drain(): GcEvent[] {
    return this.held.splice(0);
  }

  iterable(): AsyncIterable<GcEvent> {
    const next = (): Promise<IteratorResult<GcEvent>> => {
      const event = this.held.shift();
      if (event) return Promise.resolve({ value: event, done: false });
      return new Promise((resolve) => { this.waiting = (value) => resolve({ value, done: false }); });
    };
    return { [Symbol.asyncIterator]: () => ({ next }) };
  }
}

export class DemoWorld {
  private readonly file: DemoFile;
  private readonly queues = new Map<string, EventQueue>();
  private readonly connected = new Set<string>();
  private readonly signedOut = new Set<string>();
  private generation = 1;
  private saving: ReturnType<typeof setTimeout> | null = null;
  private sequence = Date.now();

  constructor(private readonly path: string | null, file?: DemoFile, private readonly moveMs = 140) {
    this.file = file ?? JSON.parse(readFileSync(path!, 'utf8')) as DemoFile;
  }

  get accounts(): readonly DemoAccount[] {
    return this.file.accounts;
  }

  hasStoredCredential(id: string): boolean {
    return this.file.accounts.some((account) => account.id === id) && !this.signedOut.has(id);
  }

  private account(id: string): DemoAccount {
    const found = this.file.accounts.find((account) => account.id === id);
    if (!found) throw new Error('The demo has no such account. Close it and open Cratekeep without --demo to add your own.');
    return found;
  }

  private queue(id: string): EventQueue {
    const held = this.queues.get(id) ?? new EventQueue();
    this.queues.set(id, held);
    return held;
  }

  private changed(): void {
    if (this.path === null || this.saving !== null) return;
    this.saving = setTimeout(() => {
      this.saving = null;
      const temporary = `${this.path!}.tmp`;
      writeFileSync(temporary, JSON.stringify(this.file), 'utf8');
      renameSync(temporary, this.path!);
    }, 400);
  }

  private raw(item: DemoItem): RawEconItem {
    const { marketHashName: _name, ...raw } = item;
    return raw;
  }

  private unitItem(account: DemoAccount, unit: DemoAccount['units'][number]): RawEconItem {
    return { id: unit.id, defIndex: UNIT, quality: 4, customName: unit.label, casketContainsCount: this.count(account, unit.id) };
  }

  private count(account: DemoAccount, casketId: string): number {
    return account.items.filter((item) => item.casketId === casketId).length;
  }

  private pause(ms = this.moveMs): Promise<void> {
    return ms === 0 ? Promise.resolve() : new Promise((resolve) => setTimeout(resolve, ms));
  }

  private authed(id: string): Authed {
    const account = this.account(id);
    this.signedOut.delete(id);
    return { kind: 'authed', accountName: account.accountName, steamId64: account.steamId64 };
  }

  readonly auth: SteamAuthPort = {
    beginQrLogin: () => Promise.reject(new Error('This is the demo, on made-up accounts. Open Cratekeep without --demo to sign in to Steam.')),
    pollQrLogin: async () => ({ kind: 'expired' }),
    beginCredentialLogin: () => Promise.reject(new Error('This is the demo, on made-up accounts. Do not type a real password here.')),
    submitGuardCode: () => Promise.reject(new Error('This is the demo.')),
    cancelLogin: async () => undefined,
    refreshSession: async (id) => { await this.pause(); return this.authed(id); },
    getWebSession: async (id) => ({ cookies: [], sessionId: 'demo', steamId64: this.account(id).steamId64 }),
    status: async (id) => {
      const account = this.account(id);
      return this.signedOut.has(id) ? { kind: 'signed-out' } : { kind: 'authenticated', steamId64: account.steamId64, accountName: account.accountName };
    },
    signOut: async (id) => { this.signedOut.add(id); this.connected.delete(id); },
    forgetSignIn: async (id) => { this.signedOut.add(id); this.connected.delete(id); },
    hasStoredCredential: async (id) => this.hasStoredCredential(id)
  };

  private async move(id: string, casketId: string, itemId: string, adding: boolean): Promise<MutationOutcome> {
    if (!this.connected.has(id)) return no('gc-disconnected');
    await this.pause();
    const account = this.account(id);
    const unit = account.units.find((entry) => entry.id === casketId);
    const item = account.items.find((entry) => entry.id === itemId);
    if (!unit || !item) return no('unknown-item');
    if (adding ? item.casketId != null : item.casketId !== casketId) return no('item-elsewhere');
    if (adding && this.count(account, casketId) >= CAPACITY) return no('casket-full');
    const before = this.unitItem(account, unit);
    item.casketId = adding ? casketId : null;
    this.generation += 1;
    const queue = this.queue(id);
    queue.push(adding ? { kind: 'removed', itemId, generation: this.generation } : { kind: 'added', item: this.raw(item), generation: this.generation });
    this.generation += 1;
    queue.push({ kind: 'updated', previousItem: before, item: this.unitItem(account, unit), generation: this.generation });
    this.changed();
    return ok(adding ? 'CasketAdded notification' : 'CasketRemoved notification');
  }

  readonly gc: SteamGcPort = {
    connect: async (id) => { this.account(id); await this.pause(); this.connected.add(id); return { connected: true, generation: this.generation }; },
    connectionStatus: (id): GcStatus => ({
      state: this.connected.has(id) ? 'CONNECTED' : 'DISCONNECTED', generation: this.connected.has(id) ? this.generation : null, detail: null, observedAt: new Date().toISOString()
    }),
    getInventorySnapshot: async (id) => {
      const account = this.account(id);
      return { items: [...account.items.filter((item) => item.casketId == null).map((item) => this.raw(item)), ...account.units.map((unit) => this.unitItem(account, unit))], generation: this.generation };
    },
    events: (id) => this.queue(id).iterable(),
    drainEvents: (id) => this.queue(id).drain(),
    listStorageUnits: async (id): Promise<StorageUnit[]> => {
      const account = this.account(id);
      return account.units.map((unit) => ({ casketId: unit.id, label: unit.label, containsCount: this.count(account, unit.id), generation: this.generation }));
    },
    getCasketContents: async (id, casketId): Promise<CasketRead> => {
      await this.pause();
      const items = this.account(id).items.filter((item) => item.casketId === casketId).map((item) => this.raw(item));
      return { casketId, items, containsCount: items.length, countGeneration: this.generation, itemsGeneration: this.generation, completeness: 'complete', transport: 'wire' };
    },
    addToCasket: (id, casketId, itemId) => this.move(id, casketId, itemId, true),
    removeFromCasket: (id, casketId, itemId) => this.move(id, casketId, itemId, false),
    openCrate: async () => no('demo'),
    activateTerminal: async () => no('demo'),
    readTerminalOffer: async (_id, terminalId) => ({ terminalId, state: 'SEALED', offer: null, pointsRemaining: null, expiresAt: null, generation: this.generation, completeness: 'cached' }),
    advanceTerminalOffer: async () => no('demo'),
    nameItem: async (id, itemId, name) => {
      await this.pause();
      const account = this.account(id);
      const unit = account.units.find((entry) => entry.id === itemId);
      if (!unit) return no('unknown-item');
      const before = this.unitItem(account, unit);
      unit.label = name;
      this.generation += 1;
      this.queue(id).push({ kind: 'updated', previousItem: before, item: this.unitItem(account, unit), generation: this.generation });
      this.changed();
      return ok('NameItem notification');
    },
    getKeychainCharges: async () => ({ charges: 0, generation: this.generation }),
    applyKeychain: async () => no('demo'),
    removeKeychain: async () => no('demo'),
    useItem: async () => no('demo'),
    disconnect: (id) => { this.connected.delete(id); }
  };

  private listing(account: DemoAccount, row: DemoAccount['listings'][number]): MarketListing {
    const item = account.items.find((entry) => entry.id === row.assetId);
    return {
      listingId: row.id, asset: { appId: 730, assetId: row.assetId, marketHashName: item?.marketHashName ?? 'Item' }, priceReceiveCents: row.receiveCents,
      feeCents: row.buyerCents - row.receiveCents, buyerPriceCents: row.buyerCents, currency: account.currency, status: 2, active: true
    };
  }

  readonly market: SteamMarketPort = {
    getMyHistoryActionsPage: async (id, start, count): Promise<MyHistoryActionsPage> => {
      const account = this.account(id);
      const all = [...account.history].sort((left, right) => right.at.localeCompare(left.at));
      const code = 2_000 + account.currency;
      return {
        start, count, more: start + count < all.length,
        events: all.slice(start, start + count).map((row) => ({
          listingId: row.id, eventType: row.type, occurredAt: row.at, listingUnits: 1, hashName: row.name,
          raw: { purchase: row.type === 3 ? { received_amount: row.cents, received_currencyid: code } : { paid_amount: row.cents, paid_fee: 0, currencyid: code } }
        }))
      };
    },
    getMyListingsPage: async (id, start, count): Promise<MyListingsPage> => {
      const account = this.account(id);
      const orders: MarketBuyOrder[] = account.buyOrders.map((row) => ({
        buyOrderId: row.id, appId: 730, hashName: row.name, currency: account.currency, priceCents: row.cents, quantity: row.quantity, quantityRemaining: row.quantity
      }));
      const listings = account.listings.map((row) => this.listing(account, row));
      return { success: true, start, totalCount: listings.length, listings: listings.slice(start, start + count), listingsOnHold: [], listingsToConfirm: [], buyOrders: orders, numActiveListings: listings.length };
    },
    createSellListing: async (id, assetId, receiveCents) => {
      await this.pause(300);
      const account = this.account(id);
      if (!account.items.some((item) => item.id === assetId && item.casketId == null)) return no('unknown-item');
      account.listings.push({ id: String(this.sequence += 1), assetId, receiveCents, buyerCents: receiveCents + Math.max(1, Math.floor(receiveCents * 0.05)) + Math.max(1, Math.floor(receiveCents * 0.1)) });
      this.changed();
      return ok('sellitem');
    },
    removeListing: async (id, listingId) => {
      await this.pause(300);
      const account = this.account(id);
      account.listings = account.listings.filter((row) => row.id !== listingId);
      this.changed();
      return ok('removelisting');
    },
    createBuyOrder: async (id, request) => {
      await this.pause(300);
      const account = this.account(id);
      account.buyOrders.push({ id: String(this.sequence += 1), name: request.marketHashName, cents: Math.round(request.priceTotalCents / request.quantity), quantity: request.quantity });
      this.changed();
      return ok('createbuyorder');
    },
    cancelBuyOrder: async (id, orderId) => {
      await this.pause(300);
      const account = this.account(id);
      account.buyOrders = account.buyOrders.filter((row) => row.id !== orderId);
      this.changed();
      return ok('cancelbuyorder');
    },
    getBuyOrderStatus: async (id, orderId) => {
      const row = this.account(id).buyOrders.find((entry) => entry.id === orderId);
      return { active: row !== undefined, purchased: 0, quantity: row?.quantity ?? 0, quantityRemaining: row?.quantity ?? 0 };
    },
    getWallet: async (id) => {
      const account = this.account(id);
      return { balanceCents: account.walletCents, delayedBalanceCents: 0, currency: account.currency, observedAt: new Date().toISOString() };
    },
    getOrderBook: async (): Promise<AccountOrderBook | null> => null
  };

  readonly trade: SteamTradePort = {
    getMyTradeUrl: async (id) => ({ partnerAccountId: this.account(id).steamId64.slice(-9), steamId64: this.account(id).steamId64, token: 'demo' }),
    getHoldDurations: async () => ({ mySeconds: 0, theirSeconds: 0 }),
    getTradeInventoryPage: async (id) => {
      const items = this.account(id).items.filter((item) => item.casketId == null).map((item) => ({
        appId: 730, contextId: '2', assetId: item.id, tradable: true, marketable: true, name: item.marketHashName, classId: '0', instanceId: '0', amount: 1, marketHashName: item.marketHashName
      }));
      return { items: items as never, nextCursor: null, total: items.length };
    },
    sendOffer: async () => no('demo'),
    acceptOffer: async () => no('demo'),
    cancelOffer: async () => no('demo'),
    declineOffer: async () => no('demo'),
    getTradeOffersPage: async () => ({ success: true, sent: [], received: [], nextCursor: null }),
    getTradeHistoryPage: async () => ({ success: true, trades: [], more: false, totalTrades: 0 })
  };

  readonly persona: SteamPersonaPort = {
    getPersonas: async (_id, steamIds) => steamIds.flatMap((steamId64) => {
      const account = this.file.accounts.find((entry) => entry.steamId64 === steamId64);
      return account ? [{ steamId64, personaName: account.personaName, avatarHash: account.avatarHash }] : [];
    })
  };

  readonly inGameStore: SteamInGameStorePort = {
    getPriceSheet: () => Promise.reject(new Error('The in-game store is not part of the demo.')),
    initPurchase: async () => no('demo'),
    awaitApproval: () => Promise.reject(new Error('The in-game store is not part of the demo.')),
    finalizePurchase: async () => no('demo'),
    cancelPurchase: async () => no('demo')
  };

  ports(clock: ClockPort): EnginePorts {
    return { auth: this.auth, gc: this.gc, market: this.market, trade: this.trade, inGameStore: this.inGameStore, persona: this.persona, clock };
  }
}

export type { AccountId };
