// HTTP transport for the generated client (BUILD_SPEC §13). It builds the URL from the operation, sends JSON with
// credentials, adds the CSRF double-submit header to writes (ADR-012.4), the Idempotency-Key when given, and turns
// every non-2xx answer into an ApiError carrying the API's error code, message and field errors. Frontends never
// call fetch directly.

export interface OperationSpec {
  readonly method: string;
  readonly path: string;
  readonly pathParams: readonly string[];
  readonly binary: boolean;
}

export interface Transport {
  call(op: OperationSpec, args: Record<string, unknown>): Promise<unknown>;
}

/** An error answer from the API: `{ error: { code, message, fields?, details?, requestId } }`. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly fields: Record<string, string> = {},
    readonly details: Record<string, unknown> = {},
    readonly requestId: string | null = null,
    readonly retryAfterSeconds: number | null = null
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** The request never got an answer (offline, timeout, server unreachable). */
export class NetworkError extends Error {
  constructor(message = 'We could not reach Grovyn. Check your connection and try again.') {
    super(message);
    this.name = 'NetworkError';
  }
}

export interface HttpTransportOptions {
  /** e.g. '/api/v1' (same origin through the dev proxy and nginx). */
  baseUrl: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  /** Reads a cookie by name (browser: document.cookie). */
  readCookie?: (name: string) => string | null;
}

const UNSAFE = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const CSRF_COOKIE = 'grovyn_csrf';

const browserCookie = (name: string): string | null => {
  if (typeof document === 'undefined') return null;
  const m = document.cookie.split('; ').find((c) => c.startsWith(name + '='));
  return m ? decodeURIComponent(m.slice(name.length + 1)) : null;
};

export function buildUrl(baseUrl: string, op: OperationSpec, args: Record<string, unknown>): string {
  let path = op.path;
  for (const p of op.pathParams) {
    const v = args[p];
    if (typeof v !== 'string' || !v) throw new Error(`missing path parameter "${p}" for ${op.method} ${op.path}`);
    path = path.replace(`{${p}}`, encodeURIComponent(v));
  }
  const q = args.query as Record<string, unknown> | undefined;
  const qs = new URLSearchParams();
  if (q) for (const [k, v] of Object.entries(q)) if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
  const s = qs.toString();
  return baseUrl.replace(/\/$/, '') + path + (s ? `?${s}` : '');
}

type ErrorBody = {
  error?: {
    code?: string;
    message?: string;
    fields?: Record<string, string>;
    details?: Record<string, unknown>;
    requestId?: string;
  };
} | null;

export function createHttpTransport(o: HttpTransportOptions): Transport {
  const doFetch = o.fetchImpl ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  const readCookie = o.readCookie ?? browserCookie;
  const timeoutMs = o.timeoutMs ?? 20_000;
  const base = o.baseUrl.replace(/\/$/, '');
  let csrf: string | null = null;

  async function send(url: string, init: RequestInit): Promise<Response> {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      return await doFetch(url, { ...init, signal: ctrl.signal, credentials: 'same-origin' });
    } catch {
      throw new NetworkError();
    } finally {
      clearTimeout(timer);
    }
  }

  async function csrfToken(refresh: boolean): Promise<string> {
    if (!refresh) {
      const c = readCookie(CSRF_COOKIE) ?? csrf;
      if (c) return c;
    }
    const r = await send(base + '/auth/csrf', { method: 'GET', headers: { Accept: 'application/json' } });
    const body = (await r.json().catch(() => ({}))) as { csrfToken?: string };
    if (!r.ok || !body.csrfToken) throw new NetworkError('We could not start a secure session. Reload the page and try again.');
    csrf = body.csrfToken;
    return csrf;
  }

  async function toError(r: Response): Promise<ApiError> {
    const e = ((await r.json().catch(() => null)) as ErrorBody)?.error;
    const retry = Number(r.headers.get('Retry-After'));
    return new ApiError(
      r.status,
      e?.code ?? `HTTP_${r.status}`,
      e?.message ?? 'Something went wrong on our side. Please try again.',
      e?.fields ?? {},
      e?.details ?? {},
      e?.requestId ?? null,
      Number.isFinite(retry) && retry > 0 ? retry : null
    );
  }

  return {
    async call(op, args) {
      const url = buildUrl(base, op, args);
      const headers: Record<string, string> = {
        Accept: op.binary ? '*/*' : 'application/json',
        'X-Requested-With': 'grovyn-web',
      };
      const hasBody = args.body !== undefined;
      if (hasBody) headers['Content-Type'] = 'application/json';
      if (typeof args.idempotencyKey === 'string') headers['Idempotency-Key'] = args.idempotencyKey;
      const unsafe = UNSAFE.has(op.method);
      const attempt = async (refresh: boolean) => {
        if (unsafe) headers['X-CSRF-Token'] = await csrfToken(refresh);
        return send(url, { method: op.method, headers, body: hasBody ? JSON.stringify(args.body) : undefined });
      };
      let r = await attempt(false);
      // A stale or missing CSRF cookie gets one fresh token and one retry.
      if (r.status === 403 && unsafe && (await toError(r.clone())).code === 'CSRF_FAILED') r = await attempt(true);
      if (!r.ok) throw await toError(r);
      if (r.status === 204) return undefined;
      if (op.binary) return r.blob();
      return r.json();
    },
  };
}
