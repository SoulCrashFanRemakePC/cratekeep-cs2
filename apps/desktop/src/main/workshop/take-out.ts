import { randomUUID } from 'node:crypto';
import type { CrateItem, CratePick } from '../../shared/workshop.js';
import type { NamedHolding } from './inventory.js';

/**
 * What is inside one storage unit, and what taking some of it out would send.
 *
 * Things that are all alike are one row with a count; a skin has a float of its own and is a row by
 * itself, because which of ten it is matters. Nothing here is sent: the plan is an ordinary `RETRIEVE`.
 */

/** What the game lets an inventory hold, storage units themselves included. */
export const INVENTORY_CAPACITY = 1_000;
/** The most one command carries. */
const BATCH = 1_000;

const keyOf = (row: Pick<NamedHolding, 'paintWear' | 'localId' | 'matchKey' | 'name'>): string => (row.paintWear === null ? `kind:${row.matchKey || row.name}` : `one:${row.localId}`);

export function crateItems(rows: readonly NamedHolding[], unitCents: (marketHashName: string) => number | null, moving: ReadonlySet<string>): CrateItem[] {
  const items = new Map<string, CrateItem>();
  for (const row of rows) {
    const key = keyOf(row);
    const item = items.get(key) ?? {
      key, name: row.name, imageUrl: row.imageUrl, rarity: row.rarity ? { name: row.rarity.name, colour: row.rarity.colour } : null, category: row.category,
      marketHashName: row.marketHashName, float: row.paintWear, quantity: 0, moving: 0, unitCents: row.marketHashName === null ? null : unitCents(row.marketHashName)
    };
    if (moving.has(row.localId)) item.moving += row.quantity; else item.quantity += row.quantity;
    items.set(key, item);
  }
  return [...items.values()];
}

export type TakeOutMember = { accountId: string; localId: string; quantity: number; sourceCasketId: string };

/** The holdings a set of picks names. Refuses, in words, what cannot be done as asked rather than doing part of it. */
export function planTakeOut(rows: readonly NamedHolding[], picks: readonly CratePick[], room: number, moving: ReadonlySet<string>): TakeOutMember[] {
  const free = new Map<string, NamedHolding[]>();
  for (const row of rows) {
    if (row.casketId === null || moving.has(row.localId)) continue;
    const key = keyOf(row);
    const list = free.get(key);
    if (list) list.push(row); else free.set(key, [row]);
  }
  const members: TakeOutMember[] = [];
  for (const [key, wanted] of merged(picks)) {
    let left = wanted;
    for (const row of free.get(key) ?? []) {
      if (left === 0) break;
      const taken = Math.min(left, row.quantity);
      members.push({ accountId: row.accountId, localId: row.localId, quantity: taken, sourceCasketId: row.casketId! });
      left -= taken;
    }
    if (left > 0) throw new Error('Some of these have left the crate since you picked them. Check your picks and try again.');
  }
  const quantity = members.reduce((sum, member) => sum + member.quantity, 0);
  if (quantity === 0) throw new Error('Pick something to take out.');
  if (quantity > room) {
    throw new Error(room <= 0 ? 'The inventory is full. Put something away or sell something first.'
      : `The inventory has room for ${room.toLocaleString('en')} more, and you picked ${quantity.toLocaleString('en')}.`);
  }
  return members;
}

function merged(picks: readonly CratePick[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const { key, quantity } of picks) out.set(key, (out.get(key) ?? 0) + quantity);
  return out;
}

export function takeOutCommands(members: readonly TakeOutMember[]): Array<{ type: 'command.submit'; commandId: string; kind: 'RETRIEVE'; members: TakeOutMember[] }> {
  const out: ReturnType<typeof takeOutCommands> = [];
  for (let start = 0; start < members.length; start += BATCH) out.push({ type: 'command.submit', commandId: randomUUID(), kind: 'RETRIEVE', members: members.slice(start, start + BATCH) });
  return out;
}
