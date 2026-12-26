// Copied by `npm run ingest-public:sync`. Do not edit here.
import type { AlertLevel, Phenomenon, WeatherAlert } from '../../shared/index.ts';

/** Official warnings of AEMET and IPMA, as MeteoAlarm publishes them. */
export const METEOALARM_FEEDS = {
  ES: 'https://feeds.meteoalarm.org/api/v1/warnings/feeds-spain',
  PT: 'https://feeds.meteoalarm.org/api/v1/warnings/feeds-portugal',
} as const;

const LEVELS: Record<string, AlertLevel> = { '2': 'yellow', '3': 'orange', '4': 'red' };
const TYPES: Record<string, Phenomenon> = {
  '1': 'wind',
  '2': 'snow_ice',
  '3': 'thunderstorm',
  '4': 'fog',
  '5': 'heat',
  '6': 'cold',
  '7': 'coastal',
  '8': 'forest_fire',
  '9': 'avalanche',
  '10': 'rain',
  '12': 'flood',
  '13': 'flood',
};
const LANGUAGE = { ES: 'es', PT: 'pt' } as const;
const SOURCE = { ES: 'AEMET', PT: 'IPMA' } as const;

interface Info {
  language?: string;
  onset?: string;
  effective?: string;
  expires?: string;
  description?: string;
  area?: { areaDesc?: string; geocode?: { valueName?: string; value?: string }[] }[];
  parameter?: { valueName?: string; value?: string }[];
}
interface Warning {
  alert?: { identifier?: string; status?: string; msgType?: string; references?: string; info?: Info[] };
}

/** `"2; yellow; Moderate"` → `"2"`. */
const parameter = (info: Info, name: string) =>
  info.parameter?.find((p) => p.valueName === name)?.value?.split(';')[0]?.trim() ?? '';

const instant = (value: string | undefined) => {
  const time = Date.parse(value ?? '');
  return Number.isNaN(time) ? null : new Date(time).toISOString();
};

/**
 * One row per warning and zone, without the green level, what has already ended and what a
 * later message replaced or cancelled. Throws when the feed does not look like itself.
 */
export function parseWarnings(body: unknown, country: 'ES' | 'PT', now = Date.now()): WeatherAlert[] {
  const warnings = (body as { warnings?: unknown } | null)?.warnings;
  if (!Array.isArray(warnings)) throw new Error(`MeteoAlarm ${country}: not a warnings feed`);
  const alerts = (warnings as Warning[]).map((w) => w.alert);
  const readable = alerts.filter((a) => a?.identifier && a.info?.length);
  if (readable.length < alerts.length / 2) throw new Error(`MeteoAlarm ${country}: the feed has changed shape`);

  // "sender,identifier,sent" for each message this one takes the place of.
  const replaced = new Set(
    readable.flatMap((a) =>
      a!.msgType === 'Alert' ? [] : (a!.references ?? '').split(/\s+/).map((ref) => ref.split(',')[1] ?? ''),
    ),
  );
  const rows = new Map<string, WeatherAlert>();
  for (const alert of readable) {
    if (alert!.status !== 'Actual' || alert!.msgType === 'Cancel' || replaced.has(alert!.identifier!)) continue;
    const info = alert!.info!.find((i) => i.language?.startsWith(LANGUAGE[country])) ?? alert!.info![0]!;
    const level = LEVELS[parameter(info, 'awareness_level')];
    const onset = instant(info.onset ?? info.effective);
    const expires = instant(info.expires);
    if (!level || !onset || !expires || Date.parse(expires) <= now) continue;
    for (const area of info.area ?? []) {
      const areaCode = area.geocode?.find((g) => g.valueName === 'EMMA_ID')?.value;
      if (!areaCode) continue;
      const id = `${alert!.identifier}|${areaCode}`;
      rows.set(id, {
        id,
        country,
        level,
        phenomenon: TYPES[parameter(info, 'awareness_type')] ?? 'other',
        areaCode,
        areaName: (area.areaDesc ?? areaCode).slice(0, 120),
        onset,
        expires,
        description: info.description?.trim().slice(0, 400) || null,
        source: SOURCE[country],
      });
    }
  }
  return [...rows.values()];
}
