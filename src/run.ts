/**
 * npm run ingest -- <prices|ev-es|ev-pt|ev-status|warnings> [--file <downloaded copy>]
 * npm run ingest -- nearby <features.jsonl>... (from osm_extract.py; writes nearby.jsonl)
 * Needs INGEST_API_URL and INGEST_API_SECRET.
 */
import { createReadStream, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { createClient } from './client.ts';
import { evStatic, evStatus, nearby, prices, warnings, type Options } from './jobs.ts';

const [job = '', flag, file] = process.argv.slice(2);
const api = createClient();
const options: Options = flag === '--file' && file ? { open: async () => createReadStream(file) } : {};

async function* linesOf(files: string[]) {
  for (const path of files) yield* createInterface({ input: createReadStream(path), crlfDelay: Number.POSITIVE_INFINITY });
}

const JOBS: Record<string, () => Promise<unknown>> = {
  prices: () => prices(api),
  'ev-es': () => evStatic(api, 'ES', options),
  'ev-pt': () => evStatic(api, 'PT', options),
  'ev-status': () => evStatus(api, options),
  warnings: () => warnings(api),
  nearby: () => nearby(api, { lines: () => linesOf(process.argv.slice(3)), save: (text) => writeFileSync('nearby.jsonl', text) }),
};

const run = JOBS[job];
if (!run) throw new Error(`Usage: run.ts <${Object.keys(JOBS).join('|')}> [--file <path>]`);
const started = Date.now();
await run();
console.log(`${job} done in ${Math.round((Date.now() - started) / 1000)} s`);
