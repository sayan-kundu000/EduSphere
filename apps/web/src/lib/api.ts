export interface ApiErrorShape {
  error?: {
    code?: string;
    message?: string;
    details?: unknown;
    requestId?: string;
  };
}

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function getApiBase(): string {
  if (typeof window !== 'undefined') {
    return '/api/v1';
  }
  const fallbackOrigin = process.env.VERCEL
    ? 'https://edusphere-api-production-0bab5ff8.up.railway.app'
    : 'http://127.0.0.1:4000';
  const internalOrigin = (process.env.API_INTERNAL_URL || fallbackOrigin).replace(/\/$/, '');
  return process.env.NEXT_PUBLIC_API_URL || `${internalOrigin}/api/v1`;
}

export function getStoredAccessToken(): string | null {
  if (typeof window === 'undefined') return null;
  return window.localStorage.getItem('edusphere_access_token');
}

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getStoredAccessToken();
  const headers = new Headers(init.headers || {});
  if (!(init.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const res = await fetch(`${getApiBase()}${path}`, {
    ...init,
    headers,
  });

  const contentType = res.headers.get('content-type') || '';
  if (!res.ok) {
    if (contentType.includes('application/json')) {
      const payload = (await res.json()) as ApiErrorShape;
      throw new ApiClientError(
        res.status,
        payload.error?.code || 'API_ERROR',
        payload.error?.message || `Request failed (${res.status})`,
        payload.error?.details
      );
    }
    throw new ApiClientError(res.status, 'HTTP_ERROR', `Request failed (${res.status})`);
  }

  if (contentType.includes('application/json')) {
    const json = (await res.json()) as { data: T };
    return json.data;
  }
  return (await res.text()) as unknown as T;
}
