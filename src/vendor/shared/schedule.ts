// Copied by `npm run ingest-public:sync`. Do not edit here.
const DAYS = 'LMXJVSD';

/** MITECO format: "L-V: 06:00-22:00; S-D: 24H". */
export function is24hSpain(schedule: string | null): boolean | null {
  if (!schedule) return null;
  const covered = new Set<number>();
  for (const segment of schedule.toUpperCase().split(';')) {
    const match = /^\s*([LMXJVSD])(?:\s*-\s*([LMXJVSD]))?\s*:\s*24H\s*$/.exec(segment);
    if (!match) continue;
    const from = DAYS.indexOf(match[1]!);
    const to = DAYS.indexOf(match[2] ?? match[1]!);
    for (let day = from; day <= to; day++) covered.add(day);
  }
  return covered.size === DAYS.length;
}

export interface PortugalSchedule {
  DiasUteis?: string | null;
  Sabado?: string | null;
  Domingo?: string | null;
}

export function parsePortugalSchedule(raw: PortugalSchedule | null | undefined): {
  schedule: string | null;
  is24h: boolean | null;
} {
  const parts = [
    ['L-V', raw?.DiasUteis],
    ['S', raw?.Sabado],
    ['D', raw?.Domingo],
  ].flatMap(([days, hours]) =>
    hours?.trim() && !/desconhecido/i.test(hours) ? [{ days: days!, hours: hours.trim() }] : [],
  );
  if (parts.length === 0) return { schedule: null, is24h: null };
  const allOpen = parts.every((p) => /24\s*h/i.test(p.hours));
  return {
    schedule: parts.map((p) => `${p.days}: ${p.hours}`).join('; '),
    // With days missing, "open 24h" cannot be confirmed, only ruled out.
    is24h: allOpen ? (parts.length === 3 ? true : null) : false,
  };
}
