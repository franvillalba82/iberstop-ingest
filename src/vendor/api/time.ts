// Copied by `npm run ingest-public:sync`. Do not edit here.
import type { Country } from '../shared/index.ts';

export const TIME_ZONES: Record<Country, string> = { ES: 'Europe/Madrid', PT: 'Europe/Lisbon' };

export function localDay(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

export function addDays(day: string, delta: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + delta);
  return date.toISOString().slice(0, 10);
}

/** "2026-12-22 12:00" in the given zone to an ISO instant. */
export function localToUtc(value: string, timeZone: string): string | null {
  const asUtc = Date.parse(`${value.replace(' ', 'T')}:00Z`);
  if (Number.isNaN(asUtc)) return null;
  const wall = new Intl.DateTimeFormat('sv-SE', { timeZone, dateStyle: 'short', timeStyle: 'medium' }).format(asUtc);
  const offset = Date.parse(`${wall.replace(' ', 'T')}Z`) - asUtc;
  return new Date(asUtc - offset).toISOString();
}
