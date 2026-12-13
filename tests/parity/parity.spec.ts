import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test, type Browser, type Page } from '@playwright/test';
import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';
import { SCREENS, type Screen, type Side } from './screens';

const OUT = resolve(import.meta.dirname, '../../.parity');
const WIDTHS = [360, 390, 430, 1280];
/** Fixed clock so "today", relative dates and greetings are identical on both sides. */
const FIXED = new Date('2026-12-12T10:30:00+05:30');
/** Unintended differences above this share of pixels fail the gate. */
const MAX_RATIO = 0.005;

const BASES: Record<Screen['server'], Record<Side, string>> = {
  web: { legacy: 'http://127.0.0.1:5180', react: 'http://localhost:5183' },
  admin: { legacy: 'http://127.0.0.1:5181', react: 'http://127.0.0.1:5182' },
};

async function shoot(browser: Browser, s: Screen, side: Side, width: number): Promise<Buffer> {
  const ctx = await browser.newContext({
    viewport: { width, height: width < 1024 ? 800 : 900 },
    timezoneId: 'Asia/Kolkata',
    locale: 'en-IN',
    reducedMotion: 'reduce',
    deviceScaleFactor: 1,
  });
  const page: Page = await ctx.newPage();
  await page.clock.setFixedTime(FIXED);
  await page.goto(BASES[s.server][side] + (side === 'legacy' ? s.legacy : s.react));
  // React screens load their data asynchronously; wait until the main content exists.
  await page.waitForFunction(() => {
    const el = document.querySelector('#view, #gate:not([hidden]), #app, main, .ph, #root > *');
    return !!el && (el.textContent ?? '').trim().length > 0;
  });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(300);
  if (s.steps) await s.steps(page, side);
  await page.waitForTimeout(400);
  if (s.hide?.length) await page.addStyleTag({ content: s.hide.join(',') + '{visibility:hidden !important}' });
  // Toasts fade out on their own; hide them so timing never matters.
  await page.addStyleTag({ content: '#toast{visibility:hidden !important} *{caret-color:transparent !important}' });
  // Clicks scroll the page; capture both sides from the top so sticky bars sit in the same place.
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(100);
  const buf = await page.screenshot({ fullPage: true, animations: 'disabled' });
  await ctx.close();
  return buf;
}

function compare(a: Buffer, b: Buffer) {
  const A = PNG.sync.read(a);
  const B = PNG.sync.read(b);
  const w = Math.max(A.width, B.width);
  const h = Math.max(A.height, B.height);
  const pad = (img: PNG) => {
    if (img.width === w && img.height === h) return img;
    const out = new PNG({ width: w, height: h });
    out.data.fill(255);
    PNG.bitblt(img, out, 0, 0, img.width, img.height, 0, 0);
    return out;
  };
  const pa = pad(A);
  const pb = pad(B);
  const diff = new PNG({ width: w, height: h });
  const n = pixelmatch(pa.data, pb.data, diff.data, w, h, { threshold: 0.1 });
  return { ratio: n / (w * h), diff: PNG.sync.write(diff), sizeA: [A.width, A.height], sizeB: [B.width, B.height] };
}

for (const s of SCREENS) {
  for (const width of s.widths ?? WIDTHS) {
    test(`${s.name} @${width}`, async ({ browser }) => {
      const [legacy, react] = await Promise.all([shoot(browser, s, 'legacy', width), shoot(browser, s, 'react', width)]);
      const r = compare(legacy, react);
      const dir = resolve(OUT, String(width));
      mkdirSync(dir, { recursive: true });
      writeFileSync(resolve(dir, s.name + '.legacy.png'), legacy);
      writeFileSync(resolve(dir, s.name + '.react.png'), react);
      writeFileSync(resolve(dir, s.name + '.diff.png'), r.diff);
      const result = {
        screen: s.name,
        width,
        ratio: Number(r.ratio.toFixed(5)),
        legacySize: r.sizeA,
        reactSize: r.sizeB,
        intentional: s.intentional?.reason ?? null,
      };
      writeFileSync(resolve(dir, s.name + '.json'), JSON.stringify(result));
      const max = s.intentional ? s.intentional.maxRatio : MAX_RATIO;
      expect(r.ratio, `${s.name} @${width}: ${(r.ratio * 100).toFixed(2)}% of pixels differ`).toBeLessThanOrEqual(max);
    });
  }
}
