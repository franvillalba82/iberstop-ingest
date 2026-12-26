// Copied by `npm run ingest-public:sync`. Do not edit here.
export class RejectedFeed extends Error {}

export function assertValidShare(valid: number, total: number, source: string): void {
  if (total === 0 || valid < total * 0.95) {
    throw new RejectedFeed(`${source}: only ${valid} of ${total} stations are usable`);
  }
}
