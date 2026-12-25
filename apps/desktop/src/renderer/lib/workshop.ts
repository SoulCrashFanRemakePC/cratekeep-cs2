import { useCallback, useEffect, useRef, useState } from 'react';
import { WORKSHOP_SURFACE } from '../../shared/workshop.js';
import type {
  AlertDraft, CompareAnswer, ContractInput, ContractResult, ContractSkin, CrateContentsAnswer, CratePick, CratesAnswer, HeldPrices, FoundContract, HeldSkin, MarketAnswer, MarketQuery, PriceAlert,
  ProfitAnswer, RuleDraft, RulePlan, RuleRun, SavedContract, StorageRule, WorkshopCommand
} from '../../shared/workshop.js';

const ask = <T>(command: WorkshopCommand): Promise<T> => window.trading.invoke(command) as Promise<T>;
const scope = (ids: readonly string[]): string[] => [...ids];

/** Every question the added pages ask main, in one place, each with its answer's shape. */
export const workshop = {
  crates: (accountIds: readonly string[]) => ask<CratesAnswer>({ type: 'crates.read', accountIds: scope(accountIds) }),
  crateContents: (accountId: string, casketId: string) => ask<CrateContentsAnswer>({ type: 'crates.contents', accountId, casketId }),
  takeOut: (accountId: string, casketId: string, picks: readonly CratePick[]) => ask<{ quantity: number }>({ type: 'crates.takeOut', accountId, casketId, picks: [...picks] }),
  heldPrices: (accountIds: readonly string[], filter?: Record<string, unknown>) => ask<HeldPrices>({ type: 'prices.held', accountIds: scope(accountIds), ...(filter ? { filter } : {}) }),
  rules: () => ask<StorageRule[]>({ type: 'rules.list' }),
  saveRule: (rule: RuleDraft) => ask<StorageRule>({ type: 'rules.save', rule }),
  deleteRule: (id: string) => ask<StorageRule[]>({ type: 'rules.delete', id }),
  orderRules: (ids: readonly string[]) => ask<StorageRule[]>({ type: 'rules.order', ids: [...ids] }),
  planRules: (accountIds: readonly string[], ruleId?: string) => ask<RulePlan>({ type: 'rules.plan', accountIds: scope(accountIds), ...(ruleId ? { ruleId } : {}) }),
  planDraft: (draft: RuleDraft) => ask<RulePlan>({ type: 'rules.plan', accountIds: [draft.accountId], draft }),
  runRules: (accountIds: readonly string[], ruleId?: string) => ask<{ quantity: number; error: string | null }>({ type: 'rules.run', accountIds: scope(accountIds), ...(ruleId ? { ruleId } : {}) }),
  ruleRuns: () => ask<RuleRun[]>({ type: 'rules.runs' }),
  heldSkins: (accountIds: readonly string[]) => ask<HeldSkin[]>({ type: 'tradeup.held', accountIds: scope(accountIds) }),
  searchSkins: (text: string, tier: number | null, stattrak: boolean | null) => ask<ContractSkin[]>({ type: 'tradeup.search', text, tier, stattrak }),
  evaluate: (inputs: readonly ContractInput[], feePercent: number) => ask<ContractResult>({ type: 'tradeup.evaluate', inputs: [...inputs], feePercent }),
  findContracts: (accountIds: readonly string[], feePercent: number, tier: number | null) => ask<FoundContract[]>({ type: 'tradeup.find', accountIds: scope(accountIds), feePercent, tier }),
  savedContracts: () => ask<SavedContract[]>({ type: 'tradeup.saved' }),
  saveContract: (name: string, inputs: readonly ContractInput[], feePercent: number) => ask<SavedContract[]>({ type: 'tradeup.save', name, inputs: [...inputs], feePercent }),
  forgetContract: (id: string) => ask<SavedContract[]>({ type: 'tradeup.forget', id }),
  profit: (accountIds: readonly string[]) => ask<ProfitAnswer>({ type: 'profit.read', accountIds: scope(accountIds) }),
  addLot: (lot: { name: string; quantity: number; unitCents: number; currency: string; boughtAt: string; note: string }) => ask<null>({ type: 'profit.addLot', ...lot }),
  removeLot: (id: string) => ask<null>({ type: 'profit.removeLot', id }),
  market: (query: MarketQuery) => ask<MarketAnswer>({ type: 'market.table', query }),
  compare: (name: string) => ask<CompareAnswer>({ type: 'market.compare', name }),
  refreshLists: () => ask<null>({ type: 'market.refreshLists' }),
  watch: (name: string, watched: boolean) => ask<null>({ type: 'market.watch', name, watched }),
  alerts: () => ask<PriceAlert[]>({ type: 'alerts.list' }),
  addAlert: (alert: AlertDraft) => ask<PriceAlert[]>({ type: 'alerts.add', alert }),
  removeAlert: (id: string) => ask<PriceAlert[]>({ type: 'alerts.remove', id }),
  export: (what: 'inventory' | 'profit' | 'market', accountIds: readonly string[], query?: MarketQuery) =>
    ask<{ path: string | null; rows: number }>({ type: 'export.csv', what, accountIds: scope(accountIds), ...(query ? { query } : {}) })
};

/** A failure as a sentence, without the words Electron puts in front of it. */
export function failureText(failure: unknown): string {
  const text = failure instanceof Error ? failure.message : String(failure);
  return text.replace(/^Error invoking remote method ['"][^'"]+['"]:\s*(?:Error:\s*)?/i, '').trim();
}

export type Read<T> = { value: T | null; loading: boolean; error: string | null; reload: () => void };

/**
 * An answer that keeps itself current: read on mount, whenever `key` changes, and again when one of
 * `surfaces` moves, coalesced so a storage run of a thousand moves is a read a second and not a
 * thousand. The last answer stays on screen while the next is on its way.
 */
export function useRead<T>(key: string, read: () => Promise<T>, surfaces: readonly string[] = [WORKSHOP_SURFACE]): Read<T> {
  const [state, setState] = useState<{ key: string; value: T | null; loading: boolean; error: string | null }>({ key, value: null, loading: true, error: null });
  const latest = useRef(read);
  latest.current = read;
  const turn = useRef(0);
  const run = useCallback((): void => {
    const mine = turn.current += 1;
    setState((current) => ({ ...current, loading: true }));
    latest.current()
      .then((value) => { if (turn.current === mine) setState({ key, value, loading: false, error: null }); })
      .catch((failure: unknown) => { if (turn.current === mine) setState((current) => ({ ...current, loading: false, error: failureText(failure) })); });
  }, [key]);
  useEffect(() => { run(); return () => { turn.current += 1; }; }, [run]);
  const heard = surfaces.join(' ');
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const wanted = new Set(heard.split(' '));
    const unsubscribe = window.trading.subscribe((notice) => {
      if (timer !== null || !notice.surfaces.some((surface) => wanted.has(surface))) return;
      timer = setTimeout(() => { timer = null; run(); }, 900);
    });
    return () => { unsubscribe(); if (timer !== null) clearTimeout(timer); };
  }, [heard, run]);
  return { value: state.value, loading: state.loading, error: state.error, reload: run };
}

/** What a holding moving is announced on. */
export const INVENTORY_SURFACES = ['gc-inventory', 'gc-storage-units', 'gc-casket', 'gc-event', WORKSHOP_SURFACE] as const;

/** What a crate's contents are drawn as: weapons of every sort are skins here, and one hue belongs to one kind on every page. */
const KINDS: ReadonlyArray<{ label: string; categories: readonly string[] }> = [
  { label: 'Cases', categories: ['Container'] }, { label: 'Stickers', categories: ['Sticker'] }, { label: 'Charms', categories: ['Charm'] },
  { label: 'Graffiti', categories: ['Graffiti'] }, { label: 'Patches', categories: ['Patch'] }, { label: 'Agents', categories: ['Agent'] },
  { label: 'Skins', categories: ['Rifle', 'Pistol', 'SMG', 'Heavy', 'Knife', 'Gloves', 'Equipment'] }
];
export type ContentPart = { label: string; quantity: number; hue: string };

export function contentParts(contents: ReadonlyArray<{ category: string; quantity: number }>): ContentPart[] {
  const sums = new Map<number, number>();
  for (const { category, quantity } of contents) {
    const at = KINDS.findIndex((kind) => kind.categories.includes(category));
    sums.set(at === -1 ? KINDS.length : at, (sums.get(at === -1 ? KINDS.length : at) ?? 0) + quantity);
  }
  return [...sums].sort(([left], [right]) => left - right).map(([at, quantity]) => ({ label: KINDS[at]?.label ?? 'Other', quantity, hue: `var(--cs-series-${at + 1})` }));
}
