import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fitCurve, momentumPercent, parseCsfloatList, parseLisSkins, parseMarketCsgo, parseSkinport, parseTrends, parseWaxpeer } from '@cratekeep/market-data';

const value = <T>(parsed: { kind: string; value?: T }): T => { assert.equal(parsed.kind, 'ok'); return parsed.value!; };

test('each marketplace\'s own unit becomes cents', () => {
  assert.equal(value(parseSkinport([{ market_hash_name: 'A', currency: 'USD', min_price: 12.5, quantity: 3 }]))[0]!.askCents, 1_250);
  assert.equal(value(parseCsfloatList([{ market_hash_name: 'A', min_price: 1_250, quantity: 3 }]))[0]!.askCents, 1_250);
  assert.equal(value(parseLisSkins([{ name: 'A', price: 12.5, count: 3 }]))[0]!.askCents, 1_250);
  const waxpeer = value(parseWaxpeer({ success: true, items: [{ name: 'A', min: 12_500, steam_price: 15_000, count: 3 }] }));
  assert.equal(waxpeer.waxpeer[0]!.askCents, 1_250);
  assert.equal(waxpeer.steam[0]!.askCents, 1_500);
});

test('Market.CSGO bids join their asks, and losing the bids costs only the bids', () => {
  const prices = { success: true, currency: 'USD', items: [{ market_hash_name: 'A', price: '1.00', volume: '4' }] };
  const both = value(parseMarketCsgo(prices, { currency: 'USD', items: [{ market_hash_name: 'A', price: '0.80', volume: '9' }] }))[0]!;
  assert.deepEqual([both.askCents, both.bidCents, both.bidUnits], [100, 80, 9]);
  assert.equal(value(parseMarketCsgo(prices, null))[0]!.bidCents, null);
});

test('one name listed twice keeps the cheaper price and both stocks', () => {
  const row = value(parseSkinport([{ market_hash_name: 'D', currency: 'USD', min_price: 500, quantity: 1 }, { market_hash_name: 'D', currency: 'USD', min_price: 420, quantity: 2 }]))[0]!;
  assert.deepEqual([row.askCents, row.askUnits], [42_000, 3]);
});

test('an answer that is not a price list is not read as an empty market', () => {
  for (const parsed of [parseSkinport({ error: 'slow down' }), parseSkinport([]), parseCsfloatList(null), parseLisSkins('<html>'), parseWaxpeer({ success: false, items: [] }),
    parseMarketCsgo({ currency: 'RUB', items: [{ market_hash_name: 'A', price: '1', volume: '1' }] }, null)]) assert.equal(parsed.kind, 'unknown');
});

test('prices that make no sense are left out', () => {
  assert.equal(parseSkinport([{ market_hash_name: 'A', currency: 'USD', min_price: -4, quantity: 1 }, { market_hash_name: 'B', currency: 'EUR', min_price: 4, quantity: 1 }]).kind, 'unknown');
});

test('a trend needs more than a handful of sales', () => {
  const trend = value(parseTrends([{ market_hash_name: 'A', last_7_days: { avg: 1.1, volume: 40 }, last_30_days: { avg: 1, volume: 90 } }]))[0]!;
  assert.equal(momentumPercent(trend), 10);
  assert.equal(momentumPercent({ ...trend, volume7d: 2 }), null);
});

test('a float curve falls with wear and is not drawn from a few listings', () => {
  const listings = Array.from({ length: 24 }, (_, i) => ({ id: String(i), float: 0.15 + i * 0.009, priceCents: 2_000 - i * 25 }));
  const curve = fitCurve('AK-47 | Redline (Field-Tested)', listings, '2026-12-25T00:00:00Z');
  assert.ok(curve?.fairPrice);
  const vertices = curve.fairPrice.vertices as ReadonlyArray<readonly [number, number]>;
  assert.ok(vertices.every((vertex, index) => index === 0 || Number(Object.values(vertex)[1]) <= Number(Object.values(vertices[index - 1]!)[1]) + 1e-9));
  assert.equal(fitCurve('X', listings.slice(0, 3), '2026-12-25T00:00:00Z'), null);
});
