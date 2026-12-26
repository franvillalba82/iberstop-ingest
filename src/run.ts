/**
 * npm run ingest -- <prices|ev-es|ev-pt|ev-status|warnings> [--file <downloaded copy>]
 * Needs INGEST_API_URL and INGEST_API_SECRET.
 */
import { createReadStream } from 'node:fs';
import { createClient } from './client.ts';
import { evStatic, evStatus, prices, warnings, type Options } from './jobs.ts';

const [job = '', flag, file] = process.argv.slice(2);
const api = createClient();
const options: Options = flag === '--file' && file ? { open: async () => createReadStream(file) } : {};

const JOBS: Record<string, () => Promise<unknown>> = {
  prices: () => prices(api),
  'ev-es': () => evStatic(api, 'ES', options),
  'ev-pt': () => evStatic(api, 'PT', options),
  'ev-status': () => evStatus(api, options),
  warnings: () => warnings(api),
};

const run = JOBS[job];
if (!run) throw new Error(`Usage: run.ts <${Object.keys(JOBS).join('|')}> [--file <path>]`);
const started = Date.now();
await run();
console.log(`${job} done in ${Math.round((Date.now() - started) / 1000)} s`);
