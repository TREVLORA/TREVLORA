/** The part of an axios instance the retry needs. */
interface HttpClientLike {
  interceptors: {
    response: { use(onOk: undefined, onError: (e: any) => unknown): unknown };
  };
  request(config: any): Promise<unknown>;
}

export interface RetryOptions {
  /** Extra tries after the first one when the RPC answers 429. 0 turns retrying off. */
  retries: number;
  /** First wait in ms. It doubles each time, unless the server sends `Retry-After`. */
  baseDelayMs?: number;
  /** Never wait longer than this between tries. */
  maxDelayMs?: number;
  /** For tests. */
  sleep?: (ms: number) => Promise<void>;
}

/** How long to wait before try number `attempt` (1-based): the server's `Retry-After`, else doubling. */
export function backoffMs(attempt: number, retryAfter: string | undefined, base = 500, max = 8_000): number {
  const seconds = retryAfter !== undefined ? Number(retryAfter) : NaN;
  if (Number.isFinite(seconds) && seconds >= 0) return Math.min(seconds * 1000, max);
  return Math.min(base * 2 ** (attempt - 1), max);
}

/**
 * Make an RPC HTTP client try again when the node says "too many requests" (429). Only 429 is
 * retried: it means the request was not processed, so repeating it, even a transaction submission,
 * cannot do anything twice. Timeouts and 5xx are not retried here, because for a submission they
 * leave it unknown whether it landed.
 */
export function retryOnRateLimit(http: HttpClientLike, opts: RetryOptions): void {
  if (opts.retries <= 0) return;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  http.interceptors.response.use(undefined, async (error: any) => {
    const config = error?.config;
    if (!config || error?.response?.status !== 429) throw error;
    const attempt = (config.__rateLimitTries ?? 0) + 1;
    if (attempt > opts.retries) throw error;
    config.__rateLimitTries = attempt;
    await sleep(backoffMs(attempt, error.response.headers?.["retry-after"], opts.baseDelayMs, opts.maxDelayMs));
    return http.request(config);
  });
}
