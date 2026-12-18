import { defineConfig } from '@playwright/test';
import { WEB } from './lib';

// BUILD_SPEC §12 end-to-end scenarios 1–5 (and 6–9: console, recovery, safety and record fixes), against the running compose stack (`docker compose up -d --build --wait`):
// the web app on :8080, the admin API through :8082, Mailpit on :8025 for email links. Creators and brands act in
// the browser; staff steps call the admin API (the admin console is wired in P8b). One worker: the scenarios share
// one staff session and the rate limits of one IP address.
export default defineConfig({
  testDir: '.',
  testMatch: /(scenario\d|a11y)\.spec\.ts/,
  globalSetup: './setup.ts',
  timeout: 240_000,
  expect: { timeout: 15_000 },
  workers: 1,
  fullyParallel: false,
  retries: 0,
  reporter: [['list'], ['html', { open: 'never', outputFolder: '../../.e2e/report' }]],
  outputDir: '../../.e2e/results',
  use: {
    baseURL: WEB,
    browserName: 'chromium',
    timezoneId: 'Asia/Kolkata',
    locale: 'en-IN',
    viewport: { width: 1280, height: 900 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
});
