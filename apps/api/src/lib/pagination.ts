import { fieldError } from './errors';

// Keyset pagination cursors (BUILD_SPEC §8: `?limit=1–100&cursor=` → `{ items, nextCursor }`, §17: keyset only).
// A cursor is the sort key of the last row, as strings (timestamps as Postgres text so microseconds survive),
// base64url-encoded JSON. It is opaque to clients and validated on the way back in.

export const encodeCursor = (values: readonly string[]): string => Buffer.from(JSON.stringify(values)).toString('base64url');

const PATTERNS = {
  uuid: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
  timestamp: /^\d{4}-\d{2}-\d{2}[ T][\d:.]+([+-]\d{2}(:\d{2})?|Z)$/,
  text: /^[\s\S]{0,200}$/,
  date: /^\d{4}-\d{2}-\d{2}$/,
  int: /^-?\d{1,19}$/,
} as const;
export type CursorPart = keyof typeof PATTERNS;

/** Decodes a cursor whose parts must match `shape`, or throws 400 with the field "cursor". */
export function decodeCursor(cursor: string, shape: readonly CursorPart[]): string[] {
  try {
    const v = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as unknown;
    if (
      Array.isArray(v) &&
      v.length === shape.length &&
      v.every((x, i) => typeof x === 'string' && PATTERNS[shape[i] as CursorPart].test(x))
    )
      return v as string[];
  } catch {
    /* fall through */
  }
  throw fieldError('cursor', 'This cursor is not valid.');
}

/** Takes limit + 1 rows; returns the page and the cursor of its last row when there is more. */
export function page<T>(rows: T[], limit: number, keyOf: (row: T) => string[]): { items: T[]; nextCursor: string | null } {
  const items = rows.slice(0, limit);
  const last = items[items.length - 1];
  return { items, nextCursor: rows.length > limit && last ? encodeCursor(keyOf(last)) : null };
}
