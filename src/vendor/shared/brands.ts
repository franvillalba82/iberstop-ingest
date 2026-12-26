// Copied by `npm run ingest-public:sync`. Do not edit here.
import catalog from './data/brands-catalog.json' with { type: 'json' };
import type { Country } from './types.ts';

export type BrandTier = 'major' | 'low_cost' | 'hypermarket' | 'regional';

export interface Brand {
  id: string;
  name: string;
  group: string;
  countries: Country[];
  tier: BrandTier;
  color: string;
  priority: number;
  match_patterns: string[];
}

export const INDEPENDENT_BRAND_ID = 'independent';

export const BRANDS = catalog.brands as Brand[];

const MATCHERS = [...BRANDS]
  .sort((a, b) => b.priority - a.priority)
  .map((brand) => ({ brand, patterns: brand.match_patterns.map((p) => new RegExp(p)) }));

/** Uppercase, no accents, punctuation collapsed to spaces. */
export function normalizeLabel(label: string): string {
  return label
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toUpperCase()
    .replace(/&/g, ' AND ')
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim()
    .replace(/\bB P\b/g, 'BP');
}

export function normalizeBrand(rawLabel: string, country: Country): string {
  const label = normalizeLabel(rawLabel);
  const match = MATCHERS.find(
    ({ brand, patterns }) => brand.countries.includes(country) && patterns.some((p) => p.test(label)),
  );
  return match?.brand.id ?? INDEPENDENT_BRAND_ID;
}
