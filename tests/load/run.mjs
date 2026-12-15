// Load test (BUILD_SPEC §11, §17): directory search, profile view, login and Today against a running stack.
// No dependencies: Node's fetch with a fixed number of concurrent workers per scenario.
//
//   node tests/load/run.mjs                      # all scenarios, 20 s each, 20 connections
//   LOAD_DURATION=900 LOAD_CONNECTIONS=50 node tests/load/run.mjs directory
//
// Use it against the local compose stack or staging, never production. Results are printed as a table and written to
// .e2e/load-results.json; docs/CAPACITY.md records what was measured and on what machine.
import { mkdirSync, writeFileSync } from 'node:fs';

const WEB = process.env.LOAD_WEB ?? 'http://127.0.0.1:8080';
const DURATION_S = Number(process.env.LOAD_DURATION ?? 20);
const CONNECTIONS = Number(process.env.LOAD_CONNECTIONS ?? 20);
const only = process.argv.slice(2);

const pct = (sorted, p) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))] : 0);

/** Runs `step` from `CONNECTIONS` workers until the time is up; counts statuses and records latencies. */
async function drive(name, step) {
  const lat = [];
  const status = {};
  const end = Date.now() + DURATION_S * 1000;
  await Promise.all(
    Array.from({ length: CONNECTIONS }, async (_, w) => {
      let n = 0;
      while (Date.now() < end) {
        const t0 = performance.now();
        let code;
        try {
          code = await step(w, n++);
        } catch {
          code = 'network';
        }
        lat.push(performance.now() - t0);
        status[code] = (status[code] ?? 0) + 1;
      }
    })
  );
  lat.sort((a, b) => a - b);
  const total = lat.length;
  const ok = Object.entries(status)
    .filter(([c]) => /^2/.test(c))
    .reduce((s, [, v]) => s + v, 0);
  return {
    name,
    requests: total,
    rps: +(total / DURATION_S).toFixed(1),
    p50: +pct(lat, 50).toFixed(1),
    p95: +pct(lat, 95).toFixed(1),
    p99: +pct(lat, 99).toFixed(1),
    errorRate: +(((total - ok) / Math.max(total, 1)) * 100).toFixed(2),
    status,
  };
}

async function hit(path, headers) {
  const res = await fetch(WEB + path, { headers });
  await res.arrayBuffer();
  return res.status;
}

const QUERIES = ['food', 'fitness', 'raipur', 'travel', 'रायपुर', 'khana', 'beauty', 'tech'];

const scenarios = {
  // Public directory search with a query.
  directory: () =>
    drive('directory search', (w, n) => hit('/api/v1/public/creators?q=' + encodeURIComponent(QUERIES[(w + n) % QUERIES.length]))),
  // A public profile by slug: set LOAD_SLUG to a published creator (the first directory result is used when unset).
  profile: async () => {
    let slug = process.env.LOAD_SLUG;
    if (!slug) {
      const list = await (await fetch(WEB + '/api/v1/public/creators')).json();
      slug = list.items?.[0]?.slug;
    }
    if (!slug) return { name: 'profile view', skipped: 'no published creator; set LOAD_SLUG' };
    return drive('profile view', () => hit('/api/v1/public/creators/' + slug));
  },
  // Login with a wrong password: measures the password check without needing accounts. The login limit (429) is part
  // of the design, so the error rate here is mostly 401/429; the figure to read is latency.
  login: () =>
    drive('login (wrong password)', async (w, n) => {
      const csrf = (await (await fetch(WEB + '/api/v1/auth/csrf')).json()).csrfToken;
      const res = await fetch(WEB + '/api/v1/auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'X-CSRF-Token': csrf, Origin: WEB, cookie: 'grovyn_csrf=' + csrf },
        body: JSON.stringify({ email: `load.${w}.${n}@example.com`, password: 'not-the-password-123' }),
      });
      await res.arrayBuffer();
      return res.status;
    }),
  // Today for a signed-in creator: set LOAD_COOKIE to a creator session cookie ("grovyn_session=…").
  today: async () => {
    if (!process.env.LOAD_COOKIE) return { name: 'today', skipped: 'set LOAD_COOKIE to a creator session cookie' };
    return drive('today', () => hit('/api/v1/me/today', { cookie: process.env.LOAD_COOKIE }));
  },
};

const results = [];
for (const [name, run] of Object.entries(scenarios)) {
  if (only.length && !only.includes(name)) continue;
  process.stdout.write(`running ${name} for ${DURATION_S}s with ${CONNECTIONS} connections…\n`);
  results.push(await run());
}
console.table(results.map(({ status, ...r }) => r));
mkdirSync('.e2e', { recursive: true });
writeFileSync('.e2e/load-results.json', JSON.stringify({ at: new Date().toISOString(), WEB, DURATION_S, CONNECTIONS, results }, null, 2));

// Budgets (optional): with LOAD_MAX_P95 (ms) and/or LOAD_MAX_ERROR_RATE (%) set, the run fails when a scenario that ran
// is over them. CI uses this on the public directory as a regression tripwire; it is not a capacity measurement.
const maxP95 = process.env.LOAD_MAX_P95 ? Number(process.env.LOAD_MAX_P95) : null;
const maxErr = process.env.LOAD_MAX_ERROR_RATE ? Number(process.env.LOAD_MAX_ERROR_RATE) : null;
const over = results.flatMap((r) => {
  if (r.skipped) return [];
  const bad = [];
  if (maxP95 !== null && r.p95 > maxP95) bad.push(`${r.name}: p95 ${r.p95} ms is over ${maxP95} ms`);
  if (maxErr !== null && r.errorRate > maxErr) bad.push(`${r.name}: error rate ${r.errorRate}% is over ${maxErr}%`);
  return bad;
});
if (over.length) {
  console.error('Over budget:\n' + over.join('\n'));
  process.exit(1);
}
