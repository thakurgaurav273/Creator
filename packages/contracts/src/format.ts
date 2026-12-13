// Date and money formatting identical to the legacy UI (en-IN, whole rupees for display).

export const DAY_MS = 864e5;

/** Whole-day difference between local calendar dates (legacy `dd`). */
export function dayDiff(d: Date, now: Date): number {
  return Math.round((new Date(d.toDateString()).getTime() - new Date(now.toDateString()).getTime()) / DAY_MS);
}
export const addDays = (now: Date, n: number): Date => new Date(now.getTime() + n * DAY_MS);

export const fmtDay = (d: Date | null | undefined): string =>
  d ? d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : '–';
export const fmtDayLong = (d: Date | null | undefined): string =>
  d ? d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '–';
export const fmtMonthYear = (d: Date): string => d.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });

export function relDay(d: Date | null | undefined, now: Date): string {
  if (!d) return '–';
  const x = dayDiff(d, now);
  if (x === 0) return 'Today';
  if (x === 1) return 'Tomorrow';
  if (x === -1) return 'Yesterday';
  return x > 0 ? 'In ' + x + ' days' : -x + ' days ago';
}

export const inr = (n: number | null | undefined): string => '₹' + Math.round(n || 0).toLocaleString('en-IN');
export const num = (n: number): string => Math.round(n).toLocaleString('en-IN');

/** Local YYYY-MM-DD for <input type="date">. */
export const isoDate = (d: Date | null | undefined): string =>
  d ? new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10) : '';
/** Parse a date input value as 09:00 local time (legacy `pD`). */
export const parseDateInput = (v: string | null | undefined): Date | null => (v ? new Date(v + 'T09:00:00') : null);
export const sameMonth = (d: Date | null | undefined, now: Date): boolean =>
  !!d && d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
export const uniqSorted = <T>(arr: readonly T[]): T[] => Array.from(new Set(arr)).sort();
export const sumBy = <T>(arr: readonly T[], f: (x: T) => number): number => arr.reduce((a, x) => a + f(x), 0);
