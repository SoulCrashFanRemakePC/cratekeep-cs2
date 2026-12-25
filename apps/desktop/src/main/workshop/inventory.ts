import type { InventoryPageRow, PageEnvelope, StoragePageRow } from '@cratekeep/engine';
import type { EngineCommand } from '../../shared/api.js';
import type { CatalogueMediator, EnrichedRow } from '../catalogue/mediator.js';

/** A holding with its name attached: one row of the inventory, as the rules, the crates and the contracts read it. */
export type NamedHolding = InventoryPageRow & EnrichedRow;
export type Invoke = (command: EngineCommand) => Promise<unknown>;

/** The storage unit itself, which is an item too and goes in no storage unit. */
export const STORAGE_UNIT = 1201;
/** What Steam lets one unit hold. */
export const UNIT_CAPACITY = 1_000;

/**
 * Every holding of a scope, named. The engine pages 250 at a time and refuses a cursor when the
 * inventory moved under it; a walk that is refused starts again, and gives up after three tries rather
 * than chase an inventory that will not hold still.
 */
export async function allHoldings(invoke: Invoke, catalogue: CatalogueMediator, accountIds: readonly string[], filter?: Record<string, unknown>): Promise<NamedHolding[]> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const rows: InventoryPageRow[] = [];
    let cursor: string | null = null;
    let whole = true;
    do {
      const page = await invoke({
        type: 'inventory.page', accountIds: [...accountIds], pageSize: 250, ...(filter ? { filter } : {}), ...(cursor === null ? {} : { cursor })
      } as EngineCommand) as PageEnvelope<InventoryPageRow>;
      if (page.kind !== 'page') { whole = false; break; }
      rows.push(...page.rows);
      cursor = page.nextCursor;
    } while (cursor !== null);
    if (whole) return catalogue.enrich(rows as unknown as Array<Record<string, unknown>>) as unknown as NamedHolding[];
  }
  throw new Error('The inventory kept changing while it was being read. Try again in a moment.');
}

export async function allUnits(invoke: Invoke, accountIds: readonly string[]): Promise<StoragePageRow[]> {
  const rows: StoragePageRow[] = [];
  let cursor: string | null = null;
  do {
    const page = await invoke({ type: 'storage.page', accountIds: [...accountIds], pageSize: 250, ...(cursor === null ? {} : { cursor }) }) as PageEnvelope<StoragePageRow>;
    if (page.kind !== 'page') return allUnits(invoke, accountIds);
    rows.push(...page.rows);
    cursor = page.nextCursor;
  } while (cursor !== null);
  return rows;
}

/** Why a holding cannot be moved or used now, in words, or null when it can. */
export function heldBack(row: NamedHolding, now: Date): string | null {
  if (row.steamListed === 1) return 'listed on Steam';
  if (row.csfloatListed === 1) return 'listed on CSFloat';
  if (row.tradeProtectedUntil !== null && Date.parse(row.tradeProtectedUntil) > now.getTime()) return 'trade-protected';
  return null;
}
