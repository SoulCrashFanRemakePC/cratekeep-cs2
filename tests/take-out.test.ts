import assert from 'node:assert/strict';
import { test } from 'node:test';
import { crateItems, planTakeOut, takeOutCommands } from '../apps/desktop/src/main/workshop/take-out.js';
import { mixedWear } from '../apps/desktop/src/main/catalogue/mediator.js';

let next = 0;
const held = (name: string, extra: Record<string, unknown> = {}) => ({
  accountId: 'one', localId: `h${next += 1}`, matchKey: name, name, marketHashName: name, category: 'Container', rarity: null, collection: null, paintWear: null, imageUrl: null,
  location: 'CASKET', casketId: 'c1', quantity: 1, ...extra
}) as never as Parameters<typeof planTakeOut>[0][number];
const none: ReadonlySet<string> = new Set();

test('things that are alike are one row; a skin is a row of its own', () => {
  const rows = [held('Fever Case'), held('Fever Case'), held('AK', { paintWear: 0.1 }), held('AK', { paintWear: 0.2 })];
  const items = crateItems(rows, () => 50, none);
  assert.deepEqual(items.map((item) => [item.name, item.quantity, item.float]), [['Fever Case', 2, null], ['AK', 1, 0.1], ['AK', 1, 0.2]]);
});

test('picking some of a stack takes that many, from that crate, once each', () => {
  const rows = Array.from({ length: 5 }, () => held('Fever Case'));
  const members = planTakeOut(rows, [{ key: 'kind:Fever Case', quantity: 3 }], 100, none);
  assert.equal(members.length, 3);
  assert.equal(new Set(members.map((member) => member.localId)).size, 3);
  assert.ok(members.every((member) => member.sourceCasketId === 'c1' && member.quantity === 1));
});

test('the skin that was picked is the skin that comes out', () => {
  const rows = [held('AK', { paintWear: 0.1, localId: 'low' }), held('AK', { paintWear: 0.9, localId: 'high' })];
  const high = crateItems(rows, () => null, none).find((item) => item.float === 0.9)!;
  assert.deepEqual(planTakeOut(rows, [{ key: high.key, quantity: 1 }], 10, none).map((member) => member.localId), ['high']);
});

test('nothing is sent when it would not all fit, and the refusal says how much room there is', () => {
  const rows = Array.from({ length: 5 }, () => held('Fever Case'));
  assert.throws(() => planTakeOut(rows, [{ key: 'kind:Fever Case', quantity: 5 }], 4, none), /room for 4 more, and you picked 5/);
  assert.throws(() => planTakeOut(rows, [{ key: 'kind:Fever Case', quantity: 1 }], 0, none), /full/);
});

test('what is already moving is not taken twice', () => {
  const rows = [held('Fever Case', { localId: 'going' }), held('Fever Case', { localId: 'here' })];
  const moving = new Set(['going']);
  assert.deepEqual(crateItems(rows, () => null, moving).map((item) => [item.quantity, item.moving]), [[1, 1]]);
  assert.deepEqual(planTakeOut(rows, [{ key: 'kind:Fever Case', quantity: 1 }], 10, moving).map((member) => member.localId), ['here']);
  assert.throws(() => planTakeOut(rows, [{ key: 'kind:Fever Case', quantity: 2 }], 10, moving), /left the crate/);
});

test('the same pick named twice counts once for each, and an unknown one is refused', () => {
  const rows = [held('Fever Case'), held('Fever Case')];
  assert.equal(planTakeOut(rows, [{ key: 'kind:Fever Case', quantity: 1 }, { key: 'kind:Fever Case', quantity: 1 }], 10, none).length, 2);
  assert.throws(() => planTakeOut(rows, [{ key: 'kind:Gone', quantity: 1 }], 10, none), /left the crate/);
});

test('it is only ever sent as a retrieve', () => {
  const [command] = takeOutCommands(planTakeOut([held('Fever Case')], [{ key: 'kind:Fever Case', quantity: 1 }], 10, none));
  assert.equal(command!.kind, 'RETRIEVE');
});

test('a group of several wears is known for one, and a group of one wear is not', () => {
  assert.equal(mixedWear({ minWear: 0.02, maxWear: 0.4 }), true);
  assert.equal(mixedWear({ minWear: 0.16, maxWear: 0.37 }), false);
  assert.equal(mixedWear({ minWear: null, maxWear: null }), false);
  assert.equal(mixedWear({ paintWear: 0.5 } as never), false);
});
