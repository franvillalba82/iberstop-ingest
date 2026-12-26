// Copied by `npm run ingest-public:sync`. Do not edit here.
import type { Country } from './types.ts';

export const CONNECTOR_TYPES = ['ccs2', 'type2', 'chademo', 'schuko', 'other'] as const;
export type ConnectorType = (typeof CONNECTOR_TYPES)[number];

export const CONNECTOR_LABELS: Record<ConnectorType, string> = {
  ccs2: 'CCS2',
  type2: 'Tipo 2',
  chademo: 'CHAdeMO',
  schuko: 'Schuko',
  other: 'Otro',
};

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
  connectorTypes: ConnectorType[];
}

export interface EvStationDetail extends EvStationSummary {
  hours: string | null;
  priceNote: string | null;
  points: (EvPoint & { status: EvPointStatus })[];
}

export type EvPowerTier = 'slow' | 'fast' | 'ultra';

export function evPowerTier(maxKw: number | null): EvPowerTier {
  if (maxKw === null || maxKw < 50) return 'slow';
  return maxKw < 150 ? 'fast' : 'ultra';
}
