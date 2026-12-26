// Copied by `npm run ingest-public:sync`. Do not edit here.
const MIN_PRICE_MILLI = 300;
const MAX_PRICE_MILLI = 4000;

/** Accepts "1,459", "1.459" and "1,699 €". */
export function parseDecimal(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string') return null;
  const clean = value.replace(/[€\s]/g, '').replace(',', '.');
  if (!/^-?\d+(\.\d+)?$/.test(clean)) return null;
  return Number(clean);
}

export function parsePriceMilli(value: unknown): number | null {
  const euros = parseDecimal(value);
  if (euros === null) return null;
  const milli = Math.round(euros * 1000);
  return milli >= MIN_PRICE_MILLI && milli <= MAX_PRICE_MILLI ? milli : null;
}

export function cleanText(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const clean = value.replace(/\s+/g, ' ').trim();
  return clean === '' ? null : clean;
}
