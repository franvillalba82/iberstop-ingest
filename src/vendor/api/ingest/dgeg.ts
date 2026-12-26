// Copied by `npm run ingest-public:sync`. Do not edit here.
import {
  cleanText,
  INDEPENDENT_BRAND_ID,
  normalizeBrand,
  parsePortugalSchedule,
  parsePriceMilli,
  type FeedStation,
  type Fuel,
  type PortugalSchedule,
} from '../../shared/index.ts';
import { localToUtc } from '../time.ts';
import { assertValidShare, RejectedFeed } from './feed.ts';
import { fetchText } from './http.ts';

const API = 'https://precoscombustiveis.dgeg.gov.pt/api/PrecoComb';

/** DGEG fuel type ids, the first one with a price wins. */
const FUEL_TYPES: Record<Fuel, number[]> = {
  g95: [3201],
  g95_plus: [3205],
  g98: [3400, 3405],
  diesel: [2101],
  diesel_plus: [2105],
  glp: [1120],
};

export interface DgegRow {
  Id: number;
  Nome: string | null;
  Marca: string | null;
  Preco: string | null;
  Municipio: string | null;
  Distrito: string | null;
  Morada: string | null;
  Localidade: string | null;
  CodPostal: string | null;
  Latitude: number | null;
  Longitude: number | null;
  DataAtualizacao: string | null;
}

export function mergeDgeg(rowsByType: Map<number, DgegRow[]>): FeedStation[] {
  const merged = new Map<number, { row: DgegRow; byType: Map<number, DgegRow> }>();
  for (const [type, rows] of rowsByType) {
    for (const row of rows) {
      const entry = merged.get(row.Id) ?? { row, byType: new Map<number, DgegRow>() };
      entry.byType.set(type, row);
      merged.set(row.Id, entry);
    }
  }

  let located = 0;
  const stations: FeedStation[] = [];
  for (const { row, byType } of merged.values()) {
    const { Latitude: lat, Longitude: lng } = row;
    if (lat == null || lng == null || lat < 32 || lat > 42.2 || lng < -31.5 || lng > -6.1) continue;
    located++;

    const prices: FeedStation['prices'] = {};
    let updated: string | null = null;
    for (const [fuel, types] of Object.entries(FUEL_TYPES) as [Fuel, number[]][]) {
      for (const type of types) {
        const source = byType.get(type);
        const price = parsePriceMilli(source?.Preco);
        if (price === null) continue;
        prices[fuel] = price;
        const stamp = source?.DataAtualizacao ?? null;
        if (stamp && (!updated || stamp > updated)) updated = stamp;
        break;
      }
    }
    if (Object.keys(prices).length === 0) continue;

    const label = cleanText(row.Nome) ?? cleanText(row.Marca) ?? 'Sem nome';
    const byBrand = normalizeBrand(row.Marca ?? '', 'PT');
    stations.push({
      id: `pt-${row.Id}`,
      country: 'PT',
      brandId: byBrand === INDEPENDENT_BRAND_ID ? normalizeBrand(label, 'PT') : byBrand,
      label,
      address: cleanText(row.Morada),
      locality: cleanText(row.Localidade),
      municipality: cleanText(row.Municipio),
      region: cleanText(row.Distrito),
      postalCode: cleanText(row.CodPostal),
      lat,
      lng,
      schedule: null,
      is24h: null,
      margin: null,
      saleType: 'P',
      prices,
      sourceUpdatedAt: updated ? localToUtc(updated, 'Europe/Lisbon') : null,
    });
  }
  assertValidShare(located, merged.size, 'DGEG');
  return stations;
}

export async function fetchDgeg(): Promise<FeedStation[]> {
  const rowsByType = new Map<number, DgegRow[]>();
  for (const type of Object.values(FUEL_TYPES).flat()) {
    const text = await fetchText(`${API}/PesquisarPostos?idsTiposComb=${type}&qtdPorPagina=999999&pagina=1`, {
      timeoutMs: 60_000,
    });
    const body = JSON.parse(text) as { status?: boolean; resultado?: DgegRow[] };
    // A single missing fuel would look like every station stopped selling it.
    if (!body.status || !body.resultado?.length) throw new RejectedFeed(`DGEG: no rows for fuel ${type}`);
    rowsByType.set(type, body.resultado);
  }
  return mergeDgeg(rowsByType);
}

export async function fetchDgegSchedule(stationId: string, timeoutMs = 15_000) {
  const sourceId = Number(stationId.slice(3));
  const text = await fetchText(`${API}/GetDadosPosto?id=${sourceId}&f=json`, { timeoutMs, attempts: 1 });
  const body = JSON.parse(text) as { resultado?: { HorarioPosto?: PortugalSchedule } | null };
  if (!body.resultado) throw new Error(`DGEG: no detail for ${stationId}`);
  return parsePortugalSchedule(body.resultado.HorarioPosto);
}
