import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluateContract, findContracts, outputFloat, tierOf, wearWithin, type Candidate, type ContractRules, type MathInput, type OutcomeSkin } from '../apps/desktop/src/main/workshop/tradeup-math.js';

const skin = (key: string, collection: string, minFloat = 0, maxFloat = 1): OutcomeSkin => ({
  key, name: key, imageUrl: null, rarity: null, collection: { id: collection, name: collection }, minFloat, maxFloat, stattrak: false
}) as unknown as OutcomeSkin;
const input = (id: string, collection: string, float: number, priceCents: number | null, extra: Partial<MathInput> = {}): Candidate => ({
  ...skin(id, collection), id, float, priceCents, marketHashName: id, tier: 2, costCents: null, ...extra
}) as unknown as Candidate;

const rules: ContractRules = {
  outcomesOf: (collection) => (collection === 'a' ? [skin('A1', 'a', 0, 0.5)] : collection === 'b' ? [skin('B1', 'b'), skin('B2', 'b')] : []),
  priceAt: (out) => ({ marketHashName: out.key, priceCents: { A1: 1_000, B1: 100, B2: 300 }[out.key as 'A1'] ?? null })
};

test('each input is one ticket, shared evenly within its collection', () => {
  const inputs = [...Array.from({ length: 7 }, (_, i) => input(`a${i}`, 'a', 0.1, 10)), ...Array.from({ length: 3 }, (_, i) => input(`b${i}`, 'b', 0.1, 10))];
  const result = evaluateContract(inputs, rules, 0);
  const chance = Object.fromEntries(result.outcomes.map((outcome) => [outcome.key, Number(outcome.chance.toFixed(6))]));
  assert.deepEqual(chance, { A1: 0.7, B1: 0.15, B2: 0.15 });
  assert.equal(result.problem, null);
  assert.equal(result.costCents, 100);
  assert.equal(result.expectedCents, 760);
  assert.equal(result.profitCents, 660);
  assert.ok(Math.abs(result.outcomes.reduce((sum, outcome) => sum + outcome.chance, 0) - 1) < 1e-9);
});

test('floats are averaged within each skin\'s own range and laid over the outcome\'s', () => {
  assert.equal(wearWithin(0.3, 0.1, 0.5), 0.49999999999999994);
  const inputs = Array.from({ length: 10 }, (_, i) => input(`a${i}`, 'a', 0.3, 10, { minFloat: 0.1, maxFloat: 0.5 }));
  const result = evaluateContract(inputs, rules, 0);
  assert.ok(Math.abs(result.averageWear! - 0.5) < 1e-9);
  assert.ok(Math.abs(result.outcomes[0]!.float - outputFloat(0.5, 0, 0.5)) < 1e-9);
});

test('the selling fee comes off what comes out, not off what goes in', () => {
  const inputs = Array.from({ length: 10 }, (_, i) => input(`a${i}`, 'a', 0.1, 50));
  const result = evaluateContract(inputs, rules, 10);
  assert.equal(result.expectedCents, 900);
  assert.equal(result.profitCents, 400);
  assert.equal(result.winChance, 1);
});

test('five Coverts make a contract, and their odds are said to be an estimate', () => {
  const inputs = Array.from({ length: 5 }, (_, i) => input(`a${i}`, 'a', 0.1, 50, { tier: 5 }));
  const result = evaluateContract(inputs, rules, 0);
  assert.equal(result.size, 5);
  assert.equal(result.problem, null);
  assert.equal(result.estimated, true);
});

test('contracts the game would refuse are refused, with the reason', () => {
  const ten = Array.from({ length: 10 }, (_, i) => input(`a${i}`, 'a', 0.1, 50));
  assert.match(evaluateContract([...ten.slice(0, 9), input('x', 'a', 0.1, 50, { stattrak: true })], rules, 0).problem!, /StatTrak/);
  assert.match(evaluateContract([...ten.slice(0, 9), input('x', 'a', 0.1, 50, { tier: 3 })], rules, 0).problem!, /same grade/);
  assert.match(evaluateContract([...ten.slice(0, 9), input('x', 'top', 0.1, 50)], rules, 0).problem!, /highest grade/);
  assert.match(evaluateContract([...ten, input('x', 'a', 0.1, 50)], rules, 0).problem!, /takes 10/);
  assert.match(evaluateContract(ten.slice(0, 4), rules, 0).problem!, /Add 6 more/);
});

test('an average is not given when most outcomes have no price', () => {
  const blind: ContractRules = { ...rules, priceAt: (out) => ({ marketHashName: out.key, priceCents: out.key === 'B1' ? 100 : null }) };
  const result = evaluateContract(Array.from({ length: 10 }, (_, i) => input(`b${i}`, 'b', 0.1, 50)), blind, 0);
  assert.equal(result.expectedCents, null);
  assert.equal(result.profitCents, null);
});

test('the finder only returns contracts that gain, and uses each skin once', () => {
  const held = [...Array.from({ length: 6 }, (_, i) => input(`a${i}`, 'a', 0.1, 50)), ...Array.from({ length: 12 }, (_, i) => input(`b${i}`, 'b', 0.2, 10))];
  const found = findContracts(held, rules, 13);
  assert.ok(found.length > 0);
  for (const contract of found) {
    assert.equal(contract.ids.length, 10);
    assert.equal(new Set(contract.ids).size, 10);
    assert.ok(contract.result.profitCents! > 0);
  }
  assert.deepEqual(findContracts(held, { ...rules, priceAt: (out) => ({ marketHashName: out.key, priceCents: 1 }) }, 13), []);
});

test('knives, gloves and contraband have no grade to trade up from', () => {
  assert.equal(tierOf('rarity_ancient_weapon'), 5);
  assert.equal(tierOf('rarity_ancient'), null);
  assert.equal(tierOf('rarity_contraband_weapon'), null);
});

test('a contract that is not full does not claim a profit', () => {
  const result = evaluateContract([input('a0', 'a', 0.1, 10)], rules, 0);
  assert.equal(result.expectedCents, 1_000);
  assert.equal(result.profitCents, null);
  assert.equal(result.winChance, null);
  assert.equal(result.outcomes[0]!.profitCents, null);
});
