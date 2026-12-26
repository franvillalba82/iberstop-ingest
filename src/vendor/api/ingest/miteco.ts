// Copied by `npm run ingest-public:sync`. Do not edit here.
import {
  cleanText,
  is24hSpain,
  normalizeBrand,
  parseDecimal,
  parsePriceMilli,
  type FeedStation,
  type Fuel,
  type Margin,
} from '../../shared/index.ts';
import { assertValidShare, RejectedFeed } from './feed.ts';
import { fetchText, type FetchOptions } from './http.ts';

const BASES = [
  'https://sedeaplicaciones.minetur.gob.es/ServiciosRESTCarburantes/PreciosCarburantes',
  'https://energia.serviciosmin.gob.es/ServiciosRESTCarburantes/PreciosCarburantes',
];

const FUEL_FIELDS: Record<Fuel, string[]> = {
  g95: ['Precio Gasolina 95 E5', 'Precio Gasolina 95 E10'],
  g95_plus: ['Precio Gasolina 95 E5 Premium'],
  g98: ['Precio Gasolina 98 E5', 'Precio Gasolina 98 E10'],
  diesel: ['Precio Gasoleo A'],
  diesel_plus: ['Precio Gasoleo Premium'],
  glp: ['Precio Gases licuados del petróleo'],
};

export type MitecoRow = Record<string, string>;

export function parseMiteco(rows: MitecoRow[]): FeedStation[] {
  let located = 0;
  const stations: FeedStation[] = [];
  for (const row of rows) {
    const lat = parseDecimal(row['Latitud']);
    const lng = parseDecimal(row['Longitud (WGS84)']);
    const sourceId = cleanText(row['IDEESS']);
    if (!sourceId || lat === null || lng === null || lat < 27 || lat > 44.5 || lng < -18.5 || lng > 4.5) continue;
    located++;

    const prices: FeedStation['prices'] = {};
    for (const [fuel, fields] of Object.entries(FUEL_FIELDS) as [Fuel, string[]][]) {
      const price = fields.map((field) => parsePriceMilli(row[field])).find((value) => value !== null);
      if (price != null) prices[fuel] = price;
    }
    if (Object.keys(prices).length === 0) continue;

    const label = cleanText(row['Rótulo']) ?? 'Sin rótulo';
    const schedule = cleanText(row['Horario']);
    const margin = cleanText(row['Margen']);
    stations.push({
      id: `es-${sourceId}`,
      country: 'ES',
      brandId: normalizeBrand(label, 'ES'),
      label,
      address: cleanText(row['Dirección']),
      locality: cleanText(row['Localidad']),
      municipality: cleanText(row['Municipio']),
      region: cleanText(row['Provincia']),
      postalCode: cleanText(row['C.P.']),
      lat,
      lng,
      schedule,
      is24h: is24hSpain(schedule),
      margin: margin === 'D' || margin === 'I' || margin === 'N' ? (margin as Margin) : null,
      saleType: cleanText(row['Tipo Venta']) === 'R' ? 'R' : 'P',
      prices,
      sourceUpdatedAt: null,
    });
  }
  assertValidShare(located, rows.length, 'MITECO');
  return stations;
}

/** `day` (YYYY-MM-DD) selects the historical endpoint. */
export async function fetchMiteco(day?: string, options: FetchOptions = {}): Promise<FeedStation[]> {
  const path = day ? `EstacionesTerrestresHist/${day.split('-').reverse().join('-')}` : 'EstacionesTerrestres/';
  const text = await fetchText(
    BASES.map((base) => `${base}/${path}`),
    { timeoutMs: 90_000, ...options },
  );
  const body = JSON.parse(text) as { ResultadoConsulta?: string; ListaEESSPrecio?: MitecoRow[] };
  if (body.ResultadoConsulta !== 'OK' || !body.ListaEESSPrecio) {
    throw new RejectedFeed(`MITECO: unexpected answer (${body.ResultadoConsulta ?? 'no result'})`);
  }
  return parseMiteco(body.ListaEESSPrecio);
}
