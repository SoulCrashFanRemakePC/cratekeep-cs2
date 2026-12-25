import { createHash } from 'node:crypto';
import type { CatalogueEntry, CatalogueIndex, FetchOutcome, MatchKey, ShardRef } from './types.js';
import { matchKey } from './keys.js';
import { parseIndex, toWireShard } from './parse.js';
import type { CatalogueCollection } from './types.js';
import type { GoldPool } from './open-data.js';

/**
 * Where catalogue bodies come from.
 *
 * This is the seam, and it is deliberately **not** called a `Port`. In this repository `Port`,
 * `Adapter` and `Oracle` name things on the *engine's* boundary — interfaces the engine depends on
 * so it can be tested without the world. The catalogue is not on that boundary at all: the engine
 * never calls it, never imports it and does not know it exists. Giving this a port would imply a
 * dependency that must not exist.
 *
 * `Oracle` is reused for the deterministic twin, because that word already means exactly this here.
 */
export type CatalogueSource = {
  /** `etag` is the caller's last known one; a `not-modified` outcome is a successful no-op. */
  fetchIndex(etag: string | null): Promise<FetchOutcome<CatalogueIndex>>;
  /** Raw bytes, not parsed: the shard's digest is verified over exactly what arrived. */
  fetchShard(ref: ShardRef): Promise<FetchOutcome<string>>;
  /** One key, for an item released after the applied revision was published. */
  fetchKey(key: MatchKey): Promise<FetchOutcome<CatalogueEntry>>;
  fetchCollections(etag: string | null): Promise<FetchOutcome<readonly CatalogueCollection[]>>;
  /** What five Coverts of each collection trade up into. A source that has none leaves it out. */
  fetchGoldPools?(): Promise<FetchOutcome<readonly GoldPool[]>>;
};

/**
 * A catalogue with no network: the deterministic twin the offline suite and every journey use.
 *
 * It answers from an entry list a test controls, which is what makes the new-skin drill possible
 * offline — a key absent from the bulk revision but present here is exactly the shape of a skin
 * Valve released after the last publication.
 */
export class OracleCatalogueSource implements CatalogueSource {
  private readonly entries = new Map<MatchKey, CatalogueEntry>();
  private readonly onlyByKey = new Set<MatchKey>();
  private collections: CatalogueCollection[] = [];
  revision = '2026-01-01T00:00:00Z';
  /** Set to fail every call, to exercise the "unreachable subtracts nothing" path. */
  unreachable: string | null = null;

  /** Present in the bulk revision, and therefore in the store after a sync. */
  add(entry: CatalogueEntry): this {
    this.entries.set(entry.key, entry);
    this.onlyByKey.delete(entry.key);
    return this;
  }

  /** Resolvable only by single-key lookup: an item released after this revision was published. */
  addLateRelease(entry: CatalogueEntry): this {
    this.entries.set(entry.key, entry);
    this.onlyByKey.add(entry.key);
    return this;
  }

  addCollection(collection: CatalogueCollection): this {
    this.collections.push(collection);
    return this;
  }

  keyFor(identity: { defIndex: number; paintIndex?: number | null; quality: number }): MatchKey {
    return matchKey(identity);
  }

  private bulk(): CatalogueEntry[] {
    return [...this.entries.values()].filter((entry) => !this.onlyByKey.has(entry.key));
  }

  async fetchIndex(etag: string | null): Promise<FetchOutcome<CatalogueIndex>> {
    if (this.unreachable) return { kind: 'failed', detail: this.unreachable };
    if (etag === this.revision) return { kind: 'not-modified' };
    const bytes = this.shardBytes();
    return {
      kind: 'ok',
      etag: this.revision,
      value: parseIndex({
        schema: 1,
        revision: this.revision,
        generated_at: this.revision,
        entry_count: this.bulk().length,
        shards: [{ file: 'entries-000.json', count: this.bulk().length, sha256: digest(bytes) }],
        image_hosts: []
      })
    };
  }

  async fetchShard(): Promise<FetchOutcome<string>> {
    if (this.unreachable) return { kind: 'failed', detail: this.unreachable };
    return { kind: 'ok', value: this.shardBytes(), etag: null };
  }

  async fetchKey(key: MatchKey): Promise<FetchOutcome<CatalogueEntry>> {
    if (this.unreachable) return { kind: 'failed', detail: this.unreachable };
    const entry = this.entries.get(key);
    return entry ? { kind: 'ok', value: entry, etag: null } : { kind: 'absent' };
  }

  async fetchCollections(): Promise<FetchOutcome<readonly CatalogueCollection[]>> {
    if (this.unreachable) return { kind: 'failed', detail: this.unreachable };
    return { kind: 'ok', value: this.collections, etag: null };
  }

  /** The wire shape, not the domain shape: the twin must be refusable by the real parser. */
  private shardBytes(): string {
    return toWireShard(this.revision, this.bulk());
  }
}

function digest(bytes: string): string {
  return createHash('sha256').update(bytes, 'utf8').digest('hex');
}
