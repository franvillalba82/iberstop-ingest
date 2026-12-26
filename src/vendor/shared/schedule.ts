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

export interface OpeningState {
  open: boolean;
  /** «HH:MM» it closes today, when open and not round the clock. */
  until: string | null;
}

interface Where {
  country: 'ES' | 'PT';
  lng: number;
}

const timeZone = ({ country, lng }: Where) =>
  country === 'PT' ? 'Europe/Lisbon' : lng < -12 ? 'Atlantic/Canary' : 'Europe/Madrid';

/** Day of the week (0 = Monday) and minute of the day at the station. */
function localClock(now: Date, zone: string): { day: number; minute: number } {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: zone,
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const part = (type: string) => parts.find((p) => p.type === type)!.value;
  return {
    day: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(part('weekday')),
    minute: Number(part('hour')) * 60 + Number(part('minute')),
  };
}

interface Range {
  from: number;
  to: number;
  text: string;
}

/** Opening ranges of each day, from Monday. Null for a day the schedule says nothing clear about. */
function weekOf(schedule: string, unlistedIsClosed: boolean): (Range[] | null)[] {
  const week: (Range[] | null | undefined)[] = Array.from({ length: 7 });
  for (const segment of schedule.split(';')) {
    const match = /^\s*([LMXJVSD])(?:\s*-\s*([LMXJVSD]))?\s*:\s*(.+?)\s*$/i.exec(segment);
    if (!match) continue;
    const from = DAYS.indexOf(match[1]!.toUpperCase());
    const to = DAYS.indexOf((match[2] ?? match[1]!).toUpperCase());
    const ranges = rangesOf(match[3]!);
    for (let day = from; day <= to; day++) week[day] = ranges;
  }
  return week.map((day) => (day === undefined ? (unlistedIsClosed ? [] : null) : day));
}

function rangesOf(hours: string): Range[] | null {
  if (/24\s*h/i.test(hours)) return [{ from: 0, to: 1440, text: '' }];
  if (/fechado|encerrado|cerrado/i.test(hours)) return [];
  const ranges: Range[] = [];
  for (const part of hours.split(/\s+[ye]\s+/i)) {
    const match = /^(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})$/.exec(part.trim());
    if (!match) return null;
    const from = Number(match[1]) * 60 + Number(match[2]);
    const to = Number(match[3]) * 60 + Number(match[4]);
    // Ending at or before the start means past midnight.
    ranges.push({ from, to: to <= from ? to + 1440 : to, text: `${match[3]!.padStart(2, '0')}:${match[4]}` });
  }
  return ranges;
}

/** Whether a station is open now. Null when its schedule does not tell; holidays are not known. */
export function openingState(
  station: Where & { schedule: string | null; is24h: boolean | null },
  now = new Date(),
): OpeningState | null {
  if (station.is24h) return { open: true, until: null };
  if (!station.schedule) return null;
  // MITECO leaves out the days a station does not open; DGEG leaves out what it does not know.
  const week = weekOf(station.schedule, station.country === 'ES');
  const { day, minute } = localClock(now, timeZone(station));

  const carried = week[(day + 6) % 7]?.find((r) => r.to > 1440 && minute < r.to - 1440);
  if (carried) return { open: true, until: carried.text };
  const today = week[day];
  if (!today) return null;
  const current = today.find((r) => minute >= r.from && minute < r.to);
  if (!current) return { open: false, until: null };
  return { open: true, until: current.text && current.text !== '00:00' && current.text !== '23:59' ? current.text : null };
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
