// Copied by `npm run ingest-public:sync`. Do not edit here.
import { normalizeLabel } from './brands.ts';
import catalog from './data/ev-operators-catalog.json' with { type: 'json' };

export interface EvOperator {
  id: string;
  name: string;
  color: string;
  priority: number;
  match_patterns: string[];
}

export const OTHER_EV_OPERATOR_ID = 'other';

export const EV_OPERATORS: readonly EvOperator[] = catalog.operators;

const MATCHERS = [...EV_OPERATORS]
  .sort((a, b) => b.priority - a.priority)
  .map((operator) => ({ id: operator.id, patterns: operator.match_patterns.map((p) => new RegExp(p)) }));

/** Maps the company name a feed publishes to a charging network. */
export function normalizeEvOperator(rawOperator: string | null): string {
  if (!rawOperator) return OTHER_EV_OPERATOR_ID;
  const label = normalizeLabel(rawOperator);
  return MATCHERS.find(({ patterns }) => patterns.some((p) => p.test(label)))?.id ?? OTHER_EV_OPERATOR_ID;
}
