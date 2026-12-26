// Copied by `npm run ingest-public:sync`. Do not edit here.
export const ALERT_LEVELS = ['yellow', 'orange', 'red'] as const;
export type AlertLevel = (typeof ALERT_LEVELS)[number];

export const PHENOMENA = [
  'wind',
  'snow_ice',
  'thunderstorm',
  'fog',
  'heat',
  'cold',
  'coastal',
  'forest_fire',
  'avalanche',
  'rain',
  'flood',
  'other',
] as const;
export type Phenomenon = (typeof PHENOMENA)[number];

/** A warning as published for one zone. */
export interface WeatherAlert {
  id: string;
  country: 'ES' | 'PT';
  level: AlertLevel;
  phenomenon: Phenomenon;
  areaCode: string;
  areaName: string;
  onset: string;
  expires: string;
  description: string | null;
  source: string;
}
