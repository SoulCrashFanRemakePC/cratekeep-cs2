/**
 * Bundles a copy of the open item catalogue in the app, so a first launch with no network still
 * names every item: `pnpm catalogue`. Reads the network once, or a folder of the dataset's files
 * when one is given: `pnpm catalogue ./path/to/api/en`.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { buildOpenCatalogue, OPEN_DATA_FILES, type OpenDataBodies } from '../packages/catalogue/src/open-data.js';
import { OpenCatalogueSource } from '../packages/catalogue/src/open-source.js';

const folder = process.argv[2];
const target = resolve('apps/desktop/resources/catalogue.json.gz');
const revision = new Date().toISOString();

async function generation(): Promise<{ etag: string | null } & ReturnType<typeof buildOpenCatalogue>> {
  if (folder) {
    const bodies = Object.fromEntries(OPEN_DATA_FILES.map((file) => [file, JSON.parse(readFileSync(join(folder, `${file}.json`), 'utf8'))]));
    return { etag: null, ...buildOpenCatalogue(bodies as OpenDataBodies) };
  }
  const source = new OpenCatalogueSource();
  const index = await source.fetchIndex(null);
  if (index.kind !== 'ok') throw new Error(`The dataset was not read: ${index.kind === 'failed' ? index.detail : index.kind}`);
  const { entries, collections, goldPools, skipped } = source.takeBuilt();
  return { etag: index.etag, entries, collections, goldPools, skipped };
}

const { etag, entries, collections, goldPools, skipped } = await generation();
writeFileSync(target, gzipSync(JSON.stringify({ revision, fetchedAt: revision, etag, entries, collections, goldPools }), { level: 9 }));
console.log(`${entries.length} entries, ${collections.length} collections, ${goldPools.length} gold pools (${skipped} rows skipped) → ${target}`);
