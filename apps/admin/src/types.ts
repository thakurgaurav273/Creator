export type RoleKey = 'SUPER_ADMIN' | 'ADMIN' | 'REVIEWER' | 'LEAD_MANAGER' | 'SUPPORT';
export type PermKey =
  | 'view'
  | 'review'
  | 'decide'
  | 'leads'
  | 'leadsW'
  | 'safety'
  | 'privacy'
  | 'admin'
  | 'export'
  | 'super';

export type RouteKey =
  | 'overview'
  | 'review'
  | 'profiles'
  | 'creators'
  | 'leads'
  | 'inbox'
  | 'opportunities'
  | 'safety'
  | 'privacy'
  | 'ops'
  | 'email'
  | 'audit'
  | 'insights'
  | 'team'
  | 'settings';

export type AppStatus = 'SUBMITTED' | 'UNDER_REVIEW' | 'INFO_REQUESTED' | 'APPROVED' | 'REJECTED';
export type CreatorProfileStatus = 'PUBLISHED' | 'IN_REVIEW' | 'DRAFT' | 'CHANGES_REQUESTED' | 'UNPUBLISHED';
export type UserAccountStatus = 'ACTIVE' | 'SUSPENDED';
export type LeadStatus =
  | 'NEW'
  | 'REVIEWING'
  | 'CONTACTED'
  | 'QUALIFIED'
  | 'IN_DISCUSSION'
  | 'CONVERTED'
  | 'CLOSED'
  | 'NOT_QUALIFIED';
export type SafetyStatus = 'OPEN' | 'INVESTIGATING' | 'ACTION_TAKEN' | 'DISMISSED' | 'APPEALED';
export type SafetySeverity = 'LOW' | 'MEDIUM' | 'HIGH';
export type PrivacyStatus = 'OPEN' | 'IN_PROGRESS' | 'COMPLETED';
export type MailStatus = 'SENT' | 'FAILED' | 'BOUNCED' | 'COMPLAINED' | 'SKIPPED';

export interface HistoryItem {
  t: string;
  at: Date;
  by: string;
}

export interface NoteItem {
  t: string;
  at: Date;
  by: string;
}

export interface AppInfoRequest {
  q: string;
  a: string;
  at: Date;
}

export interface ApplicationRecord {
  id: number;
  ref: string;
  name: string;
  email: string;
  cat: string;
  loc: string;
  ig: string;
  link: string;
  intro: string;
  status: AppStatus;
  at: Date;
  verified: boolean;
  assignee: string;
  decided: Date | null;
  dup: boolean;
  rub: Record<number, boolean>;
  notes: NoteItem[];
  hist: HistoryItem[];
  info?: AppInfoRequest;
}

export interface SocialVerification {
  m: string;
  by: string;
  at: Date;
}

export interface CreatorSocial {
  p: string;
  h: string;
  ver: SocialVerification | null;
}

export interface CreatorEdit {
  f: string;
  from: string;
  to: string;
  at: Date;
}

export interface CreatorRecord {
  id: number;
  cid: string;
  name: string;
  slug: string;
  cat: string;
  city: string;
  status: CreatorProfileStatus;
  appId: number | null;
  featured: boolean;
  user: UserAccountStatus;
  emailAt: Date;
  reviewed: { by: string; at: Date } | null;
  publishedAt: Date | null;
  complete: number;
  socials: CreatorSocial[];
  edits: CreatorEdit[];
  headline: string;
  joined: Date;
  notes: NoteItem[];
  hist: HistoryItem[];
}

export interface LeadRecord {
  id: number;
  ref: string;
  biz: string;
  domain: string;
  industry: string;
  cat: string;
  loc: string;
  budget: string;
  cur: string;
  timeline: string;
  source: string;
  contact: string;
  email: string;
  phone: string;
  website: string;
  status: LeadStatus;
  owner: string;
  follow: Date | null;
  at: Date;
  msg: string;
  notes: NoteItem[];
  routed: { c: string; at: Date }[];
  hist: HistoryItem[];
}

export interface SafetyCaseRecord {
  id: number;
  ref: string;
  type: string;
  sev: SafetySeverity;
  subject: string;
  reporter: string;
  owner: string;
  status: SafetyStatus;
  at: Date;
  ev: string[];
  notes: NoteItem[];
  decision: { a: string; r: string; by: string; at: Date } | null;
}

export interface PrivacyRecord {
  id: number;
  ref: string;
  type: 'EXPORT' | 'DELETE' | 'CORRECT';
  email: string;
  at: Date;
  status: PrivacyStatus;
  idCheck: string;
  owner: string;
  hold: string;
  res: string;
}

export interface MailRecord {
  id: number;
  tpl: string;
  v: number;
  to: string;
  status: MailStatus;
  at: Date;
  att: number;
  err: string;
  rec: string;
}

export interface AuditRecord {
  at: Date;
  actor: string;
  action: string;
  cat: string;
  subject: string;
  ip: string;
}

export interface LoginRecord {
  who: string;
  at: Date;
  ok: boolean;
  dev: string;
}

export interface StaffSession {
  dev: string;
  at: Date;
  cur?: boolean;
}

export interface StaffMember {
  id: number;
  name: string;
  email: string;
  roles: RoleKey[];
  mfa: boolean;
  last: Date | null;
  status: 'ACTIVE' | 'SUSPENDED';
  sessions: StaffSession[];
}

export interface CategoryConfig {
  label: string;
  active: boolean;
  subs: string[];
}

export interface LocationConfig {
  name: string;
  active: boolean;
}

export interface PlatformSettings {
  applications: boolean;
  onboarding: boolean;
  waitingRoom: boolean;
  maxSessions: number;
  perMinute: number;
  perHour: number;
  batch: number;
  cooldown: number;
  ageCheck: boolean;
  profileReview: boolean;
}

export type RangeKey = 'today' | '7' | '30' | 'all';
export type RqTabKey = 'NEW' | 'REVIEW' | 'INFO' | 'DONE';
export type CreatorTabKey = 'overview' | 'verification' | 'application' | 'history' | 'notes' | 'privacy';
export type SettingsTabKey = 'cats' | 'locs' | 'rubric' | 'tpl' | 'pipe' | 'guide' | 'rules';

export interface ConsoleState {
  apps: ApplicationRecord[];
  creators: CreatorRecord[];
  leads: LeadRecord[];
  cases: SafetyCaseRecord[];
  privacy: PrivacyRecord[];
  mail: MailRecord[];
  audit: AuditRecord[];
  logins: LoginRecord[];
  staff: StaffMember[];
  rubric: string[];
  reasons: Record<string, string>;
  infoT: string[];
  cats: CategoryConfig[];
  locs: LocationConfig[];
  guidelines: string;
  set: PlatformSettings;
}

export interface DrawerState {
  type: 'creator' | 'lead' | 'case' | 'privacy';
  id: number;
}
