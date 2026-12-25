import assert from 'node:assert/strict';
import { test } from 'node:test';
import { matchProfit, type TradeEvent } from '../apps/desktop/src/main/workshop/profit.js';
import { toCsv } from '../apps/desktop/src/main/workshop/csv.js';

const at = (day: string): string => `${day}T12:00:00.000Z`;
const event = (side: 'buy' | 'sell', day: string, cents: number, quantity = 1, name = 'Case'): TradeEvent => ({ name, side, at: at(day), quantity, cents });

test('the first bought is the first sold', () => {
  const { totals, items } = matchProfit([event('buy', '2026-01-01', 100), event('buy', '2026-02-01', 300), event('sell', '2026-03-01', 250)], new Map([['Case', { quantity: 1, unitCents: 400 }]]));
  assert.equal(totals.realisedCents, 150);
  assert.equal(items[0]!.costBasisCents, 300);
  assert.equal(items[0]!.unrealisedCents, 100);
});

test('a sale with no purchase is money received and never profit', () => {
  const { totals, items } = matchProfit([event('sell', '2026-03-01', 5_000)], new Map());
  assert.equal(totals.receivedCents, 5_000);
  assert.equal(totals.realisedCents, 0);
  assert.equal(totals.unmatchedSold, 1);
  assert.equal(items[0]!.realisedCents, null);
});

test('a purchase of several is spread over the sales it covers', () => {
  const { totals } = matchProfit([event('buy', '2026-01-01', 1_000, 10), event('sell', '2026-01-05', 450, 3), event('sell', '2026-02-05', 50)], new Map());
  assert.equal(totals.realisedCents, 150 - 50);
});

test('months with nothing in them are there, at nothing', () => {
  const { months } = matchProfit([event('buy', '2025-11-02', 100), event('sell', '2026-02-02', 150)], new Map());
  assert.deepEqual(months.map((month) => [month.month, month.realisedCents]), [['2025-11', 0], ['2025-12', 0], ['2026-01', 0], ['2026-02', 50]]);
});

test('only as many as are held have a cost: the rest left some other way', () => {
  const { items } = matchProfit([event('buy', '2026-01-01', 500, 5)], new Map([['Case', { quantity: 2, unitCents: 150 }]]));
  assert.equal(items[0]!.costedHeld, 2);
  assert.equal(items[0]!.unrealisedCents, 100);
});

test('a CSV cell cannot break its row, and a name cannot start a formula', () => {
  const text = toCsv(['name', 'cents'], [['AK "Quoted", thing', 5], ['=HYPERLINK("x")', null]]);
  assert.match(text, /"AK ""Quoted"", thing",5/);
  assert.ok(!/(^|\n)"?=/.test(text));
});
