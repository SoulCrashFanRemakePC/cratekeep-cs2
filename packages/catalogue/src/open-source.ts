import { createHash } from 'node:crypto';
import { buildOpenCatalogue, OPEN_DATA_FILES, type GoldPool, type OpenDataBodies, type OpenDataFile, type OpenGeneration } from './open-data.js';
import { parseIndex, toWireShard } from './parse.js';
import type { CatalogueSource } from './source.js';
import type { CatalogueCollection, CatalogueEntry, CatalogueIndex, FetchOutcome } from './types.js';

/**
 * Item names and pictures from the open dataset, over the network.
 *
 * One host, one repository, no credential in either direction and nothing about the person in any
 * request. The files are asked for by HEAD first and their validators compared with the ones the
 * applied copy was built from, so a day on which nothing changed costs fourteen empty answers. When
 * something did change every file is read again and the generation is rebuilt whole: files from two
 * different days would name some items by one release and some by the next.
 */
export const CATALOGUE_HOST = 'raw.githubusercontent.com';
export const CATALOGUE_REPOSITORY = 'ByMykel/CSGO-API';
const CATALOGUE_PATH = `/${CATALOGUE_REPOSITORY}/main/public/api/en/`;
export const CATALOGUE_BASE = `https://${CATALOGUE_HOST}${CATALOGUE_PATH}`;

const SHARD = 'open-000.json';

export function isCatalogueUrl(url: URL): boolean {
  return url.protocol === 'https:' && url.hostname === CATALOGUE_HOST && url.pathname.startsWith(CATALOGUE_PATH) && !url.search;
}

export class OpenCatalogueSource implements CatalogueSource {
  private built: { generation: OpenGeneration; revision: string; shard: string } | null = null;

  constructor(
    private readonly fetchImpl: typeof fetch = fetch,
    private readonly timeoutMs = 60_000,
    private readonly now: () => Date = () => new Date()
  ) {}

  async fetchIndex(etag: string | null): Promise<FetchOutcome<CatalogueIndex>> {
    let validators: string;
    try {
      validators = await this.validators();
    } catch (error) {
      return { kind: 'failed', detail: detailOf(error) };
    }
    if (etag !== null && etag === validators) return { kind: 'not-modified' };
    try {
      const bodies = {} as Record<OpenDataFile, unknown>;
      // One at a time: the largest is twenty megabytes parsed, and nobody is waiting on this.
      for (const file of OPEN_DATA_FILES) {
        const response = await this.request(file, 'GET');
        bodies[file] = JSON.parse(await response.text());
      }
      const generation = buildOpenCatalogue(bodies as OpenDataBodies);
      const revision = this.now().toISOString();
      const shard = toWireShard(revision, generation.entries);
      this.built = { generation, revision, shard };
      return {
        kind: 'ok',
        etag: validators,
        value: parseIndex({
          schema: 1, revision, generated_at: revision, entry_count: generation.entries.length,
          shards: [{ file: SHARD, count: generation.entries.length, sha256: createHash('sha256').update(shard, 'utf8').digest('hex') }],
          image_hosts: []
        })
      };
    } catch (error) {
      this.built = null;
      return { kind: 'failed', detail: detailOf(error) };
    }
  }

  async fetchShard(): Promise<FetchOutcome<string>> {
    return this.built ? { kind: 'ok', value: this.built.shard, etag: null } : { kind: 'failed', detail: 'nothing built' };
  }

  async fetchCollections(): Promise<FetchOutcome<readonly CatalogueCollection[]>> {
    return this.built ? { kind: 'ok', value: this.built.generation.collections, etag: null } : { kind: 'failed', detail: 'nothing built' };
  }

  async fetchGoldPools(): Promise<FetchOutcome<readonly GoldPool[]>> {
    if (!this.built) return { kind: 'failed', detail: 'nothing built' };
    const value = this.built.generation.goldPools;
    // The last thing a sync asks for: the parsed files are twenty times the size of what was kept.
    this.built = null;
    return { kind: 'ok', value, etag: null };
  }

  /** The generation as built, for the script that bundles one. */
  takeBuilt(): OpenGeneration {
    if (!this.built) throw new Error('nothing built');
    return this.built.generation;
  }

  /** The dataset has no answer for one key alone: a new release arrives with the next whole build. */
  async fetchKey(): Promise<FetchOutcome<CatalogueEntry>> {
    return { kind: 'absent' };
  }

  private async validators(): Promise<string> {
    const tags = await Promise.all(OPEN_DATA_FILES.map(async (file) => {
      const response = await this.request(file, 'HEAD');
      return (response.headers.get('etag') ?? response.headers.get('content-length') ?? '').replace(/^W\//, '');
    }));
    return createHash('sha256').update(tags.join('\n'), 'utf8').digest('hex');
  }

  private async request(file: OpenDataFile, method: 'GET' | 'HEAD'): Promise<Response> {
    const response = await this.fetchImpl(`${CATALOGUE_BASE}${file}.json`, {
      method, headers: { Accept: 'application/json' }, redirect: 'manual', cache: 'no-store', signal: AbortSignal.timeout(this.timeoutMs)
    });
    if (response.status !== 200) throw new Error(`${file}.json answered HTTP ${response.status}`);
    return response;
  }
}

function detailOf(error: unknown): string {
  if (!(error instanceof Error)) return 'transport error';
  if (error.name === 'TimeoutError' || error.name === 'AbortError') return 'timeout';
  const cause = error.cause instanceof Error ? `: ${error.cause.message}` : '';
  return `${error.message}${cause}`;
}
