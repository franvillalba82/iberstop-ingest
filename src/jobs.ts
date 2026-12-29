import { randomUUID } from 'node:crypto';
import type { Client } from './client.ts';
import { fetchDgeg } from './vendor/api/ingest/dgeg.ts';
import { METEOALARM_FEEDS, parseWarnings } from './vendor/api/ingest/meteoalarm.ts';
import { parseSites } from './vendor/api/ingest/ev/sites.ts';
import { parseStatus } from './vendor/api/ingest/ev/status.ts';
import { fetchMarkets } from './vendor/api/ingest/marketSources.ts';
import { fetchMiteco } from './vendor/api/ingest/miteco.ts';
import { FUELS, nearbyIndex, type Country, type FeedStation, type OsmFeature } from './vendor/shared/index.ts';

const FEEDS = {
  es: { url: 'https://nap.dgt.es/datex2/v3/miterd/EnergyInfrastructureTablePublication/electrolineras.xml', min: 5_000 },
  pt: { url: 'https://pgm.mobie.pt/integration/nap/evChargingInfra', min: 2_000 },
  status: { url: 'https://pgm.mobie.pt/integration/nap/evActualStatus', min: 1_000 },
};

/** Overrides for trying the jobs with files already downloaded or with smaller feeds. */
export interface Options {
  open?: (url: string) => Promise<AsyncIterable<Uint8Array>>;
  minimum?: number;
}

/** The sources fail now and then, in their DNS or with a 500: waits before each new attempt. */
const PAUSES_S = [5, 20, 60, 120];

export async function download(url: string, pauses = PAUSES_S): Promise<AsyncIterable<Uint8Array>> {
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await fetch(url, {
        headers: { 'User-Agent': 'iberstop' },
        signal: AbortSignal.timeout(15 * 60_000),
      });
      if (!response.ok || !response.body) throw new Error(`${new URL(url).host}: HTTP ${response.status}`);
      return response.body as unknown as AsyncIterable<Uint8Array>;
    } catch (error) {
      const pause = pauses[attempt];
      if (pause === undefined) throw error;
      console.warn(`${new URL(url).host}: attempt ${attempt + 1} failed, trying again in ${pause} s`);
      await new Promise((resolve) => setTimeout(resolve, pause * 1000));
    }
  }
}

/** MOBI.E sometimes cuts a file short while answering 200: it only shows on reading it, so it is asked again. */
const REREAD_PAUSES_S = [30, 90];

export async function readFeed<T>(read: () => Promise<T>, pauses = REREAD_PAUSES_S): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await read();
    } catch (error) {
      const pause = pauses[attempt];
      if (pause === undefined) throw error;
      console.warn(`Unreadable file, downloading it again in ${pause} s: ${error instanceof Error ? error.message : String(error)}`);
      await new Promise((resolve) => setTimeout(resolve, pause * 1000));
    }
  }
}

export function chunks<T>(rows: T[], size: number): T[][] {
  return Array.from({ length: Math.ceil(rows.length / size) }, (_, i) => rows.slice(i * size, (i + 1) * size));
}

export async function sendFuel(api: Client, country: Country, feed: FeedStation[]) {
  const batch = { batchId: randomUUID(), country };
  const fuels = Object.fromEntries(FUELS.map((f) => [f, feed.filter((s) => s.prices[f] !== undefined).length]));
  await api.post('fuel', { ...batch, step: 'begin', ids: feed.map((s) => s.id), fuels });
  for (const stations of chunks(feed, 500)) await api.post('fuel', { ...batch, step: 'chunk', stations });
  return api.post('fuel', { ...batch, step: 'end' });
}

async function sendMarkets(api: Client) {
  // Always the two years: the API writes only what differs, so it also fills an empty database.
  return api.post('market', await fetchMarkets(true));
}

/** Runs each part even if an earlier one failed, then reports all the failures. */
async function all(parts: Record<string, () => Promise<unknown>>) {
  const failed: string[] = [];
  for (const [name, part] of Object.entries(parts)) {
    try {
      console.log(name, JSON.stringify((await part()) ?? 'ok'));
    } catch (error) {
      console.error(name, error instanceof Error ? error.message : String(error));
      failed.push(name);
    }
  }
  if (failed.length) throw new Error(`Failed: ${failed.join(', ')}`);
}

export const prices = (api: Client) =>
  all({
    es: async () => sendFuel(api, 'ES', await fetchMiteco()),
    pt: async () => sendFuel(api, 'PT', await fetchDgeg()),
    markets: () => sendMarkets(api),
    // After the prices, whichever of them arrived.
    alerts: () => api.post('finalize/alerts'),
  });

export async function evStatic(api: Client, country: Country, { open = download, minimum }: Options = {}) {
  const feed = FEEDS[country === 'ES' ? 'es' : 'pt'];
  const sites = await readFeed(async () => {
    const found = await parseSites(await open(feed.url), country);
    if (found.length < (minimum ?? feed.min)) throw new Error(`The ${country} catalogue looks incomplete: ${found.length} sites`);
    return found;
  });
  const batch = { batchId: randomUUID(), country };
  await api.post('ev-static', { ...batch, step: 'begin', ids: sites.map((s) => s.id) });
  for (const part of chunks(sites, 200)) await api.post('ev-static', { ...batch, step: 'chunk', sites: part });
  console.log(`ev-${country}`, JSON.stringify(await api.post('ev-static', { ...batch, step: 'end' })));
  console.log('ev-links', JSON.stringify(await api.post('ev-links')));
}

export async function evStatus(api: Client, { open = download, minimum }: Options = {}) {
  const status = await readFeed(async () => {
    const found = await parseStatus(await open(FEEDS.status.url));
    if (found.sites.size < (minimum ?? FEEDS.status.min)) {
      throw new Error(`The status feed looks incomplete: ${found.sites.size} sites`);
    }
    return found;
  });
  const batchId = randomUUID();
  await api.post('ev-status', { batchId, step: 'begin', publicationAt: status.publicationAt, ids: [...status.sites.keys()] });
  for (const part of chunks([...status.sites], 800)) {
    const sites = part.map(([id, value]) => ({ id, ...value }));
    await api.post('ev-status', { batchId, step: 'chunk', sites });
  }
  console.log('ev-status', JSON.stringify(await api.post('ev-status', { batchId, step: 'end' })));
}

/** Official weather warnings. Each country on its own: one failing leaves the other's in place. */
export const warnings = (api: Client, { open = download }: Options = {}) =>
  all(
    Object.fromEntries(
      (['ES', 'PT'] as const).map((country) => [
        `warnings-${country.toLowerCase()}`,
        async () => {
          const chunksRead: Uint8Array[] = [];
          for await (const chunk of await open(METEOALARM_FEEDS[country])) chunksRead.push(chunk);
          const alerts = parseWarnings(JSON.parse(Buffer.concat(chunksRead).toString('utf8')), country);
          return api.post('weather-alerts', { country, alerts });
        },
      ]),
    ),
  );

/** Fewer features than this in both countries means a broken extract. */
const MIN_FEATURES = 320_000;

export interface NearbyOptions {
  /** The features written by osm_extract.py, one per line. */
  lines: () => AsyncIterable<string>;
  save?: (text: string) => unknown;
  minimum?: number;
}

/** What there is to eat or shop around each station. Those with nothing are sent too, to forget what has closed. */
export async function nearby(api: Client, { lines, save, minimum = MIN_FEATURES }: NearbyOptions) {
  const features: OsmFeature[] = [];
  for await (const line of lines()) if (line) features.push(JSON.parse(line) as OsmFeature);
  if (features.length < minimum) throw new Error(`The map looks incomplete: ${features.length} features`);
  const placesAt = nearbyIndex(features);
  const targets = await api.get<[string, number, number][]>('nearby/sites');
  const sites = targets.map(([id, lat, lng]) => ({ id, places: placesAt({ lat, lng }) }));
  const found = sites.filter((s) => s.places.length > 0);
  save?.(found.map((s) => `${JSON.stringify(s)}\n`).join(''));

  const parts = chunks(sites, 1000);
  let changes = 0;
  for (const [i, part] of parts.entries()) {
    changes += (await api.post<{ changes: number }>('nearby', { sites: part, last: i === parts.length - 1 })).changes;
  }
  console.log('nearby', JSON.stringify({ features: features.length, stations: sites.length, withPlaces: found.length, changes }));
}
