import type { PermKey, RangeKey, RoleKey } from '../types';

export const H = 36e5;
export const DAY = 864e5;

export function fDT(d: Date | null | undefined): string {
  return d
    ? d.toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
    : '–';
}

export function fD(d: Date | null | undefined): string {
  return d ? d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : '–';
}

export function age(d: Date, now: Date): string {
  const h = Math.max(0, (now.getTime() - d.getTime()) / H);
  return h < 1 ? `${Math.round(h * 60)}m` : h < 48 ? `${Math.round(h)}h` : `${Math.round(h / 24)}d`;
}

export function ini(n: string): string {
  return n
    .split(' ')
    .map((x) => x[0] || '')
    .join('')
    .slice(0, 2)
    .toUpperCase();
}

export function W(s: string | null | undefined): string {
  return String(s || '')
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/^./, (c) => c.toUpperCase());
}

export const TONE: Record<string, string> = {
  SUBMITTED: 'if',
  UNDER_REVIEW: 'wn',
  INFO_REQUESTED: 'wn',
  APPROVED: 'ok',
  REJECTED: 'bd',
  RECONSIDERATION: 'wn',
  NEW: 'if',
  REVIEWING: 'wn',
  CONTACTED: '',
  QUALIFIED: '',
  IN_DISCUSSION: 'wn',
  CONVERTED: 'ok',
  CLOSED: 'dash',
  NOT_QUALIFIED: 'dash',
  PUBLISHED: 'ok',
  IN_REVIEW: 'wn',
  DRAFT: '',
  CHANGES_REQUESTED: 'wn',
  UNPUBLISHED: 'dash',
  SENT: 'ok',
  FAILED: 'bd',
  BOUNCED: 'bd',
  COMPLAINED: 'bd',
  SKIPPED: 'dash',
  HEALTHY: 'ok',
  DEGRADED: 'wn',
  CRITICAL: 'bd',
  UNKNOWN: 'dash',
  ACTIVE: 'ok',
  SUSPENDED: 'bd',
  OPEN: 'if',
  IN_PROGRESS: 'wn',
  COMPLETED: 'ok',
  INVESTIGATING: 'wn',
  ACTION_TAKEN: 'ok',
  DISMISSED: 'dash',
  APPEALED: 'wn',
  LOW: '',
  MEDIUM: 'wn',
  HIGH: 'bd',
  CRITICAL_S: 'bd',
  VERIFIED: 'ok',
  NOT_VERIFIED: 'dash',
};

export const ROLES: Record<RoleKey, string> = {
  SUPER_ADMIN: 'Super admin',
  ADMIN: 'Admin',
  REVIEWER: 'Reviewer',
  LEAD_MANAGER: 'Lead manager',
  SUPPORT: 'Support',
};

export const PERM: Record<PermKey, RoleKey[]> = {
  view: ['SUPER_ADMIN', 'ADMIN', 'REVIEWER', 'LEAD_MANAGER', 'SUPPORT'],
  review: ['SUPER_ADMIN', 'ADMIN', 'REVIEWER', 'SUPPORT'],
  decide: ['SUPER_ADMIN', 'ADMIN', 'REVIEWER'],
  leads: ['SUPER_ADMIN', 'ADMIN', 'LEAD_MANAGER', 'SUPPORT'],
  leadsW: ['SUPER_ADMIN', 'ADMIN', 'LEAD_MANAGER'],
  safety: ['SUPER_ADMIN', 'ADMIN', 'REVIEWER'],
  privacy: ['SUPER_ADMIN', 'ADMIN'],
  admin: ['SUPER_ADMIN', 'ADMIN'],
  export: ['SUPER_ADMIN', 'ADMIN'],
  super: ['SUPER_ADMIN'],
};

export function hasPerm(role: RoleKey, perm: PermKey): boolean {
  return PERM[perm].includes(role);
}

export const RANGE: Record<RangeKey, [string, number]> = {
  today: ['Today', 0],
  '7': ['7 days', 7],
  '30': ['30 days', 30],
  all: ['All time', 99999],
};

export function sinceDate(range: RangeKey, now: Date): Date {
  if (range === 'today') {
    const d = new Date(now);
    d.setHours(0, 0, 0, 0);
    return d;
  }
  return new Date(now.getTime() - RANGE[range][1] * DAY);
}

export const LCOLS: [string, string][] = [
  ['NEW', 'New'],
  ['REVIEWING', 'Reviewing'],
  ['CONTACTED', 'Contacted'],
  ['QUALIFIED', 'Qualified'],
  ['IN_DISCUSSION', 'In discussion'],
  ['CONVERTED', 'Converted'],
  ['CLOSED_ALL', 'Closed'],
];
