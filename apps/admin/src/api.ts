// The console's data layer: the generated client over the same-origin API (/api/v1 through nginx or the Vite proxy),
// TanStack Query hooks, and helpers for error messages. Staff sessions use their own cookies on the admin origin.
import { useQuery, useQueryClient, type QueryKey, type UseQueryOptions } from '@tanstack/react-query';
import { ApiError, createApiClient, createHttpTransport, NetworkError, type OperationId } from '@grovyn/api-client';

export const client = createApiClient(createHttpTransport({ baseUrl: '/api/v1' }));
export { ApiError, NetworkError };

export const newKey = (): string =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : Date.now().toString(36) + Math.random().toString(36).slice(2);

/** One honest sentence for any failure. */
export function errorMessage(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.code === 'RATE_LIMITED')
      return e.retryAfterSeconds
        ? `Too many attempts. Try again in ${Math.ceil(e.retryAfterSeconds / 60)} minute(s).`
        : 'Too many attempts. Please wait a moment and try again.';
    return e.message || 'Something went wrong on our side. Please try again.';
  }
  if (e instanceof NetworkError) return "We couldn't reach Grovyn. Check your connection and try again.";
  return 'Something went wrong. Please try again.';
}
export const isCode = (e: unknown, code: string): boolean => e instanceof ApiError && e.code === code;

export const keys = {
  me: ['staff-me'] as const,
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
export { useQueryClient };

/** ISO timestamp → Date, or null. */
export const at = (v: string | null | undefined): Date | null => (v ? new Date(v) : null);
/** 'YYYY-MM-DD' → a local Date at 09:00 (never shifts a day). */
export const day = (v: string | null | undefined): Date | null =>
  v ? new Date(v.slice(0, 10) + 'T09:00:00') : null;
