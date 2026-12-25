import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import type { AlertDraft, ContractInput, Lot, PriceAlert, RuleDraft, RuleMatch, RuleRun, SavedContract, StorageRule } from '../../shared/workshop.js';

/**
 * `library.sqlite`: what the person has told this app, as opposed to what Steam or a market said.
 *
 * Storage rules, saved contracts, what things cost, watched names and price alerts. None of it can be
 * fetched again, so it has a file of its own beside the price cache, which can be deleted without a
 * thought. Main is its only writer. A file from a newer build is refused rather than guessed at.
 */
export const LIBRARY_FILE = 'library.sqlite';
export const LIBRARY_VERSION = 1;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS meta(version INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS rule(
  id TEXT PRIMARY KEY, position INTEGER NOT NULL, name TEXT NOT NULL, account_id TEXT NOT NULL, caskets_json TEXT NOT NULL,
  match_json TEXT NOT NULL, keep INTEGER NOT NULL, auto INTEGER NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS rule_run(
  id TEXT PRIMARY KEY, at TEXT NOT NULL, trigger TEXT NOT NULL, account_id TEXT NOT NULL, quantity INTEGER NOT NULL, summary TEXT NOT NULL, error TEXT);
CREATE INDEX IF NOT EXISTS rule_run_at ON rule_run(at);
CREATE TABLE IF NOT EXISTS contract(id TEXT PRIMARY KEY, name TEXT NOT NULL, inputs_json TEXT NOT NULL, fee_percent REAL NOT NULL, saved_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS lot(
  id TEXT PRIMARY KEY, name TEXT NOT NULL, quantity INTEGER NOT NULL, unit_cents INTEGER NOT NULL, currency TEXT NOT NULL, bought_at TEXT NOT NULL, note TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS watch(name TEXT PRIMARY KEY, added_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS alert(
  id TEXT PRIMARY KEY, name TEXT NOT NULL, venue TEXT NOT NULL, direction TEXT NOT NULL, cents INTEGER NOT NULL, created_at TEXT NOT NULL,
  fired_at TEXT, fired_cents INTEGER);
`;

/** How many runs are kept: enough to see what the last weeks did. */
const RUNS_KEPT = 200;

type RuleRow = { id: string; position: number; name: string; account_id: string; caskets_json: string; match_json: string; keep: number; auto: number; created_at: string };
export type StoredAlert = Omit<PriceAlert, 'currentCents' | 'imageUrl'>;

export class Library {
  private constructor(private readonly db: DatabaseSync) {}

  static open(path: string): Library {
    const db = new DatabaseSync(path);
    db.exec('PRAGMA journal_mode=WAL');
    db.exec(SCHEMA);
    const row = db.prepare('SELECT MAX(version) AS version FROM meta').get() as { version: number | null };
    if (row.version === null) db.prepare('INSERT INTO meta(version) VALUES (?)').run(LIBRARY_VERSION);
    else if (row.version > LIBRARY_VERSION) {
      db.close();
      throw new Error('Your rules and records were written by a newer version of Cratekeep. Update the app to open them.');
    }
    return new Library(db);
  }

  close(): void {
    this.db.close();
  }

  // ── rules ──

  rules(): StorageRule[] {
    return (this.db.prepare('SELECT * FROM rule ORDER BY position, created_at').all() as RuleRow[]).map((row) => ({
      id: row.id, position: row.position, name: row.name, accountId: row.account_id, casketIds: JSON.parse(row.caskets_json) as string[],
      match: JSON.parse(row.match_json) as RuleMatch, keep: row.keep, auto: row.auto === 1, createdAt: row.created_at
    }));
  }

  saveRule(draft: RuleDraft, now: string): StorageRule {
    const id = draft.id ?? randomUUID();
    const last = (this.db.prepare('SELECT COALESCE(MAX(position), -1) AS last FROM rule').get() as { last: number }).last;
    this.db.prepare(`INSERT INTO rule(id, position, name, account_id, caskets_json, match_json, keep, auto, created_at) VALUES (?,?,?,?,?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET name=excluded.name, account_id=excluded.account_id, caskets_json=excluded.caskets_json,
        match_json=excluded.match_json, keep=excluded.keep, auto=excluded.auto`)
      .run(id, last + 1, draft.name, draft.accountId, JSON.stringify(draft.casketIds), JSON.stringify(draft.match), draft.keep, draft.auto ? 1 : 0, now);
    return this.rules().find((rule) => rule.id === id)!;
  }

  deleteRule(id: string): void {
    this.db.prepare('DELETE FROM rule WHERE id=?').run(id);
  }

  orderRules(ids: readonly string[]): void {
    const update = this.db.prepare('UPDATE rule SET position=? WHERE id=?');
    ids.forEach((id, index) => update.run(index, id));
  }

  recordRun(run: Omit<RuleRun, 'id'>): void {
    this.db.prepare('INSERT INTO rule_run(id, at, trigger, account_id, quantity, summary, error) VALUES (?,?,?,?,?,?,?)')
      .run(randomUUID(), run.at, run.trigger, run.accountId, run.quantity, run.summary, run.error);
    this.db.prepare('DELETE FROM rule_run WHERE id NOT IN (SELECT id FROM rule_run ORDER BY at DESC LIMIT ?)').run(RUNS_KEPT);
  }

  runs(limit = 40): RuleRun[] {
    const rows = this.db.prepare('SELECT * FROM rule_run ORDER BY at DESC LIMIT ?').all(limit) as Array<{
      id: string; at: string; trigger: 'asked' | 'auto'; account_id: string; quantity: number; summary: string; error: string | null;
    }>;
    return rows.map((row) => ({ id: row.id, at: row.at, trigger: row.trigger, accountId: row.account_id, quantity: row.quantity, summary: row.summary, error: row.error }));
  }

  // ── contracts ──

  contracts(): SavedContract[] {
    const rows = this.db.prepare('SELECT * FROM contract ORDER BY saved_at DESC').all() as Array<{ id: string; name: string; inputs_json: string; fee_percent: number; saved_at: string }>;
    return rows.map((row) => ({ id: row.id, name: row.name, inputs: JSON.parse(row.inputs_json) as ContractInput[], feePercent: row.fee_percent, savedAt: row.saved_at }));
  }

  saveContract(name: string, inputs: readonly ContractInput[], feePercent: number, now: string): void {
    this.db.prepare('INSERT INTO contract(id, name, inputs_json, fee_percent, saved_at) VALUES (?,?,?,?,?)').run(randomUUID(), name, JSON.stringify(inputs), feePercent, now);
  }

  forgetContract(id: string): void {
    this.db.prepare('DELETE FROM contract WHERE id=?').run(id);
  }

  // ── what things cost ──

  lots(): Lot[] {
    const rows = this.db.prepare('SELECT * FROM lot ORDER BY bought_at DESC, name').all() as Array<{ id: string; name: string; quantity: number; unit_cents: number; currency: string; bought_at: string; note: string }>;
    return rows.map((row) => ({ id: row.id, name: row.name, quantity: row.quantity, unitCents: row.unit_cents, currency: row.currency, boughtAt: row.bought_at, note: row.note }));
  }

  addLot(lot: Omit<Lot, 'id'>): void {
    this.db.prepare('INSERT INTO lot(id, name, quantity, unit_cents, currency, bought_at, note) VALUES (?,?,?,?,?,?,?)')
      .run(randomUUID(), lot.name, lot.quantity, lot.unitCents, lot.currency, lot.boughtAt, lot.note);
  }

  removeLot(id: string): void {
    this.db.prepare('DELETE FROM lot WHERE id=?').run(id);
  }

  // ── watched names and alerts ──

  watched(): Set<string> {
    return new Set((this.db.prepare('SELECT name FROM watch').all() as Array<{ name: string }>).map((row) => row.name));
  }

  watch(name: string, watched: boolean, now: string): void {
    if (watched) this.db.prepare('INSERT OR IGNORE INTO watch(name, added_at) VALUES (?,?)').run(name, now);
    else this.db.prepare('DELETE FROM watch WHERE name=?').run(name);
  }

  alerts(): StoredAlert[] {
    const rows = this.db.prepare('SELECT * FROM alert ORDER BY fired_at IS NULL, created_at DESC').all() as Array<{
      id: string; name: string; venue: AlertDraft['venue']; direction: AlertDraft['direction']; cents: number; created_at: string; fired_at: string | null; fired_cents: number | null;
    }>;
    return rows.map((row) => ({
      id: row.id, name: row.name, venue: row.venue, direction: row.direction, cents: row.cents, createdAt: row.created_at, firedAt: row.fired_at, firedCents: row.fired_cents
    }));
  }

  addAlert(draft: AlertDraft, now: string): void {
    this.db.prepare('INSERT INTO alert(id, name, venue, direction, cents, created_at, fired_at, fired_cents) VALUES (?,?,?,?,?,?,NULL,NULL)')
      .run(randomUUID(), draft.name, draft.venue, draft.direction, draft.cents, now);
  }

  fireAlert(id: string, at: string, cents: number): void {
    this.db.prepare('UPDATE alert SET fired_at=?, fired_cents=? WHERE id=?').run(at, cents, id);
  }

  removeAlert(id: string): void {
    this.db.prepare('DELETE FROM alert WHERE id=?').run(id);
  }

  /** Everything kept about an account that has been removed from this computer. */
  forgetAccount(accountId: string): void {
    this.db.prepare('DELETE FROM rule WHERE account_id=?').run(accountId);
    this.db.prepare('DELETE FROM rule_run WHERE account_id=?').run(accountId);
  }
}
