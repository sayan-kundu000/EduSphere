import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { Errors } from './errors.js';

export interface AnalyticsCallOptions {
  requestId?: string;
  timeoutMs?: number;
  retries?: number;
}

export async function callAnalyticsService<TReq, TRes>(
  endpoint: string,
  payload: TReq,
  method: 'POST' | 'GET' = 'POST',
  opts: AnalyticsCallOptions = {}
): Promise<TRes> {
  const timeoutMs = opts.timeoutMs ?? 4000;
  const maxRetries = opts.retries ?? 2;
  const url = `${env.ANALYTICS_SERVICE_URL.replace(/\/$/, '')}${endpoint}`;

  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (opts.requestId) headers['X-Request-Id'] = opts.requestId;
      if (env.ANALYTICS_INTERNAL_TOKEN) headers['X-Internal-Token'] = env.ANALYTICS_INTERNAL_TOKEN;

      const res = await fetch(url, {
        method,
        headers,
        body: method === 'POST' ? JSON.stringify(payload) : undefined,
        signal: AbortSignal.timeout(timeoutMs),
      });

      if (!res.ok) {
        const text = await res.text();
        if (res.status >= 400 && res.status < 500) {
          throw Errors.badRequest(`Analytics service rejected request: ${text}`);
        }
        throw new Error(`Analytics service HTTP ${res.status}: ${text}`);
      }

      const json = (await res.json()) as { data: TRes };
      return json.data;
    } catch (err) {
      if (err instanceof Error && err.name === 'AppError') throw err;
      lastError = err;
      logger.warn('analytics_call_retry', {
        endpoint,
        attempt: attempt + 1,
        requestId: opts.requestId,
        error: err instanceof Error ? err.message : String(err),
      });
      if (attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, 150 * (attempt + 1)));
      }
    }
  }

  logger.error('analytics_call_failed', {
    endpoint,
    requestId: opts.requestId,
    error: lastError instanceof Error ? lastError.message : String(lastError),
  });
  throw Errors.serviceUnavailable('Grading and analytics service is temporarily unavailable.');
}
