// Workspace data shapes (FRONTEND_CONTRACT §2.4) and the pure derived functions of the legacy UI (§2.7).
// Money here is whole rupees as in the legacy UI. The API (P5) stores paise; these functions are kept for the
// parity tests required by BUILD_SPEC §12 and are replaced on screens by server values in P8a.
import type {
  ActivityType,
  Availability,
  CollabRequestBudget,
  CollabRequestType,
  CollabStatus,
  ContactChannel,
  ContentPlatform,
  ContractStatus,
  DeliverableStatus,
  NotificationType,
  PaymentMode,
  PlanStage,
  Relationship,
  Source,
  Stage,
  SystemActivityType,
  VisibilityLabel,
  WorkKind,
} from './enums';
import { ACTIVE_STAGES, NETWORK_TASK_KINDS } from './enums';
import { addDays, dayDiff, DAY_MS, fmtDay, inr, relDay, sameMonth, sumBy } from './format';

export type Id = number;
/** Gate state of the signed-in user. pending/changes/rejected are the legacy screens; waiting, onboarding and
 * review are the screens added for Q20 (waiting room, profile setup with publication consent, first review). */
export type AccountState = 'live' | 'pending' | 'changes' | 'rejected' | 'waiting' | 'onboarding' | 'review';

export interface Me {
  display: string;
  name: string;
  initials: string;
  email: string;
  slug: string;
  category: string;
  city: string;
  state: string;
  headline: string;
  about: string;
  languages: string[];
  formats: string[];
  openTo: string[];
  availability: Availability;
  showRates: boolean;
  madeWith: boolean;
  emailConfirmed: Date;
  reviewed: Date;
  published: Date;
  founding: boolean;
  foundedAt: Date;
}
export interface Social {
  p: string;
  h: string;
  pub: boolean;
}
export interface BioLink {
  id: Id;
  t: string;
  u: string;
  on: boolean;
}
export interface Service {
  id: Id;
  n: string;
  d: string;
  from: number;
}
export interface Audience {
  src: string;
  at: Date;
  rows: [string, string][];
}
export interface Work {
  id: Id;
  kind: WorkKind;
  title: string;
  views?: number | null;
  rec?: Date | null;
  feat: boolean;
  cs: boolean;
  c: string;
  collab?: Id;
}
export interface Contact {
  n: string;
  ch: ContactChannel | string;
  v: string;
}
export interface Brand {
  id: Id;
  name: string;
  industry: string;
  city: string;
  source: Source;
  rel: Relationship;
  notes: string;
  contacts: Contact[];
}
export interface NamedLink {
  n: string;
  u: string;
}
export interface Deal {
  id: Id;
  b: Id;
  title: string;
  stage: Stage;
  value: number;
  services: string;
  created: Date;
  last: Date | null;
  next: Date | null;
  notes: string;
  links: NamedLink[];
  collab?: Id;
  lost?: string;
}
export interface DealLog {
  b: Id;
  d: Id;
  type: ActivityType | SystemActivityType;
  t: string;
  at: Date;
}
export type InboxStatus = 'New' | 'Accepted' | 'Declined' | 'Reported';
export interface InboxEnquiry {
  id: Id;
  brand: string;
  industry: string;
  city: string;
  ask: string;
  budget: string;
  when: string;
  at: Date;
  status: InboxStatus;
  contact: Contact | null;
}
export interface Deliverable {
  id: Id;
  t: string;
  qty: number;
  pl: ContentPlatform;
  due: Date | null;
  pub: Date | null;
  st: DeliverableStatus;
  rev: number;
  rmax: number;
  link: string;
  notes: { t: string; at: Date }[];
}
export interface UsageRights {
  scope: string;
  start: Date;
  months: number;
  excl: string;
  exclUntil: Date | null;
}
export interface Barter {
  item: string;
  value: number;
  received: boolean;
  at: Date | null;
}
export interface Collab {
  id: Id;
  b: Id | null;
  p: Id | null;
  deal: Id | null;
  title: string;
  value: number;
  status: CollabStatus;
  brief: string;
  refs: NamedLink[];
  dels: Deliverable[];
  contract: { st: ContractStatus; link: string };
  usage: UsageRights;
  terms: { adv: number; days: number };
  report: { d: string; m: string; v: number; at: Date }[];
  barter: Barter | null;
}
export interface Payment {
  a: number;
  at: Date;
  mode: PaymentMode;
}
export interface Invoice {
  id: Id;
  no: string;
  c: Id | null;
  b: Id | null;
  client?: string;
  desc: string;
  amt: number;
  gst: number;
  tds: number;
  issued: Date;
  due: Date;
  pays: Payment[];
  rem: { at: Date; ch: 'Copied' }[];
}
export interface Expense {
  id: Id;
  d: Date;
  t: string;
  a: number;
  c: Id | null;
}
export interface ManualTask {
  id: Id;
  t: string;
  due: Date | null;
  done: boolean;
}
export interface PlanItem {
  id: Id;
  t: string;
  st: PlanStage;
  pl: ContentPlatform;
  date: Date | null;
  cap: string;
  ref: string;
  c: Id | null;
  inPortfolio?: boolean;
}
export interface Person {
  id: Id;
  slug: string;
  name: string;
  ini: string;
  cat: string;
  city: string;
  state: string;
  langs: string[];
  plat: string[];
  formats: string[];
  open: boolean;
  headline: string;
  c: string;
  joined: Date;
}
export interface ConnectionRequestIn {
  id: Id;
  from: Id;
  at: Date;
  note: string;
}
export interface ConnectionRequestOut {
  id: Id;
  to: Id;
  at: Date;
  note: string;
}
export interface Connections {
  connected: Id[];
  incoming: ConnectionRequestIn[];
  outgoing: ConnectionRequestOut[];
  saved: Id[];
  blocked: Id[];
}
export type CollabRequestStatus = 'Pending' | 'Accepted' | 'Declined' | 'Cancelled';
export interface CollabRequest {
  id: Id;
  dir: 'in' | 'out';
  who: Id;
  type: CollabRequestType;
  idea: string;
  when: string;
  budget: CollabRequestBudget;
  status: CollabRequestStatus;
  at: Date;
  collab?: Id;
}
export interface Notification {
  id: Id;
  t: string;
  b: string;
  at: Date;
  read: boolean;
  to: string;
}
export interface FeedbackItem {
  k: string;
  m: string;
  ok: boolean;
  page: string;
  at: Date;
}
export interface PaymentDetails {
  upi: string;
  holder: string;
  bank: string;
  acct: string;
  ifsc: string;
  pan: string;
  gstin: string;
}
export interface Settings {
  followDays: number;
  payDays: number;
  prefix: string;
  gstReg: boolean;
  pay: PaymentDetails;
}
export interface GateInfo {
  ref: string;
  applied: Date;
  changes: string[];
  reason: string;
  reapply: Date;
}
export interface SetupState {
  shared: boolean;
  call: boolean;
  hidden: boolean;
  celebrated: boolean;
}
/** Tracked profile analytics as returned by the server (GROVYN_TRACKED). Never derived on the client. */
export interface ProfileInsights {
  source: 'GROVYN_TRACKED';
  /** true when the numbers are labelled sample data (dev demo only). */
  sample: boolean;
  dailyViews: number[];
  portfolioViews: Record<7 | 30 | 90, number>;
  shares: Record<7 | 30 | 90, number>;
  enquiryClicks: Record<7 | 30 | 90, number>;
  referrers: [string, number][];
}

export interface WorkspaceData {
  mode: 'sample' | 'fresh';
  acct: AccountState;
  gate: GateInfo;
  me: Me;
  socials: Social[];
  links: BioLink[];
  services: Service[];
  audience: Audience;
  work: Work[];
  brands: Brand[];
  deals: Deal[];
  logs: DealLog[];
  inbox: InboxEnquiry[];
  collabs: Collab[];
  invoices: Invoice[];
  invSeq: number;
  expenses: Expense[];
  tasks: ManualTask[];
  plan: PlanItem[];
  people: Person[];
  conn: Connections;
  creq: CollabRequest[];
  notif: Notification[];
  feedback: FeedbackItem[];
  insights: ProfileInsights;
  setup: SetupState;
  notifyMe: { opps: boolean; automations: boolean };
  set: Settings;
  vis: Record<VisibilityLabel, boolean>;
  /** Legacy tuple order: [email, inApp] (FRONTEND_CONTRACT §2.4). */
  notify: Record<NotificationType, [boolean, boolean]>;
}

/* ---------------- Pure functions (legacy formulas, FRONTEND_CONTRACT §2.7) ---------------- */

export const invoiceTotal = (i: Pick<Invoice, 'amt' | 'gst'>): number => i.amt + Math.round((i.amt * (i.gst || 0)) / 100);
export const invoiceTds = (i: Pick<Invoice, 'amt' | 'tds'>): number => Math.round((i.amt * (i.tds || 0)) / 100);
export const invoiceNet = (i: Invoice): number => invoiceTotal(i) - invoiceTds(i);
export const invoicePaid = (i: Invoice): number => sumBy(i.pays, (p) => p.a);
export const invoiceBalance = (i: Invoice): number => Math.max(0, invoiceNet(i) - invoicePaid(i));
export type InvoiceDisplayStatus = 'Paid' | 'Overdue' | 'Part-paid' | 'Due';
export function invoiceStatus(i: Invoice, now: Date): InvoiceDisplayStatus {
  if (invoiceBalance(i) === 0) return 'Paid';
  if (dayDiff(i.due, now) < 0) return 'Overdue';
  if (invoicePaid(i) > 0) return 'Part-paid';
  return 'Due';
}
export const invoiceTone = (s: InvoiceDisplayStatus): string => ({ Paid: 'ok', Overdue: 'bd', 'Part-paid': 'wn', Due: '' })[s];

/** Legacy usage-rights end: start + months × 30 days. The API uses calendar months (BUILD_SPEC §7). */
export const usageEnd = (u: UsageRights): Date => new Date(u.start.getTime() + u.months * 30 * DAY_MS);
export function usageStatus(u: UsageRights, now: Date): [string, string] {
  const e = usageEnd(u);
  if (now < u.start) return ['Starts ' + fmtDay(u.start), ''];
  if (e < now) return ['Expired', 'dash'];
  if (e.getTime() - now.getTime() < 45 * DAY_MS) return ['Ending soon', 'wn'];
  return ['Active', 'ok'];
}

/** Parse "2 x Reel" deliverable lines (wonModal, WS L922). */
export function parseDeliverableLine(line: string): { title: string; qty: number } {
  const m = line.match(/^(\d+)\s*[x×]\s*(.+)$/i);
  return m && m[1] && m[2] ? { title: m[2], qty: Number(m[1]) } : { title: line, qty: 1 };
}

/** Next invoice number in the legacy format (prefix + 4 digits). Replaced by FY numbering in P5 (Q6). */
export const legacyInvoiceNumber = (prefix: string, seq: number): string =>
  (prefix || 'INV-') + String(seq).padStart(4, '0');

export type TaskAction =
  | { kind: 'enq-accept'; id: Id }
  | { kind: 'enq-decline'; id: Id }
  | { kind: 'log-fu'; id: Id; days: number }
  | { kind: 'deal'; id: Id }
  | { kind: 'collab'; id: Id; tab: 'dels' | 'terms' }
  | { kind: 'inv-new'; collab: Id }
  | { kind: 'plan'; id: Id }
  | { kind: 'inv-pay'; id: Id }
  | { kind: 'inv-rem'; id: Id }
  | { kind: 'conn-accept'; id: Id }
  | { kind: 'conn-decline'; id: Id }
  | { kind: 'go'; route: string };

export interface TodayTask {
  k: string;
  tone: string;
  title: string;
  sub: string;
  due: Date | null;
  manual?: Id;
  actions: TaskAction[];
}

export function createWorkspaceModel(S: WorkspaceData, now: Date) {
  const brand = (id: Id | null | undefined): Brand | undefined => S.brands.find((x) => x.id === id);
  const person = (id: Id | null | undefined): Person | undefined => S.people.find((x) => x.id === id);
  const collab = (id: Id | null | undefined): Collab | undefined => S.collabs.find((x) => x.id === id);
  const deal = (id: Id | null | undefined): Deal | undefined => S.deals.find((x) => x.id === id);
  const invoice = (id: Id | null | undefined): Invoice | undefined => S.invoices.find((x) => x.id === id);
  const brandName = (id: Id | null | undefined): string => brand(id)?.name ?? '';
  const collabName = (c: Collab): string => (c.b ? brandName(c.b) : c.p && person(c.p) ? person(c.p)!.name : 'Creator');
  const invoiceClient = (i: Invoice): string => (i.b ? brandName(i.b) : i.client || 'Client');
  const collabInvoices = (c: Collab): Invoice[] => S.invoices.filter((i) => i.c === c.id);
  const collabInvoiced = (c: Collab): number => sumBy(collabInvoices(c), (i) => i.amt);
  const collabUninvoiced = (c: Collab): number =>
    c.status === 'Cancelled' ? 0 : Math.max(0, c.value - collabInvoiced(c));
  const collabPaid = (c: Collab): number => sumBy(collabInvoices(c), invoicePaid);
  const barterCollabs = (): Collab[] => S.collabs.filter((c) => c.barter);
  const barterReceived = (): number =>
    sumBy(
      barterCollabs().filter((c) => c.barter!.received),
      (c) => c.barter!.value
    );
  const lastContact = (b: Brand): Date | null => {
    const ds = S.logs.filter((l) => l.b === b.id).map((l) => l.at.getTime());
    return ds.length ? new Date(Math.max(...ds)) : null;
  };
  const status = (i: Invoice) => invoiceStatus(i, now);
  const hasMoney = (): boolean => S.invoices.length > 0 || S.deals.some((d) => d.value > 0) || barterCollabs().length > 0;
  const moneyNow = () => ({
    received: sumBy(S.invoices, (i) => sumBy(i.pays.filter((p) => sameMonth(p.at, now)), (p) => p.a)),
    overdue: sumBy(
      S.invoices.filter((i) => status(i) === 'Overdue'),
      invoiceBalance
    ),
    outstanding: sumBy(
      S.invoices.filter((i) => status(i) !== 'Overdue'),
      invoiceBalance
    ),
    expected: sumBy(S.collabs, collabUninvoiced),
  });
  const isConnected = (id: Id) => S.conn.connected.includes(id);
  const isSaved = (id: Id) => S.conn.saved.includes(id);
  const outgoingTo = (id: Id) => S.conn.outgoing.find((r) => r.to === id);
  const incomingFrom = (id: Id) => S.conn.incoming.find((r) => r.from === id);
  const pendingCollabIn = (): number => S.creq.filter((r) => r.dir === 'in' && r.status === 'Pending').length;
  const newEnquiries = (): InboxEnquiry[] => S.inbox.filter((r) => r.status === 'New');
  const isDayOne = (): boolean => S.work.length === 0 && S.deals.length === 0 && S.collabs.length === 0;

  function strength() {
    const m = S.me;
    const c: [string, boolean][] = [
      // Legacy counted "Profile photo" as always done; there is no photo upload yet (Q23). Kept for parity.
      ['Profile photo', true],
      ['Headline', !!m.headline],
      ['About section', m.about.length > 40],
      ['3 or more featured pieces', S.work.filter((w) => w.feat).length >= 3],
      ['Services', S.services.length > 0],
      ['Links for your bio', S.links.some((l) => l.on)],
      ['A case study', S.work.some((w) => w.cs)],
      ['Audience figures with a date', S.audience.rows.length > 0],
    ];
    return { c, p: Math.round((c.filter((x) => x[1]).length / c.length) * 100) };
  }
  function setupItems(): [string, boolean, string, string][] {
    return [
      ['Complete your profile', strength().p === 100, 'profile', 'Finish'],
      ['Feature 3 pieces of your best work', S.work.filter((w) => w.feat).length >= 3, 'portfolio', 'Add work'],
      ['Share your profile link', S.setup.shared, 'share', 'Share'],
      ['Add your first brand or deal', S.deals.length > 0, 'deals', 'Add'],
      ['Book your free setup call', S.setup.call, 'setup-call', 'Book'],
    ];
  }

  function allTasks(): TodayTask[] {
    const t: TodayTask[] = [];
    newEnquiries().forEach((r) =>
      t.push({
        k: 'Brand enquiry',
        tone: 'if',
        title: r.brand + ': ' + r.ask,
        sub: r.city + ' · ' + r.budget + ' · reviewed by Grovyn',
        due: r.at,
        actions: [
          { kind: 'enq-accept', id: r.id },
          { kind: 'enq-decline', id: r.id },
        ],
      })
    );
    S.deals
      .filter((d) => (ACTIVE_STAGES as readonly Stage[]).includes(d.stage) && d.next)
      .forEach((d) =>
        t.push({
          k: 'Follow up',
          tone: 'wn',
          title: brandName(d.b) + ': ' + d.title,
          sub: d.stage + (d.last ? ' · last contact ' + relDay(d.last, now).toLowerCase() : ' · not contacted yet'),
          due: d.next,
          actions: [
            { kind: 'log-fu', id: d.id, days: S.set.followDays },
            { kind: 'deal', id: d.id },
          ],
        })
      );
    S.collabs
      .filter((c) => c.status !== 'Cancelled')
      .forEach((c) => {
        const open: TaskAction = { kind: 'collab', id: c.id, tab: 'dels' };
        c.dels.forEach((x) => {
          if (['To do', 'In progress', 'Changes requested'].includes(x.st) && x.due)
            t.push({
              k: x.st === 'Changes requested' ? 'Revision' : 'Deliverable',
              tone: x.st === 'Changes requested' ? 'wn' : '',
              title: x.t + (x.qty > 1 ? ' ×' + x.qty : ''),
              sub: collabName(c) + ' · ' + c.title,
              due: x.due,
              actions: [open],
            });
          if (x.st === 'Approved' && x.pub)
            t.push({
              k: 'Publish',
              tone: 'if',
              title: x.t,
              sub: collabName(c) + ' · approved, ready to post',
              due: x.pub,
              actions: [open],
            });
          if (x.st === 'Submitted')
            t.push({
              k: 'Waiting',
              tone: '',
              title: x.t,
              sub: collabName(c) + ' · submitted, awaiting approval',
              due: null,
              actions: [open],
            });
        });
        if (c.status === 'Completed' && collabUninvoiced(c) > 0)
          t.push({
            k: 'Invoice',
            tone: 'wn',
            title: 'Invoice ' + collabName(c) + ' for ' + inr(collabUninvoiced(c)),
            sub: c.title + ' is complete',
            due: now,
            actions: [{ kind: 'inv-new', collab: c.id }],
          });
        if (c.usage && usageStatus(c.usage, now)[0] === 'Ending soon')
          t.push({
            k: 'Rights ending',
            tone: '',
            title: collabName(c) + ': ' + c.title,
            sub: 'Usage rights end ' + fmtDay(usageEnd(c.usage)),
            due: new Date(usageEnd(c.usage).getTime() - 30 * DAY_MS),
            actions: [{ kind: 'collab', id: c.id, tab: 'terms' }],
          });
      });
    S.plan
      .filter((p) => p.date && p.st !== 'Published')
      .forEach((p) =>
        t.push({
          k: 'Content',
          tone: '',
          title: p.t,
          sub: p.st + ' · ' + p.pl,
          due: p.date,
          actions: [{ kind: 'plan', id: p.id }],
        })
      );
    S.invoices
      .filter((i) => invoiceBalance(i) > 0)
      .forEach((i) => {
        const od = status(i) === 'Overdue';
        t.push({
          k: od ? 'Payment overdue' : 'Payment due',
          tone: od ? 'bd' : '',
          title: invoiceClient(i) + ' · ' + inr(invoiceBalance(i)),
          sub: 'Invoice ' + i.no,
          due: i.due,
          actions: [
            { kind: 'inv-pay', id: i.id },
            { kind: 'inv-rem', id: i.id },
          ],
        });
      });
    S.conn.incoming.forEach((r) => {
      const p = person(r.from);
      if (!p) return;
      t.push({
        k: 'Connection',
        tone: 'if',
        title: p.name + ' wants to connect',
        sub: r.note ? '"' + r.note + '"' : p.cat + ' · ' + p.city,
        due: r.at,
        actions: [
          { kind: 'conn-accept', id: r.id },
          { kind: 'conn-decline', id: r.id },
        ],
      });
    });
    S.creq
      .filter((r) => r.dir === 'in' && r.status === 'Pending')
      .forEach((r) =>
        t.push({
          k: 'Collab request',
          tone: 'if',
          title: (person(r.who)?.name ?? '') + ': ' + r.type,
          sub: r.idea,
          due: r.at,
          actions: [{ kind: 'go', route: 'requests' }],
        })
      );
    S.tasks
      .filter((x) => !x.done)
      .forEach((x) => t.push({ k: 'Task', tone: '', title: x.t, sub: 'Your task', due: x.due, manual: x.id, actions: [] }));
    return t;
  }
  const isNetworkTask = (x: TodayTask): boolean => (NETWORK_TASK_KINDS as readonly string[]).includes(x.k);
  const dueCount = (): number => allTasks().filter((x) => x.due && dayDiff(x.due, now) <= 0).length;

  return {
    S,
    now,
    brand,
    person,
    collab,
    deal,
    invoice,
    brandName,
    collabName,
    invoiceClient,
    collabInvoices,
    collabInvoiced,
    collabUninvoiced,
    collabPaid,
    barterCollabs,
    barterReceived,
    lastContact,
    status,
    hasMoney,
    moneyNow,
    isConnected,
    isSaved,
    outgoingTo,
    incomingFrom,
    pendingCollabIn,
    newEnquiries,
    isDayOne,
    strength,
    setupItems,
    allTasks,
    isNetworkTask,
    dueCount,
    addDays: (n: number) => addDays(now, n),
  };
}
export type WorkspaceModel = ReturnType<typeof createWorkspaceModel>;
