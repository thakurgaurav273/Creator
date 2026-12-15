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

  // Workspace and directory screens were compared on the dev-only demo adapter (P0.5). That adapter is
  // deleted in P8a (every mock source removed); those screens now show real API data and are covered by the
  // Playwright scenarios in tests/e2e and the click-through checklist in docs/PROGRESS.md (ADR-018).

  // ---------- Admin (moved, not rewritten) ----------
  ...['overview', 'review', 'profiles', 'creators', 'leads', 'safety', 'privacy', 'ops', 'email', 'audit', 'insights', 'team', 'settings'].map(
    (r): Screen => ({ name: 'admin-' + r, legacy: '/#' + r, react: '/#' + r, server: 'admin' })
  ),
  { name: 'admin-creator-drawer', legacy: '/#creators', react: '/#creators', server: 'admin', steps: async (p) => click(p, 'tbody tr') },
  { name: 'admin-lead-drawer', legacy: '/#leads', react: '/#leads', server: 'admin', steps: async (p) => click(p, '.lc') },
];
