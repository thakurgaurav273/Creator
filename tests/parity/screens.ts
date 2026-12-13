import type { Page } from '@playwright/test';

export type Side = 'legacy' | 'react';
export interface Screen {
  name: string;
  /** URL for each side, relative to its server. */
  legacy: string;
  react: string;
  server: 'web' | 'admin';
  /** Steps run on both sides after load. */
  steps?: (p: Page, side: Side) => Promise<void>;
  /** Elements hidden on both sides before the screenshot (visibility:hidden keeps their size). */
  hide?: string[];
  /** Documented intentional difference: allowed up to `maxRatio`, listed in the report with the reason. */
  intentional?: { reason: string; maxRatio: number };
  /** Desktop-only or mobile-only screens. */
  widths?: number[];
}

const visible = (p: Page, sel: string) => p.locator(sel).locator('visible=true').first();
export const click = async (p: Page, sel: string) => {
  await visible(p, sel).click();
  await p.waitForTimeout(150);
};
const select = async (p: Page, sel: string, value: string) => {
  await p.locator(sel).first().selectOption(value);
  await p.waitForTimeout(200);
};

// Workspace
const ws = (route: string, extra: Partial<Screen> = {}): Screen => ({
  name: 'ws-' + route + (extra.name ? '-' + extra.name : ''),
  legacy: '/workspace.html#' + route,
  react: '/app/' + route,
  server: 'web',
  hide: ['.side-foot'],
  ...extra,
  ...(extra.name ? { name: 'ws-' + route + '-' + extra.name } : {}),
});
const seg = (label: string) => async (p: Page) => click(p, `.seg button:text-is("${label}")`);
const mode = (m: 'fresh' | 'sample') => async (p: Page) => select(p, '#pmode', m);
const acct = (a: string) => async (p: Page) => select(p, '#pacct', a);
/** Client-side navigation inside the workspace (keeps the demo state). */
const nav = (route: string) => async (p: Page) => {
  const w = p.viewportSize()?.width ?? 1280;
  const inTabbar = ['today', 'discover', 'deals', 'money'].includes(route);
  if (w < 1024 && !inTabbar) await click(p, '#mb');
  const scope = w < 1024 && inTabbar ? '#tabbar ' : '';
  await click(p, `${scope}a[href="#${route}"], ${scope}a[href="/app/${route}"]`);
  await p.waitForTimeout(300);
};
const quick = (label: string) => async (p: Page) => {
  await click(p, '#fab');
  await click(p, `.qa-grid button:has-text("${label}")`);
};

/** The quick-add button (#fab) only exists below 1024px in both versions. */
const MOBILE = [360, 390, 430];

const Q19 = 'Q19: the word "verified" is replaced in creator and public copy.';

export const SCREENS: Screen[] = [
  // ---------- Landing ----------
  { name: 'landing', legacy: '/landing.html', react: '/', server: 'web' },
  {
    name: 'landing-apply-1',
    legacy: '/landing.html',
    react: '/',
    server: 'web',
    steps: async (p) => click(p, '.cta-row button:has-text("Apply for your free creator profile")'),
  },
  {
    name: 'landing-apply-errors',
    legacy: '/landing.html',
    react: '/',
    server: 'web',
    steps: async (p) => {
      await click(p, '.cta-row button:has-text("Apply for your free creator profile")');
      await click(p, '#applyNext');
    },
  },
  {
    name: 'landing-apply-2',
    legacy: '/landing.html',
    react: '/',
    server: 'web',
    steps: async (p) => {
      await click(p, '.cta-row button:has-text("Apply for your free creator profile")');
      await p.fill('#a_name', 'Test Creator 001');
      await p.fill('#a_email', 'test001@example.com');
      await p.selectOption('#a_cat', 'Photography');
      await click(p, '#applyNext');
    },
  },
  {
    name: 'landing-apply-not-connected',
    legacy: '/landing.html',
    react: '/',
    server: 'web',
    steps: async (p) => {
      await click(p, '.cta-row button:has-text("Apply for your free creator profile")');
      await p.fill('#a_name', 'Test Creator 001');
      await p.fill('#a_email', 'test001@example.com');
      await p.selectOption('#a_cat', 'Photography');
      await click(p, '#applyNext');
      await p.selectOption('#a_loc', 'Raipur, Chhattisgarh');
      await p.fill('#a_ig', '@test.creator');
      await p.check('#a_age');
      await p.check('#a_consent');
      await click(p, '#applySubmit');
    },
  },
  {
    name: 'landing-brand',
    legacy: '/landing.html',
    react: '/',
    server: 'web',
    steps: async (p) => click(p, '.cta-row button:has-text("I\'m a brand")'),
  },

  // ---------- Workspace: every route ----------
  ...['today', 'deals', 'brands', 'collabs', 'planner', 'opps', 'money', 'automations', 'discover', 'network', 'requests', 'portfolio', 'insights', 'notifications'].map((r) => ws(r)),
  ws('profile', { intentional: { reason: Q19 + ' Preview audience note.', maxRatio: 0.02 } }),
  ws('kit', { intentional: { reason: Q19 + ' Kit audience note.', maxRatio: 0.02 } }),
  ws('settings', { intentional: { reason: 'Q20: Settings › Account gains a "Sign out" card.', maxRatio: 0.2 } }),
  // tabs and variants
  ws('today', { name: 'focus', steps: seg('Today') }),
  ws('today', { name: 'everything', steps: seg('Everything') }),
  ws('deals', { name: 'list', steps: seg('List') }),
  ws('deals', { name: 'all', steps: seg('All') }),
  ws('deals', { name: 'won', steps: seg('Won') }),
  ws('collabs', { name: 'done', steps: seg('Completed') }),
  ws('collabs', { name: 'rights', steps: seg('Usage rights') }),
  ws('planner', { name: 'calendar', steps: seg('Calendar') }),
  ws('money', { name: 'barter', steps: seg('Barter') }),
  ws('money', { name: 'expenses', steps: seg('Expenses') }),
  ws('network', { name: 'requests', steps: seg('Requests 1') }),
  ws('network', { name: 'saved', steps: seg('Saved 2') }),
  ws('network', { name: 'blocked', steps: seg('Blocked') }),
  ws('requests', { name: 'sent', steps: seg('Sent') }),
  ws('profile', { name: 'links', steps: seg('Links') }),
  ws('profile', { name: 'services', steps: seg('Services and rates') }),
  ws('profile', { name: 'audience', steps: seg('Audience') }),
  ws('profile', { name: 'visibility', steps: seg('Visibility and trust'), intentional: { reason: Q19 + ' "What Grovyn has checked" card.', maxRatio: 0.06 } }),
  ws('profile', { name: 'desktop-preview', steps: seg('Desktop'), intentional: { reason: Q19 + ' Preview audience note.', maxRatio: 0.02 } }),
  ws('portfolio', { name: 'featured', steps: seg('Featured 4/6') }),
  ws('insights', { name: '7d', steps: seg('7 days') }),
  ws('insights', { name: '90d', steps: seg('90 days') }),
  ws('settings', { name: 'invoicing', steps: seg('Invoicing and payments') }),
  ws('settings', { name: 'notifications', steps: seg('Notifications') }),
  ws('settings', { name: 'data', steps: seg('Your data') }),
  ws('settings', { name: 'later', steps: seg('Coming next') }),
  ws('discover', {
    name: 'filtered',
    steps: async (p) => {
      await select(p, 'select[aria-label="Any city"]', 'Raipur');
    },
  }),
  // day-one and gate states
  ws('today', { name: 'fresh', steps: mode('fresh') }),
  ws('deals', { name: 'fresh', steps: async (p) => { await mode('fresh')(p); await nav('deals')(p); } }),
  ws('money', { name: 'fresh', steps: async (p) => { await mode('fresh')(p); await nav('money')(p); } }),
  ws('portfolio', { name: 'fresh', steps: async (p) => { await mode('fresh')(p); await nav('portfolio')(p); } }),
  ws('today', { name: 'gate-pending', steps: acct('pending') }),
  ws('today', { name: 'gate-changes', steps: acct('changes') }),
  ws('today', { name: 'gate-rejected', steps: acct('rejected') }),
  // drawers
  ws('deals', { name: 'deal-drawer', steps: async (p) => click(p, '.kc') }),
  ws('brands', { name: 'brand-drawer', steps: async (p) => click(p, 'tr.clk') }),
  ws('collabs', { name: 'collab-brief', steps: async (p) => click(p, '.vrow.clk') }),
  ws('collabs', { name: 'collab-deliverables', steps: async (p) => { await click(p, '.vrow.clk'); await click(p, '.dtabs button:text-is("Deliverables")'); } }),
  ws('collabs', { name: 'collab-terms', steps: async (p) => { await click(p, '.vrow.clk'); await click(p, '.dtabs button:text-is("Rights and terms")'); } }),
  ws('collabs', { name: 'collab-money', steps: async (p) => { await click(p, '.vrow.clk'); await click(p, '.dtabs button:text-is("Money and barter")'); } }),
  ws('discover', { name: 'person-drawer', steps: async (p) => click(p, '.pc button:text-is("View")') }),
  // modals
  ws('today', { name: 'quick-add', steps: async (p) => click(p, '#fab'), widths: MOBILE }),
  ws('today', { name: 'log-enquiry', steps: quick('Log an enquiry'), widths: MOBILE }),
  ws('today', { name: 'task-new', steps: quick('Add a task'), widths: MOBILE }),
  ws('today', { name: 'invoice-new', steps: quick('New invoice'), widths: MOBILE }),
  ws('today', { name: 'plan-new', steps: quick('New content idea'), widths: MOBILE }),
  ws('today', { name: 'share', steps: quick('Share my profile'), widths: MOBILE }),
  ws('today', { name: 'feedback', steps: quick('Send feedback'), widths: MOBILE }),
  ws('today', { name: 'setup-call', steps: async (p) => click(p, '.setup button:text-is("Book")') }),
  ws('deals', { name: 'deal-new', steps: async (p) => click(p, '.ph button:has-text("New deal")') }),
  ws('deals', { name: 'won-modal', steps: async (p) => { await click(p, '.kc'); await click(p, '#drawer button:text-is("Mark as won")'); } }),
  ws('deals', { name: 'lost-modal', steps: async (p) => { await click(p, '.kc'); await click(p, '#drawer button:text-is("Mark as lost")'); } }),
  ws('deals', { name: 'decline-enquiry', steps: async (p) => click(p, '.enq-card button:text-is("Decline")') }),
  ws('deals', { name: 'report-enquiry', steps: async (p) => click(p, '.enq-card button:text-is("Report")') }),
  ws('brands', { name: 'brand-new', steps: async (p) => click(p, '.ph button:has-text("Add a brand")') }),
  ws('money', { name: 'payment', steps: async (p) => click(p, 'td button:text-is("Record payment")') }),
  ws('money', { name: 'reminder', steps: async (p) => click(p, 'td button:text-is("Reminder")') }),
  ws('money', { name: 'invoice-view', steps: async (p) => click(p, 'button[aria-label^="View invoice"]') }),
  ws('money', { name: 'expense', steps: async (p) => { await seg('Expenses')(p); await click(p, '.card button:has-text("Add")'); } }),
  ws('portfolio', { name: 'work-new', steps: async (p) => click(p, '.ph button:has-text("Add work")') }),
  ws('discover', { name: 'connect', steps: async (p) => click(p, '.pc button:text-is("Connect")') }),
  ws('discover', { name: 'collab-request', steps: async (p) => { await click(p, '.pc:has-text("Open to collaborations") button:text-is("View")'); await click(p, '#drawer button:text-is("Request a collaboration")'); } }),
  ws('requests', { name: 'accept', steps: async (p) => click(p, '.card button:text-is("Accept")') }),
  ws('planner', { name: 'plan-edit', steps: async (p) => click(p, '.kc') }),

  // ---------- Directory ----------
  { name: 'dir-list', legacy: '/directory.html#/', react: '/creators', server: 'web' },
  { name: 'dir-filtered', legacy: '/directory.html#/?cat=Food%20and%20Culinary', react: '/creators?cat=Food+and+Culinary', server: 'web' },
  { name: 'dir-search', legacy: '/directory.html#/?q=raipur&sort=name', react: '/creators?q=raipur&sort=name', server: 'web' },
  { name: 'dir-profile', legacy: '/directory.html#/c/aarohi-cooks', react: '/creators/aarohi-cooks', server: 'web', intentional: { reason: Q19 + ' "About this profile" box.', maxRatio: 0.03 } },
  { name: 'dir-profile-other', legacy: '/directory.html#/c/om-films', react: '/creators/om-films', server: 'web', intentional: { reason: Q19 + ' "About this profile" box.', maxRatio: 0.03 } },
  { name: 'dir-not-found', legacy: '/directory.html#/c/nobody', react: '/creators/nobody', server: 'web' },
  { name: 'dir-shortlist-empty', legacy: '/directory.html#/shortlist', react: '/creators/shortlist', server: 'web' },
  {
    name: 'dir-shortlist',
    legacy: '/directory.html#/shortlist',
    react: '/creators/shortlist',
    server: 'web',
    steps: async (p) => {
      await p.evaluate(() => localStorage.setItem('grovyn_shortlist', JSON.stringify(['meera-frames', 'om-films'])));
      await p.reload();
      await p.waitForTimeout(400);
    },
  },
  {
    name: 'dir-share',
    legacy: '/directory.html#/c/aarohi-cooks',
    react: '/creators/aarohi-cooks',
    server: 'web',
    steps: async (p) => click(p, '.actbar button:has-text("Share")'),
    intentional: { reason: Q19 + ' "About this profile" box (behind the modal).', maxRatio: 0.03 },
  },
  {
    name: 'dir-report',
    legacy: '/directory.html#/c/aarohi-cooks',
    react: '/creators/aarohi-cooks',
    server: 'web',
    steps: async (p) => click(p, 'button:has-text("Report this profile")'),
    intentional: { reason: Q19 + ' "About this profile" box (behind the modal).', maxRatio: 0.03 },
  },
  {
    name: 'dir-enquiry',
    legacy: '/directory.html#/c/aarohi-cooks',
    react: '/creators/aarohi-cooks',
    server: 'web',
    steps: async (p) => click(p, '.actbar button:has-text("Send an enquiry")'),
    intentional: { reason: 'Q22: the directory enquiry form has the landing fields (city, industry, creators needed, website, timeline select).', maxRatio: 1 },
  },
  {
    name: 'dir-as-creator',
    legacy: '/directory.html#/c/om-films',
    react: '/creators/om-films',
    server: 'web',
    steps: async (p) => select(p, '#as', 'creator'),
    intentional: { reason: Q19 + ' "About this profile" box.', maxRatio: 0.03 },
  },
  {
    name: 'dir-connect',
    legacy: '/directory.html#/c/om-films',
    react: '/creators/om-films',
    server: 'web',
    steps: async (p) => {
      await select(p, '#as', 'creator');
      await click(p, '.actbar button:text-is("Connect")');
    },
    intentional: { reason: Q19 + ' "About this profile" box (behind the modal).', maxRatio: 0.03 },
  },

  // ---------- Admin (moved, not rewritten) ----------
  ...['overview', 'review', 'profiles', 'creators', 'leads', 'safety', 'privacy', 'ops', 'email', 'audit', 'insights', 'team', 'settings'].map(
    (r): Screen => ({ name: 'admin-' + r, legacy: '/#' + r, react: '/#' + r, server: 'admin' })
  ),
  { name: 'admin-creator-drawer', legacy: '/#creators', react: '/#creators', server: 'admin', steps: async (p) => click(p, 'tbody tr') },
  { name: 'admin-lead-drawer', legacy: '/#leads', react: '/#leads', server: 'admin', steps: async (p) => click(p, '.lc') },
];
