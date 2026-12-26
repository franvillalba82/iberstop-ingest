// Copied by `npm run ingest-public:sync`. Do not edit here.
import type { ConnectorType, Country, EvConnector, EvPoint } from '../../../shared/index.ts';
import { child, children, descendants, multilingual, streamElements, textOf, type XmlNode } from './xml.ts';

export interface EvSite {
  id: string;
  country: Country;
  name: string;
  operator: string | null;
  address: string | null;
  municipality: string | null;
  lat: number;
  lng: number;
  hours: string | null;
  points: EvPoint[];
}

export const evSiteId = (country: Country, sourceId: string) => `${country.toLowerCase()}-ev-${sourceId}`;

export function connectorType(datex: string | null): ConnectorType {
  switch (datex) {
    case 'iec62196T2COMBO':
      return 'ccs2';
    case 'iec62196T2':
      return 'type2';
    case 'chademo':
      return 'chademo';
    case 'domesticE':
    case 'domesticF':
      return 'schuko';
    default:
      return 'other';
  }
}

/** DATEX II publishes power in watts. */
function kilowatts(watts: string | null): number | null {
  const value = Number(watts);
  if (!Number.isFinite(value) || value <= 0 || value > 1_500_000) return null;
  return Math.round(value / 100) / 10;
}

function connector(node: XmlNode): EvConnector {
  return { type: connectorType(textOf(child(node, 'connectorType'))), kw: kilowatts(textOf(child(node, 'maxPowerAtSocket'))) };
}

function openingHours(site: XmlNode): string | null {
  const hours = child(site, 'operatingHours');
  if (!hours) return null;
  if (hours.attrs.type?.endsWith('OpenAllHours')) return '24 horas';
  const label = textOf(child(hours, 'label')) ?? multilingual(child(hours, 'label'));
  if (!label) return null;
  return label.match(/\(00:00 - 23:59\)/g)?.length === 7 ? '24 horas' : label;
}

/** Spain writes every address line as "Field: value"; Portugal has a `city` element. */
function addressParts(location: XmlNode): { address: string | null; municipality: string | null } {
  const address = descendants(location, 'address')[0];
  const lines = children(address, 'addressLine')
    .map((line) => multilingual(child(line, 'text')))
    .filter((line): line is string => line !== null);
  const labelled = (label: string) =>
    lines.find((line) => line.startsWith(`${label}:`))?.slice(label.length + 1).trim() || null;
  const city = multilingual(child(address, 'city'));
  return city === null
    ? { address: labelled('Dirección'), municipality: labelled('Municipio') }
    : { address: lines.join(', ') || null, municipality: city };
}

const clip = (text: string | null) => text?.slice(0, 200) ?? null;

export function toSite(node: XmlNode, country: Country): EvSite | null {
  const sourceId = node.attrs.id;
  const location = child(node, 'locationReference');
  // The same pattern as the detail endpoint: any other id could not be opened.
  if (!sourceId || !/^[A-Za-z0-9_.-]{1,64}$/.test(sourceId) || !location) return null;
  const coords = descendants(location, 'coordinatesForDisplay')[0] ?? descendants(location, 'pointCoordinates')[0];
  const lat = Number(textOf(child(coords, 'latitude')));
  const lng = Number(textOf(child(coords, 'longitude')));
  // Iberia plus the Spanish and Portuguese islands.
  if (!(lat > 27 && lat < 44.5 && lng > -32 && lng < 5)) return null;

  const points = descendants(node, 'refillPoint').map((point, index): EvPoint => {
    const evse = textOf(child(point, 'externalIdentifier')) ?? multilingual(child(point, 'name'));
    return {
      ref: point.attrs.id ?? String(index),
      evse: evse?.includes('*') ? evse : null,
      connectors: children(point, 'connector').map(connector),
    };
  });
  if (points.length === 0) return null;

  const operator = clip(multilingual(child(node, 'operator', 'name')));
  const { address, municipality } = addressParts(location);
  return {
    id: evSiteId(country, sourceId),
    country,
    name: clip(multilingual(child(node, 'name'))) ?? operator ?? 'Punto de recarga',
    operator,
    address: clip(address),
    municipality: clip(municipality),
    lat,
    lng,
    hours: clip(openingHours(node)),
    points,
  };
}

/** Tariffs and payment brands are the bulk of the Portuguese catalogue and are not needed here. */
const SKIPPED = new Set(['rates', 'paymentMethod']);

export async function parseSites(chunks: AsyncIterable<Uint8Array | string>, country: Country): Promise<EvSite[]> {
  const sites = new Map<string, EvSite>();
  await streamElements(
    chunks,
    new Set(['energyInfrastructureSite']),
    (node) => {
      const site = toSite(node, country);
      if (site) sites.set(site.id, site);
    },
    SKIPPED,
  );
  return [...sites.values()];
}
