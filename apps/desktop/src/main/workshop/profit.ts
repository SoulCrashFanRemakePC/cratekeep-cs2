import type { Lot, ProfitItem, ProfitMonth } from '../../shared/workshop.js';

/**
 * What was made and lost, from what is on record.
 *
 * Purchases and sales are matched by market name, first bought first sold, across the accounts in
 * view: a trader who buys on one account and sells on another has made one profit. A sale with no
 * purchase behind it (a drop, a trade, a purchase from before the record starts) is counted as money
 * received and never as profit, because its cost is unknown and unknown is not zero.
 *
 * Every amount arrives here already in one currency, each converted at its own day's rate.
 */
export type TradeEvent = { name: string; side: 'buy' | 'sell'; at: string; quantity: number; cents: number };
export type HeldPosition = { quantity: number; unitCents: number | null };

export type ProfitSummary = {
  items: Array<Omit<ProfitItem, 'imageUrl' | 'rarity'>>;
  months: ProfitMonth[];
  totals: { spentCents: number; receivedCents: number; realisedCents: number; unrealisedCents: number; costBasisCents: number; costedUnits: number; unmatchedSold: number };
};

export function matchProfit(events: readonly TradeEvent[], holdings: ReadonlyMap<string, HeldPosition>): ProfitSummary {
  const byName = new Map<string, TradeEvent[]>();
  for (const event of events) byName.set(event.name, [...(byName.get(event.name) ?? []), event]);
  const months = new Map<string, ProfitMonth>();
  const month = (at: string): ProfitMonth => {
    const key = at.slice(0, 7);
    const held = months.get(key) ?? { month: key, spentCents: 0, receivedCents: 0, realisedCents: 0 };
    months.set(key, held);
    return held;
  };
  const items: ProfitSummary['items'] = [];
  for (const [name, own] of byName) {
    // Bought before sold on the same instant: a lot dated only by its day must not follow that day's sale.
    const ordered = [...own].sort((left, right) => (left.at < right.at ? -1 : left.at > right.at ? 1 : left.side === right.side ? 0 : left.side === 'buy' ? -1 : 1));
    const open: Array<{ quantity: number; unit: number }> = [];
    let bought = 0; let sold = 0; let spent = 0; let received = 0; let unmatched = 0; let realised = 0; let matched = 0;
    for (const event of ordered) {
      const unit = event.cents / event.quantity;
      if (event.side === 'buy') {
        bought += event.quantity; spent += event.cents;
        month(event.at).spentCents += event.cents;
        open.push({ quantity: event.quantity, unit });
        continue;
      }
      sold += event.quantity; received += event.cents;
      month(event.at).receivedCents += event.cents;
      let left = event.quantity;
      while (left > 0 && open.length > 0) {
        const lot = open[0]!;
        const taken = Math.min(left, lot.quantity);
        const gain = Math.round(taken * (unit - lot.unit));
        realised += gain; matched += taken; left -= taken; lot.quantity -= taken;
        month(event.at).realisedCents += gain;
        if (lot.quantity === 0) open.shift();
      }
      unmatched += left;
    }
    const held = holdings.get(name);
    // What is still held is the newest of what was bought: first in, first out leaves the last ones in.
    let costed = 0; let basis = 0;
    for (const lot of [...open].reverse()) {
      const taken = Math.min(lot.quantity, (held?.quantity ?? 0) - costed);
      if (taken <= 0) break;
      costed += taken; basis += Math.round(taken * lot.unit);
    }
    const value = held?.unitCents == null ? null : held.unitCents * held.quantity;
    items.push({
      name, bought, sold, held: held?.quantity ?? 0, spentCents: spent, receivedCents: received, realisedCents: matched > 0 ? realised : null, unmatchedSold: unmatched,
      costedHeld: costed, costBasisCents: basis, valueCents: value, unrealisedCents: costed === 0 || held?.unitCents == null ? null : held.unitCents * costed - basis
    });
  }
  const sum = (pick: (item: ProfitSummary['items'][number]) => number): number => items.reduce((total, item) => total + pick(item), 0);
  return {
    items: items.sort((left, right) => Math.abs((right.realisedCents ?? 0) + (right.unrealisedCents ?? 0)) - Math.abs((left.realisedCents ?? 0) + (left.unrealisedCents ?? 0))),
    months: filled([...months.values()].sort((left, right) => left.month.localeCompare(right.month))),
    totals: {
      spentCents: sum((item) => item.spentCents), receivedCents: sum((item) => item.receivedCents), realisedCents: sum((item) => item.realisedCents ?? 0),
      unrealisedCents: sum((item) => item.unrealisedCents ?? 0), costBasisCents: sum((item) => item.costBasisCents), costedUnits: sum((item) => item.costedHeld),
      unmatchedSold: sum((item) => item.unmatchedSold)
    }
  };
}

/** A month with no trades is a month at nothing, not a gap the chart closes up. */
function filled(months: ProfitMonth[]): ProfitMonth[] {
  if (months.length < 2) return months;
  const held = new Map(months.map((row) => [row.month, row]));
  const out: ProfitMonth[] = [];
  let [year, index] = months[0]!.month.split('-').map(Number) as [number, number];
  const last = months[months.length - 1]!.month;
  for (;;) {
    const key = `${year}-${String(index).padStart(2, '0')}`;
    out.push(held.get(key) ?? { month: key, spentCents: 0, receivedCents: 0, realisedCents: 0 });
    if (key >= last) return out;
    index += 1;
    if (index === 13) { index = 1; year += 1; }
  }
}

export function lotEvent(lot: Lot, cents: number): TradeEvent {
  return { name: lot.name, side: 'buy', at: `${lot.boughtAt}T00:00:00.000Z`, quantity: lot.quantity, cents };
}
