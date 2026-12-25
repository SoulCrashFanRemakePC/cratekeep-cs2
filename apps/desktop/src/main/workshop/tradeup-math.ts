import type { ContractOutcome, ContractResult, ContractSkin } from '../../shared/workshop.js';

/**
 * The Trade Up Contract as the game works it since October 2025, and nothing about where a skin or a
 * price comes from.
 *
 *  - Ten skins of one grade give one of the next grade up; five Coverts give a knife or gloves from a
 *    case one of them came from. StatTrak™ is all or none. A souvenir counts as the plain skin it is
 *    stripped to (May 2026).
 *  - Each input is one ticket: the game picks an input, then one of the next grade in that input's
 *    collection, evenly. Before October 2025 larger collections weighed more; that is not modelled.
 *  - Each input's float is measured within its own skin's range, those are averaged, and the average is
 *    laid over the range of what comes out.
 *
 * The odds among one case's knives and gloves are not published. An even roll is assumed, and
 * `estimated` says so.
 */

/** Grades that trade up, by their place: Consumer 0 to Covert 5. */
export const TIERS = ['common', 'uncommon', 'rare', 'mythical', 'legendary', 'ancient'] as const;
export const TIER_NAMES = ['Consumer', 'Industrial', 'Mil-Spec', 'Restricted', 'Classified', 'Covert'] as const;
export const COVERT_TIER = 5;

/** Where a weapon's grade sits, or null for one that trades up from nothing: a knife, gloves, contraband. */
export function tierOf(rarityId: string | null | undefined): number | null {
  const word = /^rarity_([a-z]+)_weapon$/.exec(rarityId ?? '')?.[1];
  const tier = TIERS.indexOf(word as (typeof TIERS)[number]);
  return tier === -1 ? null : tier;
}

/** A float within its skin's own range: 0 the best that skin can be, 1 the worst. */
export function wearWithin(float: number, min: number, max: number): number {
  if (!(max > min)) return 0;
  return Math.min(1, Math.max(0, (float - min) / (max - min)));
}

export function outputFloat(average: number, min: number, max: number): number {
  return min + average * (max - min);
}

export type MathInput = ContractSkin & { tier: number | null; costCents: number | null };
/** A skin that can come out, before its float and price are known. */
export type OutcomeSkin = Omit<ContractSkin, 'float' | 'priceCents' | 'marketHashName'>;

export type ContractRules = {
  /** The next grade up in a collection; the gold pool of its case for a Covert. Empty when it trades up to nothing. */
  outcomesOf: (collectionId: string, tier: number, stattrak: boolean) => readonly OutcomeSkin[];
  /** What an outcome sells for at a float, with the market name it sells under. */
  priceAt: (skin: OutcomeSkin, float: number) => { marketHashName: string; priceCents: number | null };
};

const EMPTY = {
  outcomes: [], averageWear: null, expectedCents: null, profitCents: null, winChance: null, best: null, worst: null, estimated: false
} as const;

export function evaluateContract(inputs: readonly MathInput[], rules: ContractRules, feePercent: number): ContractResult {
  const tier = inputs[0]?.tier ?? null;
  const size: 5 | 10 = tier === COVERT_TIER ? 5 : 10;
  const stattrak = inputs[0]?.stattrak ?? false;
  const costs = inputs.map((input) => input.costCents ?? input.priceCents);
  const costCents = costs.reduce<number>((sum, cost) => sum + (cost ?? 0), 0);
  const unpricedInputs = costs.filter((cost) => cost === null).length;
  const shell = { size, tier, stattrak, inputs: inputs.map(({ tier: _tier, costCents: _cost, ...skin }) => skin), costCents, unpricedInputs };
  const refuse = (problem: string): ContractResult => ({ ...shell, ...EMPTY, outcomes: [], problem });

  if (inputs.length === 0) return refuse('Add skins to see what they could become.');
  if (inputs.some((input) => input.tier === null)) return refuse('Knives, gloves and contraband skins cannot be traded up.');
  if (inputs.some((input) => input.tier !== tier)) return refuse('Every skin in a contract has to be the same grade.');
  if (inputs.some((input) => input.stattrak !== stattrak)) return refuse('StatTrak™ skins cannot be mixed with others.');
  if (inputs.length > size) return refuse(`This contract takes ${size} skins.`);

  // One ticket each, worked out for however many are in so far: a part-filled contract shows where it is heading.
  const chances = new Map<string, { skin: OutcomeSkin; chance: number }>();
  for (const input of inputs) {
    const outcomes = input.collection === null ? [] : rules.outcomesOf(input.collection.id, tier!, stattrak);
    if (outcomes.length === 0) {
      return refuse(tier === COVERT_TIER
        ? `${input.name} is not from a case with ${stattrak ? 'a StatTrak™ knife' : 'knives or gloves'}, so it cannot be traded up.`
        : `${input.name} is already the highest grade of its collection.`);
    }
    for (const skin of outcomes) {
      const held = chances.get(skin.key);
      const share = 1 / inputs.length / outcomes.length;
      if (held) held.chance += share;
      else chances.set(skin.key, { skin, chance: share });
    }
  }

  const averageWear = inputs.reduce((sum, input) => sum + wearWithin(input.float, input.minFloat, input.maxFloat), 0) / inputs.length;
  const kept = 1 - feePercent / 100;
  // What it gains is only a figure once everything that goes in has been paid for: three skins of ten cost
  // little beside what ten would return.
  const whole = inputs.length === size;
  const outcomes: ContractOutcome[] = [...chances.values()].map(({ skin, chance }) => {
    const float = outputFloat(averageWear, skin.minFloat, skin.maxFloat);
    const { marketHashName, priceCents } = rules.priceAt(skin, float);
    return { ...skin, float, marketHashName, priceCents, chance, profitCents: priceCents === null || !whole ? null : Math.round(priceCents * kept) - costCents };
  }).sort((left, right) => right.chance - left.chance || (right.priceCents ?? 0) - (left.priceCents ?? 0) || left.name.localeCompare(right.name));

  const problem = inputs.length < size ? `Add ${size - inputs.length} more ${size - inputs.length === 1 ? 'skin' : 'skins'} to finish this contract.` : null;
  const priced = outcomes.filter((outcome): outcome is ContractOutcome & { priceCents: number } => outcome.priceCents !== null);
  const pricedChance = priced.reduce((sum, outcome) => sum + outcome.chance, 0);
  // Under nine tenths priced, an average is of the outcomes somebody happens to be selling and not of the contract.
  if (priced.length === 0 || pricedChance < 0.9) {
    return { ...shell, problem, outcomes, averageWear, expectedCents: null, profitCents: null, winChance: null, best: null, worst: null, estimated: tier === COVERT_TIER };
  }
  const expectedCents = Math.round(priced.reduce((sum, outcome) => sum + outcome.chance * outcome.priceCents * kept, 0) / pricedChance);
  if (!whole) return { ...shell, problem, outcomes, averageWear, expectedCents, profitCents: null, winChance: null, best: null, worst: null, estimated: tier === COVERT_TIER };
  const byProfit = [...priced].sort((left, right) => right.priceCents - left.priceCents);
  return {
    ...shell, problem, outcomes, averageWear, expectedCents, profitCents: expectedCents - costCents,
    winChance: priced.reduce((sum, outcome) => sum + ((outcome.profitCents ?? 0) > 0 ? outcome.chance : 0), 0) / pricedChance,
    best: byProfit[0]!, worst: byProfit[byProfit.length - 1]!, estimated: tier === COVERT_TIER
  };
}

export type Candidate = MathInput & { id: string };
export type Found = { ids: string[]; result: ContractResult; collections: string[] };

/**
 * The contracts worth making from what is held.
 *
 * For each grade, and for StatTrak™ apart: every collection as the one hoped for with a second as the
 * filler, at each split, choosing the least worn copies or the cheapest ones. That is every shape a
 * person builds by hand, each skin used once in a contract, and it is thousands of sums rather than
 * the astronomical number of ways to pick ten from a few hundred.
 */
export function findContracts(held: readonly Candidate[], rules: ContractRules, feePercent: number, limit = 12): Found[] {
  const groups = new Map<string, Map<string, Candidate[]>>();
  for (const skin of held) {
    if (skin.tier === null || skin.collection === null) continue;
    if ((skin.costCents ?? skin.priceCents) === null) continue;
    if (rules.outcomesOf(skin.collection.id, skin.tier, skin.stattrak).length === 0) continue;
    const key = `${skin.tier}:${skin.stattrak}`;
    const group = groups.get(key) ?? new Map<string, Candidate[]>();
    group.set(skin.collection.id, [...(group.get(skin.collection.id) ?? []), skin]);
    groups.set(key, group);
  }
  const best = new Map<string, Found>();
  for (const [key, group] of groups) {
    const size = key.startsWith(`${COVERT_TIER}:`) ? 5 : 10;
    const orders = [
      (left: Candidate, right: Candidate) => wearWithin(left.float, left.minFloat, left.maxFloat) - wearWithin(right.float, right.minFloat, right.maxFloat),
      (left: Candidate, right: Candidate) => (left.costCents ?? left.priceCents ?? 0) - (right.costCents ?? right.priceCents ?? 0)
    ];
    for (const order of orders) {
      const sorted = new Map([...group].map(([collection, skins]) => [collection, [...skins].sort(order)]));
      for (const [main, mains] of sorted) {
        for (const [filler, fillers] of sorted) {
          for (let count = Math.min(size, mains.length); count >= 1; count -= 1) {
            const rest = size - count;
            if (main === filler ? rest !== 0 : rest === 0 || fillers.length < rest) continue;
            const picked = main === filler ? mains.slice(0, size) : [...mains.slice(0, count), ...fillers.slice(0, rest)];
            if (picked.length < size) continue;
            const result = evaluateContract(picked, rules, feePercent);
            if (result.problem !== null || result.profitCents === null || result.profitCents <= 0) continue;
            const shape = `${key}:${[main, filler].sort().join('+')}:${main === filler ? size : count}`;
            const known = best.get(shape);
            if (known === undefined || known.result.profitCents! < result.profitCents) {
              best.set(shape, { ids: picked.map((skin) => skin.id), result, collections: [...new Set(picked.map((skin) => skin.collection!.name))] });
            }
          }
        }
      }
    }
  }
  return [...best.values()].sort((left, right) => right.result.profitCents! - left.result.profitCents!).slice(0, limit);
}
