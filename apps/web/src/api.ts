import { ApiError, NetworkError, createApiClient, createHttpTransport, type OperationId } from '@grovyn/api-client';
import { useMutation, useQuery, useQueryClient, type QueryKey, type UseQueryOptions } from '@tanstack/react-query';

// The web app's API access (BUILD_SPEC §13, ADR-010.5): one generated client over the same-origin /api/v1 (the Vite
// dev proxy locally, nginx in deployments), per-resource query keys, and helpers that turn API errors into the
// messages the forms show. Success is only reported after the API answered 2xx.

export const client = createApiClient(createHttpTransport({ baseUrl: '/api/v1' }));

export { ApiError, NetworkError };

/** A fresh Idempotency-Key for one user action (a double click reuses the same key). */
export const newKey = (): string =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `k-${Date.now()}-${Math.random().toString(16).slice(2)}`;

/** The message to show for any failure: the API's own message, or a plain network message. */
export function errorMessage(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.code === 'RATE_LIMITED' && e.retryAfterSeconds)
      return `Too many attempts. Please wait ${Math.ceil(e.retryAfterSeconds / 60)} minute(s) and try again.`;
    return e.message;
  }
  if (e instanceof NetworkError) return e.message;
  return 'Something went wrong. Please try again.';
}

/** Field errors from a 400 (`fields`), keyed by the request field name. */
export const fieldErrors = (e: unknown): Record<string, string> => (e instanceof ApiError ? e.fields : {});

export const isCode = (e: unknown, code: string): boolean => e instanceof ApiError && e.code === code;

/** Query keys: one per resource family, so a write can refresh exactly what it changed. */
export const keys = {
  me: ['me'] as const,
  session: ['session'] as const,
  navCounts: ['nav-counts'] as const,
  of: (op: OperationId, ...parts: unknown[]): QueryKey => [op, ...parts],
};

/** useQuery over one generated operation. */
export function useApi<T>(
  key: QueryKey,
  fn: () => Promise<T>,
  opts: Omit<UseQueryOptions<T, Error>, 'queryKey' | 'queryFn'> = {}
) {
  return useQuery<T, Error>({ queryKey: key, queryFn: fn, ...opts });
}

/**
 * A write that refreshes the given query families after it succeeds. Callers show success only after the promise
 * resolves (no optimistic UI unless it rolls back).
 */
export function useWrite<A, R>(fn: (a: A) => Promise<R>, invalidate: readonly (readonly unknown[])[] = []) {
  const qc = useQueryClient();
  return useMutation<R, Error, A>({
    mutationFn: fn,
    onSuccess: async () => {
      await Promise.all(invalidate.map((k) => qc.invalidateQueries({ queryKey: k })));
    },
  });
}
