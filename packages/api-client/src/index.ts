// HTTP transport for the Grovyn API. Typed endpoint functions are generated from the OpenAPI document in P1 and
// added on top of this transport; frontends use this package and never call fetch directly.

export interface ApiErrorBody {
  error: { code: string; message: string; fields?: Record<string, string>; requestId?: string };
}
export interface ApiResponse<T> {
  status: number;
  data: T | ApiErrorBody | Record<string, never>;
}
export interface TransportOptions {
  /** e.g. '/api/v1'. An empty string means the API is not configured yet. */
  baseUrl: string;
  timeoutMs?: number;
}
export class NotConnectedError extends Error {
  constructor() {
    super('The Grovyn API is not connected yet.');
    this.name = 'NotConnectedError';
  }
}

export function isApiError(data: unknown): data is ApiErrorBody {
  return typeof data === 'object' && data !== null && 'error' in data;
}

export function createTransport({ baseUrl, timeoutMs = 15000 }: TransportOptions) {
  const connected = baseUrl.trim() !== '';
  async function request<T>(
    method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE',
    path: string,
    body?: unknown,
    opts: { idempotencyKey?: string } = {}
  ): Promise<ApiResponse<T>> {
    if (!connected) throw new NotConnectedError();
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const headers: Record<string, string> = { Accept: 'application/json', 'X-Requested-With': 'grovyn-web' };
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      if (opts.idempotencyKey) headers['Idempotency-Key'] = opts.idempotencyKey;
      const res = await fetch(baseUrl.replace(/\/$/, '') + path, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: ctrl.signal,
        credentials: 'same-origin',
      });
      let data: T | ApiErrorBody | Record<string, never> = {};
      try {
        data = (await res.json()) as T | ApiErrorBody;
      } catch {
        data = {};
      }
      return { status: res.status, data };
    } finally {
      clearTimeout(timer);
    }
  }
  return { connected, request };
}
export type Transport = ReturnType<typeof createTransport>;
