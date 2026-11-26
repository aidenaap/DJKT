import { ProviderError } from './types';

export interface HttpClientOptions {
  /** Sent on every request. Must identify the app; never put personal details here. */
  userAgent: string;
  /** Minimum gap between request starts, for sources with a published rate limit. */
  minIntervalMs: number;
  /** Read per request so a settings change applies to the next search. */
  timeoutMs: () => number;
  maxRetries: number;
  fetchImpl?: typeof fetch;
}

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason);
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });

/** Retry-After in seconds, capped so a bad header cannot stall a run. */
const retryAfterMs = (res: Response, fallback: number) => {
  const seconds = Number(res.headers.get('retry-after'));
  return Number.isFinite(seconds) && seconds > 0 ? Math.min(seconds * 1000, 10_000) : fallback;
};

/** JSON GET with request spacing, a per-request timeout and bounded retries. Returns null for 404. */
export function createHttpClient({ userAgent, minIntervalMs, timeoutMs, maxRetries, fetchImpl = fetch }: HttpClientOptions) {
  let nextSlot = 0;

  async function waitForSlot(signal: AbortSignal): Promise<void> {
    const now = Date.now();
    const start = Math.max(now, nextSlot);
    nextSlot = start + minIntervalMs;
    if (start > now) await sleep(start - now, signal);
  }

  return async function getJson<T>(url: string, signal: AbortSignal): Promise<T | null> {
    let lastError = 'The source did not respond.';
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      let backoff = 1000 * 2 ** attempt;
      await waitForSlot(signal);
      try {
        const res = await fetchImpl(url, {
          headers: { 'User-Agent': userAgent, Accept: 'application/json' },
          signal: AbortSignal.any([signal, AbortSignal.timeout(timeoutMs())]),
        });
        if (res.ok) return (await res.json()) as T;
        if (res.status === 404) return null;
        if (res.status !== 429 && res.status < 500) throw new ProviderError(`The source rejected the search (HTTP ${res.status}).`);
        lastError = `The source is busy (HTTP ${res.status}).`;
        backoff = retryAfterMs(res, backoff);
      } catch (error) {
        if (signal.aborted) throw signal.reason;
        if (error instanceof ProviderError) throw error;
        lastError = error instanceof Error && error.name === 'TimeoutError' ? 'The source timed out.' : 'The source could not be reached.';
      }
      if (attempt < maxRetries) await sleep(backoff, signal);
    }
    throw new ProviderError(lastError);
  };
}
