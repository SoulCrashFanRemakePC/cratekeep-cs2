import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { Library } from '../apps/desktop/src/main/workshop/library.js';
import { EMPTY_MATCH } from '../apps/desktop/src/shared/workshop.js';

const path = (): string => join(mkdtempSync(join(tmpdir(), 'cratekeep-test-')), 'library.sqlite');
const now = '2026-12-25T12:00:00.000Z';
const draft = (name: string) => ({ id: null, name, accountId: 'one', casketIds: ['c1'], match: { ...EMPTY_MATCH, words: ['case'] }, keep: 0, auto: false });

test('rules survive a restart, in the order they were put', () => {
  const file = path();
  const first = Library.open(file);
  first.saveRule(draft('A'), now); first.saveRule(draft('B'), now); first.saveRule(draft('C'), now);
  const [a, b, c] = first.rules();
  first.orderRules([c!.id, a!.id, b!.id]);
  first.saveRule({ ...draft('A again'), id: a!.id }, now);
  first.close();
  const again = Library.open(file);
  assert.deepEqual(again.rules().map((rule) => rule.name), ['C', 'A again', 'B']);
  again.close();
});

test('an alert fires once and is kept', () => {
  const library = Library.open(path());
  library.addAlert({ name: 'Fever Case', venue: 'lowest', direction: 'below', cents: 50 }, now);
  const [alert] = library.alerts();
  assert.equal(alert!.firedAt, null);
  library.fireAlert(alert!.id, now, 48);
  assert.deepEqual([library.alerts()[0]!.firedAt, library.alerts()[0]!.firedCents], [now, 48]);
  library.close();
});

test('a file from a newer version is refused, not rewritten', () => {
  const file = path();
  Library.open(file).close();
  const raw = new DatabaseSync(file); raw.exec('UPDATE meta SET version=99'); raw.close();
  assert.throws(() => Library.open(file), /newer version/);
});
