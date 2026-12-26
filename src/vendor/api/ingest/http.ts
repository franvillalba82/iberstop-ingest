// Copied by `npm run ingest-public:sync`. Do not edit here.
export interface FetchOptions {
  timeoutMs?: number;
  attempts?: number;
  backoffMs?: number;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Tries every URL in order, then waits and starts over. */
export async function fetchText(
  urls: string | string[],
  { timeoutMs = 30_000, attempts = 3, backoffMs = 2_000 }: FetchOptions = {},
): Promise<string> {
  const errors: string[] = [];
  for (let attempt = 0; attempt < attempts; attempt++) {
    if (attempt > 0) await sleep(backoffMs * 2 ** (attempt - 1));
    for (const url of [urls].flat()) {
      try {
        const response = await fetch(url, {
          headers: { 'User-Agent': 'Mozilla/5.0 (compatible; IberStop/1.0)', Accept: '*/*' },
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (response.ok) return await response.text();
        errors.push(`${new URL(url).host}: HTTP ${response.status}`);
      } catch (error) {
        errors.push(`${new URL(url).host}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }
  throw new Error(`All sources failed (${errors.slice(-4).join('; ')})`);
}
