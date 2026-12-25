import type { CurveDoc, CurveVertex } from './types.js';

/**
 * A float curve fitted on this machine from the listings CSFloat shows the person's own key.
 *
 * Nothing is published for it to download, so it is worked out from what is for sale now: the
 * cheapest listing at or below each float, which only ever falls as the float rises (nobody pays more
 * for a worse copy), and a fair line that smooths the asks near the bottom of the book. It is an
 * estimate from a few dozen asks, it says how many, and with fewer than `MIN_LISTINGS` it is not made.
 */
export const MIN_LISTINGS = 6;

export type FitListing = { id: string; float: number | null; priceCents: number; auction?: boolean };

export function fitCurve(marketHashName: string, listings: readonly FitListing[], observedAt: string): CurveDoc | null {
  const points = listings
    .filter((row): row is FitListing & { float: number } => row.float !== null && row.priceCents > 0 && row.auction !== true)
    .map((row) => ({ id: row.id, float: row.float, price: row.priceCents / 100 }))
    .sort((left, right) => left.float - right.float || left.price - right.price);
  if (points.length < MIN_LISTINGS) return null;
  const min = points[0]!.float;
  const max = points[points.length - 1]!.float;
  if (!(max > min)) return null;

  // The ask line: walking up the floats, the cheapest price seen so far.
  const ask: CurveVertex[] = [];
  let lowest = Infinity;
  for (const point of points) {
    if (point.price >= lowest) continue;
    if (Number.isFinite(lowest)) ask.push([point.float, lowest]);
    lowest = point.price;
    ask.push([point.float, lowest]);
  }
  if (ask[ask.length - 1]![0] < max) ask.push([max, lowest]);

  return {
    venue: 'csfloat', marketHashName, currency: 'USD', floatRange: { min, max }, computedAt: observedAt,
    fairPrice: { vertices: fairLine(points), asOf: observedAt },
    lowestAsk: { vertices: ask, asOf: observedAt }, highestBid: null,
    listings: points.map((point) => ({ id: point.id, float: point.float, price: point.price })), listingsAsOf: observedAt
  };
}

/**
 * Non-increasing least squares over the asks (pool adjacent violators), after leaving out asks far
 * above the line of the cheapest: a copy listed at four times the others says what its owner hopes.
 */
function fairLine(points: ReadonlyArray<{ float: number; price: number }>): CurveVertex[] {
  const sorted = points.map((point) => point.price).sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)]!;
  let best = Infinity;
  const kept = points.filter((point) => {
    best = Math.min(best, point.price);
    return point.price <= Math.max(best * 1.6, median * 0.9);
  });
  const blocks: Array<{ sum: number; count: number; from: number; to: number }> = [];
  for (const point of kept) {
    blocks.push({ sum: point.price, count: 1, from: point.float, to: point.float });
    while (blocks.length > 1) {
      const last = blocks[blocks.length - 1]!;
      const before = blocks[blocks.length - 2]!;
      if (before.sum / before.count >= last.sum / last.count) break;
      blocks.splice(-2, 2, { sum: before.sum + last.sum, count: before.count + last.count, from: before.from, to: last.to });
    }
  }
  const line: CurveVertex[] = [];
  for (const block of blocks) {
    const price = Math.round((block.sum / block.count) * 100) / 100;
    const middle = (block.from + block.to) / 2;
    if (line.length === 0 && block.from < middle) line.push([block.from, price]);
    if (line.length === 0 || line[line.length - 1]![0] < middle) line.push([middle, price]);
  }
  const last = kept[kept.length - 1]!;
  const end = line[line.length - 1]!;
  if (end[0] < last.float) line.push([last.float, end[1]]);
  return line;
}
