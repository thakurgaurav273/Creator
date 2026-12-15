// Writes docs/QUERY_PLANS.md from a database that holds realistic data (BUILD_SPEC §17): the plan of the directory
// search, how often each table is read by index versus sequential scan, and indexes nobody uses.
//   DATABASE_URL=postgres://… pnpm --filter @grovyn/api exec tsx scripts/query-plans.ts [output.md]
// Run it after the load script on a stack with a few thousand creators; on an empty database the planner picks
// sequential scans for everything and the output means nothing. The script only reads.
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import pg from 'pg';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('Set DATABASE_URL.');
const out = resolve(process.argv[2] ?? '../../docs/QUERY_PLANS.md');
const pool = new pg.Pool({ connectionString: url, max: 1 });

const explain = async (sql: string, params: unknown[]) =>
  (await pool.query<{ 'QUERY PLAN': string }>(`EXPLAIN (ANALYZE, BUFFERS, COSTS OFF) ${sql}`, params)).rows
    .map((r) => r['QUERY PLAN'])
    .join('\n');

const count = (await pool.query<{ n: string }>('SELECT count(*) AS n FROM creators')).rows[0]!.n;
const sections: string[] = [
  '# Query plans',
  '',
  `Generated ${new Date().toISOString()} by \`apps/api/scripts/query-plans.ts\` against a database with ${count} creators. Regenerate after schema or query changes; a plan from a small table is not evidence.`,
  '',
];

sections.push('## Directory search (trigram on `search_text`)', '');
for (const q of ['food', 'raipur', 'khana']) {
  const plan = await explain(
    `SELECT id FROM creators WHERE search_text ILIKE '%' || $1 || '%' LIMIT 24`,
    [q]
  );
  sections.push(`Query text \`${q}\`:`, '', '```', plan, '```', '');
}

sections.push('## Reads by table', '', 'A large table with many sequential scans and few index scans needs an index.', '');
sections.push('| Table | Rows (estimate) | Seq scans | Index scans |', '|---|---|---|---|');
for (const r of (
  await pool.query<{ relname: string; n_live_tup: string; seq_scan: string; idx_scan: string | null }>(
    `SELECT relname, n_live_tup, seq_scan, idx_scan FROM pg_stat_user_tables ORDER BY seq_scan DESC LIMIT 25`
  )
).rows)
  sections.push(`| ${r.relname} | ${r.n_live_tup} | ${r.seq_scan} | ${r.idx_scan ?? 0} |`);

sections.push('', '## Indexes never used since statistics were reset', '', 'Primary keys and unique constraints are excluded. Only drop one after checking a full day of real traffic.', '');
const unused = (
  await pool.query<{ relname: string; indexrelname: string; size: string }>(
    `SELECT s.relname, s.indexrelname, pg_size_pretty(pg_relation_size(s.indexrelid)) AS size
       FROM pg_stat_user_indexes s JOIN pg_index i ON i.indexrelid = s.indexrelid
      WHERE s.idx_scan = 0 AND NOT i.indisunique AND NOT i.indisprimary
      ORDER BY pg_relation_size(s.indexrelid) DESC LIMIT 25`
  )
).rows;
sections.push(...(unused.length ? unused.map((u) => `- \`${u.indexrelname}\` on \`${u.relname}\` (${u.size})`) : ['None.']), '');

writeFileSync(out, sections.join('\n'));
console.error('wrote ' + out);
await pool.end();
