import type { AppStatus, LeadStatus, PermKey, RangeKey, RoleKey, RqTabKey } from '../types';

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

export const GROUPS: Record<RqTabKey, AppStatus[]> = {
  NEW: ['SUBMITTED'],
  REVIEW: ['UNDER_REVIEW'],
  INFO: ['INFO_REQUESTED'],
  DONE: ['APPROVED', 'REJECTED'],
};

export const NEXT_APP: Record<AppStatus, string[]> = {
  SUBMITTED: ['UNDER_REVIEW', 'APPROVED', 'INFO_REQUESTED', 'REJECTED'],
  UNDER_REVIEW: ['APPROVED', 'INFO_REQUESTED', 'REJECTED'],
  INFO_REQUESTED: ['UNDER_REVIEW', 'REJECTED'],
  REJECTED: ['UNDER_REVIEW (reconsideration)'],
  APPROVED: [],
};

export const LCOLS: [string, string][] = [
  ['NEW', 'New'],
  ['REVIEWING', 'Reviewing'],
  ['CONTACTED', 'Contacted'],
  ['QUALIFIED', 'Qualified'],
  ['IN_DISCUSSION', 'In discussion'],
  ['CONVERTED', 'Converted'],
  ['CLOSED_ALL', 'Closed'],
];

export const LNEXT: Record<LeadStatus, LeadStatus[]> = {
  NEW: ['REVIEWING', 'CONTACTED', 'NOT_QUALIFIED', 'CLOSED'],
  REVIEWING: ['CONTACTED', 'NOT_QUALIFIED', 'CLOSED'],
  CONTACTED: ['QUALIFIED', 'IN_DISCUSSION', 'NOT_QUALIFIED', 'CLOSED'],
  QUALIFIED: ['IN_DISCUSSION', 'CONVERTED', 'CLOSED'],
  IN_DISCUSSION: ['CONVERTED', 'CLOSED', 'NOT_QUALIFIED'],
  CONVERTED: ['REVIEWING'],
  CLOSED: ['REVIEWING'],
  NOT_QUALIFIED: ['REVIEWING'],
};

export const TERM: LeadStatus[] = ['CONVERTED', 'CLOSED', 'NOT_QUALIFIED'];

export const TPL: [string, number][] = [
  ['application_received', 4],
  ['application_approved', 3],
  ['info_requested', 2],
  ['application_rejected', 3],
  ['brand_enquiry_received', 2],
  ['enquiry_routed_to_creator', 1],
  ['profile_published', 2],
  ['password_reset', 1],
  ['internal_new_application', 1],
];

export const CATS = [
  'Food and Culinary',
  'Travel and Tourism',
  'Photography',
  'Film and Production',
  'Fashion and Style',
  'Music',
  'Art and Illustration',
  'Comedy and Entertainment',
  'Education',
  'Technology',
  'Fitness and Wellness',
  'Lifestyle',
  'Culture and Community',
  'Beauty',
  'Gaming',
  'Business',
  'Videography',
  'Other Creative Fields',
];
