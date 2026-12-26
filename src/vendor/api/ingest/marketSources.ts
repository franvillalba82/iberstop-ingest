// Copied by `npm run ingest-public:sync`. Do not edit here.
import { fetchText } from './http.ts';

export type Series = Map<string, number>;

const COMMODITIES = [
  { symbol: 'BRENT', yahoo: 'BZ=F', fred: 'DCOILBRENTEU' },
  { symbol: 'HEATOIL', yahoo: 'HO=F', fred: 'DHOILNYH' },
  { symbol: 'RBOB', yahoo: 'RB=F', fred: 'DGASNYH' },
];

const HISTORY_DAYS = 730;

export function parseYahoo(text: string): Series {
  const result = (
    JSON.parse(text) as {
      chart: {
        result?: {
          meta: { gmtoffset?: number };
          timestamp?: number[];
          indicators: { quote: { close?: (number | null)[] }[] };
        }[];
      };
    }
  ).chart.result?.[0];
  const series: Series = new Map();
  result?.timestamp?.forEach((time, i) => {
    const close = result.indicators.quote[0]?.close?.[i];
    if (close != null && close > 0) {
      series.set(new Date((time + (result.meta.gmtoffset ?? 0)) * 1000).toISOString().slice(0, 10), close);
    }
  });
  return series;
}

export function parseEcb(xml: string): Series {
  const pattern = /time=["'](\d{4}-\d{2}-\d{2})["']>\s*<Cube currency=["']USD["'] rate=["']([\d.]+)["']/g;
  return new Map([...xml.matchAll(pattern)].map((m) => [m[1]!, Number(m[2])]));
}

export function parseFred(csv: string): Series {
  const series: Series = new Map();
  for (const line of csv.split('\n').slice(1)) {
    const [day, value] = line.trim().split(',');
    if (day && value && Number(value) > 0) series.set(day, Number(value));
  }
  return series;
}

async function withFallback(
  primary: () => Promise<Series>,
  fallback: () => Promise<Series>,
  names: [string, string],
): Promise<{ series: Series; source: string; isFallback: boolean }> {
  try {
    const series = await primary();
    if (series.size > 0) return { series, source: names[0], isFallback: false };
  } catch (error) {
    console.warn(`${names[0]} failed`, error);
  }
  const series = await fallback();
  if (series.size === 0) throw new Error(`${names[0]} and ${names[1]} returned no data`);
  return { series, source: names[1], isFallback: true };
}

const yahoo = async (ticker: string, range: string) => {
  const urls = ['query1', 'query2'].map(
    (host) =>
      `https://${host}.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker)}?range=${range}&interval=1d`,
  );
  return parseYahoo(await fetchText(urls, { attempts: 2 }));
};

/** Exchange rate of that day, or the latest earlier one on holidays. */
export function rateOn(fx: Series, sortedDays: string[], day: string): number | null {
  let low = 0;
  let high = sortedDays.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (sortedDays[middle]! <= day) low = middle + 1;
    else high = middle;
  }
  return low === 0 ? null : fx.get(sortedDays[low - 1]!)!;
}

export type MarketRow = [
  day: string,
  symbol: string,
  closeUsd: number,
  closeEur: number | null,
  eurusd: number,
  source: string,
];

export interface MarketQuotes {
  primaryRows: MarketRow[];
  /** From a different instrument: they only fill missing days. */
  fallbackRows: MarketRow[];
  failures: string[];
}

/** `initial` asks for two years instead of the recent weeks. */
export async function fetchMarkets(initial: boolean, now = new Date()): Promise<MarketQuotes> {
  const since = new Date(now.getTime() - HISTORY_DAYS * 86_400_000).toISOString().slice(0, 10);

  const fx = await withFallback(
    async () =>
      parseEcb(
        await fetchText(`https://www.ecb.europa.eu/stats/eurofxref/eurofxref-hist${initial ? '' : '-90d'}.xml`, {
          timeoutMs: 60_000,
        }),
      ),
    () => yahoo('EURUSD=X', initial ? '2y' : '3mo'),
    ['ecb', 'yahoo'],
  );
  const fxDays = [...fx.series.keys()].sort();

  const rows = (symbol: string, series: Series, source: string, isCurrency = false): MarketRow[] =>
    [...series]
      .filter(([day]) => day >= since)
      .flatMap(([day, close]) => {
        const rate = isCurrency ? close : rateOn(fx.series, fxDays, day);
        if (rate === null) return [];
        return [[day, symbol, close, isCurrency ? null : close / rate, rate, source] satisfies MarketRow];
      });

  const primaryRows = fx.isFallback ? [] : rows('EURUSD', fx.series, fx.source, true);
  const fallbackRows = fx.isFallback ? rows('EURUSD', fx.series, fx.source, true) : [];

  const failures: string[] = [];
  for (const commodity of COMMODITIES) {
    try {
      const result = await withFallback(
        () => yahoo(commodity.yahoo, initial ? '2y' : '1mo'),
        async () =>
          parseFred(
            await fetchText(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=${commodity.fred}&cosd=${since}`),
          ),
        ['yahoo', 'fred'],
      );
      (result.isFallback ? fallbackRows : primaryRows).push(...rows(commodity.symbol, result.series, result.source));
    } catch (error) {
      failures.push(`${commodity.symbol}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  return { primaryRows, fallbackRows, failures };
}
