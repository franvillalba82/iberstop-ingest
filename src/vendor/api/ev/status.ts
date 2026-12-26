// Copied by `npm run ingest-public:sync`. Do not edit here.
import type { EvPointStatus } from '../../shared/index.ts';

/** DATEX II (MOBI.E) and OCPI (REVE, in capitals) status words. */
export function pointStatus(word: string | null): EvPointStatus {
  switch (word?.toLowerCase()) {
    case 'available':
      return 'available';
    case 'charging':
    case 'occupied':
    case 'reserved':
    case 'blocked':
      return 'occupied';
    case 'outoforder':
    case 'outofservice':
    case 'inoperative':
    case 'planned':
    case 'removed':
      return 'out_of_service';
    default:
      return 'unknown';
  }
}
