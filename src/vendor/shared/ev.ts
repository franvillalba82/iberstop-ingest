// Copied by `npm run ingest-public:sync`. Do not edit here.
import { EV_OPERATORS, OTHER_EV_OPERATOR_ID } from './evOperators.ts';
import type { NearbyPlace } from './nearby.ts';
import type { Country } from './types.ts';

export const CONNECTOR_TYPES = ['ccs2', 'type2', 'chademo', 'schuko', 'other'] as const;
export type ConnectorType = (typeof CONNECTOR_TYPES)[number];

export const CONNECTOR_LABELS = {
  ccs2: 'CCS2',
  type2: 'Tipo 2',
  chademo: 'CHAdeMO',
  schuko: 'Schuko',
  other: 'Otro',
} as const satisfies Record<ConnectorType, string>;

export const EV_FILTER_CONNECTORS = ['ccs2', 'type2', 'chademo'] as const;
export type FilterConnector = (typeof EV_FILTER_CONNECTORS)[number];

export const EV_MIN_KW = [22, 50, 150] as const;
export type EvMinKw = (typeof EV_MIN_KW)[number];

export type EvPointStatus = 'available' | 'occupied' | 'out_of_service' | 'unknown';

export interface EvConnector {
  type: ConnectorType;
  kw: number | null;
}

export interface EvPoint {
  ref: string;
  /** Public EVSE identifier (e.g. `PT*EZC*E...`), when published. */
  evse: string | null;
  connectors: EvConnector[];
}

export interface EvStationSummary {
  id: string;
  country: Country;
  name: string;
  operator: string | null;
  /** Charging network in `ev-operators-catalog.json`; `other` when not listed. */
  operatorId: string;
  address: string | null;
  municipality: string | null;
  lat: number;
  lng: number;
  maxKw: number | null;
  totalPoints: number;
  /** `null` when availability is not published or is too old to trust. */
  availablePoints: number | null;
  statusUpdatedAt: string | null;
  priceKwhMilli: number | null;
  /** What else is charged, or the whole tariff when there is no price per kWh. */
  priceNote: string | null;
  connectorTypes: ConnectorType[];
  /** What there is to eat or shop nearby, for `serviceKinds`. Absent when nothing is known. */
  services?: number;
}

export interface EvStationDetail extends EvStationSummary {
  hours: string | null;
  nearby: NearbyPlace[];
  points: (EvPoint & { status: EvPointStatus })[];
}

export type EvPowerTier = 'slow' | 'fast' | 'ultra';

export function evPowerTier(maxKw: number | null): EvPowerTier {
  if (maxKw === null || maxKw < 50) return 'slow';
  return maxKw < 150 ? 'fast' : 'ultra';
}

const operatorNames = new Map(EV_OPERATORS.map((o) => [o.id, o.name]));

/** Internal identifiers some feeds publish as the name: no spaces, capitals and digits. */
const CODE = /^(?=.*\d)[A-Z0-9_.*-]{6,}$/;

/** What to call a charging site: its own name, or the network and the place when that is a code. */
export function chargerName(site: Pick<EvStationSummary, 'name' | 'operator' | 'operatorId' | 'address' | 'municipality'>): string {
  if (!CODE.test(site.name)) return site.name;
  const network = site.operatorId === OTHER_EV_OPERATOR_ID ? site.operator : (operatorNames.get(site.operatorId) ?? site.operator);
  const parts = [network, site.address ?? site.municipality].filter(Boolean);
  return parts.length ? parts.join(' · ') : site.name;
}
