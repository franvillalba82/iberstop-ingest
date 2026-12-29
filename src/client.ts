/** Sends batches to the private API. Nothing here ever prints the address or the secret. */
const ATTEMPTS = 4;
const TIMEOUT_MS = 120_000;

export class ApiRefused extends Error {}

export interface Client {
  post<T = unknown>(path: string, body?: unknown): Promise<T>;
  get<T = unknown>(path: string): Promise<T>;
}

export function createClient(env: NodeJS.ProcessEnv = process.env): Client {
  const base = env['INGEST_API_URL']?.replace(/\/+$/, '');
  const secret = env['INGEST_API_SECRET'];
  if (!base || !secret) throw new Error('Set INGEST_API_URL and INGEST_API_SECRET');
  const url = URL.parse(base);
  if (!url) throw new Error('INGEST_API_URL is not an address');
  // The secret never travels in the clear, except to this same machine.
  if (url.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) {
    throw new Error('INGEST_API_URL must use https');
  }

  async function send<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
    let failure = '';
    for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
      if (attempt > 0) await new Promise((done) => setTimeout(done, 3000 * 2 ** (attempt - 1)));
      let response: Response;
      try {
        response = await fetch(`${base}/v1/internal/ingest/${path}`, {
          method,
          headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
          // A redirect could carry the secret somewhere else.
          redirect: 'error',
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
      } catch (error) {
        failure = error instanceof Error ? error.name : 'network error';
        continue;
      }
      const text = await response.text();
      if (response.ok) return (text ? (JSON.parse(text) as { data: T }).data : undefined) as T;
      // Only the code: the logs of a public repository are public.
      const code = /"code":"([a-z_]{1,40})"/.exec(text)?.[1] ?? '';
      failure = `HTTP ${response.status} ${code}`.trim();
      // Every step can be repeated, so a server failure is retried; a refusal is not.
      if (response.status < 500 && response.status !== 429) throw new ApiRefused(`${path}: ${failure}`);
    }
    throw new Error(`${path}: ${failure}`);
  }

  return { post: (path, body) => send('POST', path, body), get: (path) => send('GET', path) };
}
