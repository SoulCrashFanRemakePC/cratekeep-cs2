import assert from 'node:assert/strict';
import { test } from 'node:test';
import { commandsFor, matches, planRules, qualityOf } from '../apps/desktop/src/main/workshop/rules.js';
import { EMPTY_MATCH, type RuleMatch, type StorageRule } from '../apps/desktop/src/shared/workshop.js';

let next = 0;
const holding = (name: string, extra: Record<string, unknown> = {}) => ({
  accountId: 'one', localId: `h${next += 1}`, name, marketHashName: name, category: 'Container', rarity: { id: 'r', name: 'Base Grade', colour: '#fff' }, collection: null,
  paintWear: null, imageUrl: null, location: 'MAIN', casketId: null, quantity: 1, defIndex: 4001, steamListed: 0, csfloatListed: 0, tradeProtectedUntil: null, catalogueMarketable: true, ...extra
}) as never;
const unit = (casketId: string, reportedCount: number, accountId = 'one') => ({ accountId, casketId, label: casketId.toUpperCase(), reportedCount, complete: true }) as never;
const rule = (extra: Partial<StorageRule> & { match?: RuleMatch }): StorageRule => ({
  id: 'r1', name: 'Cases', accountId: 'one', casketIds: ['c1'], match: { ...EMPTY_MATCH, categories: ['Container'] }, keep: 0, auto: false, position: 0, createdAt: '', ...extra
});
const plan = (rules: StorageRule[], holdings: never[], units: never[], priceOf: (name: string) => number | null = () => 100) =>
  planRules({ rules, holdings, units, priceOf, now: new Date('2026-12-25T12:00:00Z') });

test('a unit is never filled past a thousand; the next takes the rest, and what fits nowhere is said', () => {
  const holdings = Array.from({ length: 10 }, () => holding('Fever Case'));
  const spilled = plan([rule({ casketIds: ['c1', 'c2'] })], holdings, [unit('c1', 996), unit('c2', 0)]);
  assert.deepEqual(spilled.moves.map((move) => [move.casketId, move.quantity]), [['c1', 4], ['c2', 6]]);
  const over = plan([rule({ casketIds: ['c1'] })], holdings, [unit('c1', 996)]);
  assert.equal(over.quantity, 4);
  assert.equal(over.overflow, 6);
});

test('two rules that share a unit share its room', () => {
  const both = plan([rule({ id: 'a', match: { ...EMPTY_MATCH, words: ['fever'] } }), rule({ id: 'b', match: { ...EMPTY_MATCH, words: ['kilowatt'] } })],
    [holding('Fever Case'), holding('Fever Case'), holding('Kilowatt Case'), holding('Kilowatt Case')], [unit('c1', 997)]);
  assert.equal(both.quantity, 3);
  assert.equal(both.overflow, 1);
});

test('nothing listed, protected, stored or on another account is touched', () => {
  const result = plan([rule({})], [
    holding('Fever Case', { steamListed: 1 }), holding('Fever Case', { csfloatListed: 1 }), holding('Fever Case', { tradeProtectedUntil: '2026-12-30T00:00:00Z' }),
    holding('Fever Case', { location: 'CASKET', casketId: 'c9' }), holding('Fever Case', { accountId: 'two' }), holding('Storage Unit', { defIndex: 1201 })
  ], [unit('c1', 0)]);
  assert.equal(result.quantity, 0);
  assert.equal(result.held, 3);
});

test('protection that has ended no longer holds an item back', () => {
  assert.equal(plan([rule({})], [holding('Fever Case', { tradeProtectedUntil: '2026-12-20T00:00:00Z' })], [unit('c1', 0)]).quantity, 1);
});

test('the first rule that wants an item has it, and an item goes to one place only', () => {
  const result = plan([rule({ id: 'narrow', casketIds: ['c2'], match: { ...EMPTY_MATCH, words: ['fever'] } }), rule({ id: 'broad' })],
    [holding('Fever Case'), holding('Kilowatt Case')], [unit('c1', 0), unit('c2', 0)]);
  assert.deepEqual(result.moves.map((move) => [move.ruleId, move.quantity]), [['narrow', 1], ['broad', 1]]);
  const ids = [...result.members.values()].flat().map((member) => member.localId);
  assert.equal(new Set(ids).size, ids.length);
});

test('as many of each name as asked stay out', () => {
  const result = plan([rule({ keep: 2 })], [...Array.from({ length: 5 }, () => holding('Fever Case')), holding('Kilowatt Case')], [unit('c1', 0)]);
  assert.equal(result.quantity, 3);
  assert.deepEqual(result.moves[0]!.items.map((item) => item.name), ['Fever Case']);
});

test('a rule about prices leaves alone what has no price', () => {
  const cheap = rule({ match: { ...EMPTY_MATCH, maxCents: 200 } });
  assert.equal(plan([cheap], [holding('Fever Case')], [unit('c1', 0)], () => null).quantity, 0);
  assert.equal(plan([cheap], [holding('Fever Case')], [unit('c1', 0)], () => 200).quantity, 1);
  assert.equal(plan([cheap], [holding('Fever Case')], [unit('c1', 0)], () => 201).quantity, 0);
});

test('a rule that asks nothing, or whose unit is gone, moves nothing and says why', () => {
  const empty = plan([rule({ match: EMPTY_MATCH })], [holding('Fever Case')], [unit('c1', 0)]);
  assert.equal(empty.quantity, 0);
  assert.match(empty.problems[0]!.reason, /which items/);
  assert.match(plan([rule({ casketIds: ['gone'] })], [holding('Fever Case')], [unit('c1', 0)]).problems[0]!.reason, /no longer/);
});

test('names are matched by words, in any order and without accents', () => {
  const row = { name: 'Sticker | Vitality (Holo) | Copenhagen 2024', category: 'Sticker', rarity: null, collection: null, paintWear: null };
  assert.ok(matches({ ...EMPTY_MATCH, words: ['copenhagen holo'] }, row, null));
  assert.ok(!matches({ ...EMPTY_MATCH, words: ['copenhagen gold'] }, row, null));
  assert.ok(matches({ ...EMPTY_MATCH, words: ['paris', 'vitality'] }, row, null));
  assert.equal(qualityOf('★ StatTrak™ Karambit | Doppler (Factory New)'), 'stattrak');
  assert.equal(qualityOf('Souvenir AWP | Dragon Lore (Field-Tested)'), 'souvenir');
});

test('a plan becomes storage commands of at most a thousand items, and only ever STORE', () => {
  const result = plan([rule({ casketIds: ['c1', 'c2'] })], Array.from({ length: 1_500 }, () => holding('Fever Case')), [unit('c1', 0), unit('c2', 0)]);
  const commands = commandsFor(result);
  assert.deepEqual(commands.map(({ command }) => [command.kind, command.members.length]), [['STORE', 1_000], ['STORE', 500]]);
});
