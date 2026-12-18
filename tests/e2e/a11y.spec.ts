// Accessibility check (axe-core, WCAG 2.0 and 2.1 A and AA) of every screen: public pages, the creator workspace with
// some records in it, and the staff console. It catches what a machine can (contrast, names, labels, roles); it does
// not replace trying the app with a keyboard and a screen reader.
// One known exception is left out: the brand orange (#ff4a1c) as text or behind white text is below AA contrast.
// Kept by decision (docs/QA_PROCESS.md).
import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { ADMIN, newCreator, signIn, STATE, uid } from './lib';

const found: string[] = [];

async function check(page: Page, name: string) {
  await page.waitForLoadState('networkidle');
  // Entry animations fade text in; measuring mid-fade reports false contrast failures.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.waitForTimeout(400);
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  for (const v of r.violations)
    for (const n of v.nodes.filter((x) => !(x.any[0]?.message ?? '').includes('#ff4a1c')))
      found.push(`${name} | ${v.id} (${v.impact}) | ${n.target.join(' ')} | ${n.any[0]?.message ?? v.help}  ${n.html.slice(0, 90)}`);
}

test.afterAll(() => {
  if (found.length) console.warn(found.join('\n'));
});

test('public pages and the creator workspace', async ({ page }) => {
  const c = await newCreator('Access Creator ' + uid(), { publish: true });
  await c.client.post('/api/v1/me/tasks', { title: 'Buy a light' });
  await c.client.post('/api/v1/me/services', { name: 'Reel', rateVisibility: 'PUBLIC_RANGE' });
  await c.client.post('/api/v1/me/expenses', { description: 'Tripod', amountPaise: 90000 });
  for (const path of ['/', '/creators', '/creators/' + c.slug, '/creators/shortlist', '/login', '/forgot-password', '/apply/status']) {
    await page.goto(path);
    await check(page, path);
  }
  await signIn(page, c.email);
  const routes = 'today deals brands collabs planner opps money automations discover network requests profile portfolio kit insights notifications settings';
  for (const route of routes.split(' ')) {
    await page.goto('/app/' + route);
    await check(page, '/app/' + route);
  }
});

test('the staff console', async ({ browser }) => {
  const { storageState } = JSON.parse(readFileSync(STATE, 'utf8')) as { storageState: string };
  const page = await (await browser.newContext({ storageState })).newPage();
  const routes = 'overview review profiles creators leads inbox opportunities safety privacy ops email audit insights team settings';
  for (const route of routes.split(' ')) {
    await page.goto(ADMIN + '/#' + route);
    await check(page, 'console #' + route);
  }
});

test.afterAll(() => expect(found, `${found.length} accessibility problems, listed above`).toEqual([]));
