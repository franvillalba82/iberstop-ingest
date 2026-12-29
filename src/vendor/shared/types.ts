// Copied by `npm run ingest-public:sync`. Do not edit here.
export const FUELS = ['g95', 'g95_plus', 'g98', 'diesel', 'diesel_plus', 'glp'] as const;
export type Fuel = (typeof FUELS)[number];

export type Country = 'ES' | 'PT';
export type Margin = 'D' | 'I' | 'N';
export type SaleType = 'P' | 'R';

/** Prices are integers in thousandths of a euro: 1.459 € is 1459. */
export type Prices = Partial<Record<Fuel, number>>;

export interface Station {
  id: string;
  country: Country;
  brandId: string;
  label: string;
  address: string | null;
  locality: string | null;
  municipality: string | null;
  region: string | null;
  postalCode: string | null;
  lat: number;
  lng: number;
  schedule: string | null;
  is24h: boolean | null;
  margin: Margin | null;
  saleType: SaleType;
}

export interface FeedStation extends Station {
  prices: Prices;
  sourceUpdatedAt: string | null;
}

export interface StationSummary {
  id: string;
  brandId: string;
  label: string;
  address: string | null;
  municipality: string | null;
  /** Province or district. */
  region: string | null;
  lat: number;
  lng: number;
  priceMilli: number;
  /** Opening hours as the source writes them. */
  schedule: string | null;
  is24h: boolean | null;
  margin: Margin | null;
  saleType: SaleType;
  /** A charging site lies within 100 m. */
  hasEvCharger: boolean;
  evMaxKw: number | null;
  /** What there is to eat or shop nearby, for `serviceKinds`. Absent when nothing is known. */
  services?: number;
  distanceKm?: number;
}
