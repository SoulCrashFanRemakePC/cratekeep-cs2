import { randomUUID } from 'node:crypto';
import type { StoragePageRow } from '@cratekeep/engine';
import type { PlannedItem, PlannedMove, RuleMatch, RulePlan, StorageRule } from '../../shared/workshop.js';
import { STORAGE_UNIT, UNIT_CAPACITY, heldBack, type NamedHolding } from './inventory.js';

/**
 * What the storage rules would do, worked out from what is held and sent to nobody.
 *
 * Rules are read top to bottom and an item belongs to the first that wants it, so a narrow rule above a
 * broad one is how an exception is made. A rule fills its units in order and leaves behind as many of
 * each name as it was told to keep. Nothing listed, protected or already in a unit is touched.
 */

function fold(text: string): string {
  return text.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

export function qualityOf(name: string): 'normal' | 'stattrak' | 'souvenir' {
  if (/^(★ )?StatTrak™ /.test(name)) return 'stattrak';
  return /^(★ )?Souvenir /.test(name) && !/Package$/.test(name) ? 'souvenir' : 'normal';
}

export function matches(match: RuleMatch, row: Pick<NamedHolding, 'name' | 'category' | 'rarity' | 'collection' | 'paintWear'>, unitCents: number | null): boolean {
  if (match.categories.length > 0 && (row.category === null || !match.categories.includes(row.category))) return false;
  if (match.rarities.length > 0 && (row.rarity === null || !match.rarities.includes(row.rarity.name))) return false;
  if (match.collections.length > 0 && (row.collection === null || !match.collections.includes(row.collection.id))) return false;
  if (match.quality !== 'any' && qualityOf(row.name) !== match.quality) return false;
  if (match.minFloat !== null && (row.paintWear === null || row.paintWear < match.minFloat)) return false;
  if (match.maxFloat !== null && (row.paintWear === null || row.paintWear > match.maxFloat)) return false;
  // An item with no price is neither cheap nor dear: a rule about prices leaves it alone.
  if (match.minCents !== null && (unitCents === null || unitCents < match.minCents)) return false;
  if (match.maxCents !== null && (unitCents === null || unitCents > match.maxCents)) return false;
  if (match.words.length > 0) {
    const name = fold(row.name);
    if (!match.words.some((word) => fold(word).split(/\s+/).every((part) => name.includes(part)))) return false;
  }
  return true;
}

/** A rule that asks nothing would sweep up everything the account owns, which is never what an empty form meant. */
export function asksNothing(match: RuleMatch): boolean {
  return match.words.length === 0 && match.categories.length === 0 && match.rarities.length === 0 && match.collections.length === 0
    && match.quality === 'any' && match.minFloat === null && match.maxFloat === null && match.minCents === null && match.maxCents === null;
}

/** One holding going into one unit, as the engine is told of it. */
export type MoveMember = { accountId: string; localId: string; quantity: number; destinationCasketId: string };
export type FullPlan = RulePlan & { members: Map<string, MoveMember[]> };

export function planRules(input: {
  rules: readonly StorageRule[];
  holdings: readonly NamedHolding[];
  units: readonly StoragePageRow[];
  priceOf: (marketHashName: string) => number | null;
  now: Date;
}): FullPlan {
  const { now, priceOf } = input;
  const unitsById = new Map(input.units.map((unit) => [`${unit.accountId}\u0000${unit.casketId}`, unit]));
  const room = new Map([...unitsById].map(([key, unit]) => [key, Math.max(0, UNIT_CAPACITY - unit.reportedCount)]));
  const problems: RulePlan['problems'] = [];
  const usable = input.rules.filter((rule) => {
    const problem = asksNothing(rule.match) ? 'It does not say which items to take.'
      : rule.casketIds.every((id) => !unitsById.has(`${rule.accountId}\u0000${id}`)) ? 'Its storage unit is no longer in the inventory.' : null;
    if (problem !== null) problems.push({ ruleId: rule.id, ruleName: rule.name, reason: problem });
    return problem === null;
  });

  // Which rule wants each loose holding, in rule order.
  const wanted = new Map<string, NamedHolding[]>();
  let held = 0;
  for (const row of input.holdings) {
    if (row.location !== 'MAIN' || row.defIndex === STORAGE_UNIT || row.catalogueMarketable === false && row.category === 'Collectible') continue;
    const cents = row.marketHashName === null ? null : priceOf(row.marketHashName);
    const rule = usable.find((candidate) => candidate.accountId === row.accountId && matches(candidate.match, row, cents));
    if (rule === undefined) continue;
    if (heldBack(row, now) !== null) { held += row.quantity; continue; }
    wanted.set(rule.id, [...(wanted.get(rule.id) ?? []), row]);
  }

  const moves: PlannedMove[] = [];
  const members = new Map<string, MoveMember[]>();
  let overflow = 0;
  for (const rule of usable) {
    const keep = new Map<string, number>();
    const buckets = new Map<string, { move: PlannedMove; items: Map<string, PlannedItem> }>();
    for (const row of wanted.get(rule.id) ?? []) {
      let left = row.quantity;
      if (rule.keep > 0) {
        const staying = Math.min(left, rule.keep - (keep.get(row.name) ?? 0));
        if (staying > 0) { keep.set(row.name, (keep.get(row.name) ?? 0) + staying); left -= staying; }
      }
      for (const casketId of rule.casketIds) {
        if (left === 0) break;
        const key = `${rule.accountId}\u0000${casketId}`;
        const free = room.get(key) ?? 0;
        const taken = Math.min(left, free);
        if (taken === 0) continue;
        room.set(key, free - taken);
        left -= taken;
        const bucket = buckets.get(casketId) ?? {
          move: { ruleId: rule.id, ruleName: rule.name, accountId: rule.accountId, casketId, label: unitsById.get(key)?.label ?? 'Storage unit', quantity: 0, items: [] },
          items: new Map<string, PlannedItem>()
        };
        bucket.move.quantity += taken;
        const item = bucket.items.get(row.name) ?? {
          name: row.name, imageUrl: row.imageUrl, rarity: row.rarity ? { name: row.rarity.name, colour: row.rarity.colour } : null, quantity: 0,
          unitCents: row.marketHashName === null ? null : priceOf(row.marketHashName)
        };
        item.quantity += taken;
        bucket.items.set(row.name, item);
        buckets.set(casketId, bucket);
        members.set(rule.accountId, [...(members.get(rule.accountId) ?? []), { accountId: rule.accountId, localId: row.localId, quantity: taken, destinationCasketId: casketId }]);
      }
      overflow += left;
    }
    for (const { move, items } of buckets.values()) moves.push({ ...move, items: [...items.values()].sort((left, right) => right.quantity - left.quantity || left.name.localeCompare(right.name)) });
  }
  return { moves, quantity: moves.reduce((sum, move) => sum + move.quantity, 0), overflow, held, problems, members };
}

/** The most one command carries. */
const BATCH = 1_000;

/** The plan as storage commands: the same `STORE` a person's own press sends, so it is paced, shown and stoppable like one. */
export function commandsFor(plan: Pick<FullPlan, 'members'>): Array<{ accountId: string; command: { type: 'command.submit'; commandId: string; kind: 'STORE'; members: MoveMember[] } }> {
  const out: ReturnType<typeof commandsFor> = [];
  for (const [accountId, members] of plan.members) {
    for (let start = 0; start < members.length; start += BATCH) {
      out.push({ accountId, command: { type: 'command.submit', commandId: randomUUID(), kind: 'STORE', members: members.slice(start, start + BATCH) } });
    }
  }
  return out;
}
