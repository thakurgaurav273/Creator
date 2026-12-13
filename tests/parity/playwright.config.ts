import { defineConfig } from '@playwright/test';

// Screenshot parity: legacy HTML/React originals vs the ported React apps (BUILD_SPEC §0B gate).
// Servers: legacy files (static), the web app on the Vite dev server in demo mode (the demo adapter is dev-only),
// and production builds of the legacy admin and the moved admin.
export default defineConfig({
  testDir: '.',
  testMatch: /.*\.spec\.ts/,
  timeout: 120_000,
  fullyParallel: true,
  workers: 4,
  reporter: [['list'], ['json', { outputFile: '../../.parity/playwright-results.json' }]],
  use: {
    browserName: 'chromium',
    timezoneId: 'Asia/Kolkata',
    locale: 'en-IN',
    reducedMotion: 'reduce',
    deviceScaleFactor: 1,
  },
  webServer: [
    { command: 'node serve-static.mjs ../../legacy 5180', port: 5180, reuseExistingServer: true },
    // Own port with --strictPort: if 5183 is taken the run fails instead of testing some other app.
    {
      command: 'pnpm --filter @grovyn/web exec vite --port 5183 --strictPort',
      env: { VITE_DEMO_MODE: 'true' },
      port: 5183,
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command: 'node build-admins.mjs && node serve-static.mjs ../../.parity/admin-legacy 5181 spa',
      port: 5181,
      reuseExistingServer: true,
      timeout: 180_000,
    },
    { command: 'node serve-static.mjs ../../.parity/admin-new 5182 spa', port: 5182, reuseExistingServer: true, timeout: 180_000 },
  ],
});
