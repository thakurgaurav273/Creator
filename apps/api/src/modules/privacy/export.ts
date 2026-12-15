import { csvCell } from '@grovyn/contracts';
import { sql, type RawBuilder } from 'kysely';
import type { Db } from '../../db/pool';
import { decrypt, type KeyRing } from '../../lib/crypto';
import type { ZipEntry } from '../../lib/zip';

// "Export everything" (BUILD_SPEC §9, ADR-009.15, ADR-017): every row that belongs to the account, as JSON (exact)
// and CSV (for spreadsheets), in one zip. Encrypted fields are decrypted because this is the person's own data;
// internal hashes, search documents and staff-only review fields are left out. Rows that involve another creator
// (connections, requests, saved, blocks) carry only that creator's id.

type Row = Record<string, unknown>;

/** Column names never exported: hashes, internal search text, staff-only review fields. */
const DROP = new Set([
  'token_hash',
  'ip_hash',
  'reporter_ip_hash',
  'to_hash',
  'search_text',
  'search_keys',
  'search_name',
  'search_stale',
  'share_token_hash',
  'totp_secret_encrypted',
  'totp_pending_secret_encrypted',
  'password_hash',
  'rubric',
  'duplicate_of',
  'assignee_user_id',
  'decided_by',
  'reviewed_by',
  'routed_by',
  'fingerprint',
]);

/** One table's rows for this account; `where` builds the filter from the creator id (c) and user id (u). */
interface Source {
  file: string;
  table: string;
  needsCreator: boolean;
  where: (c: string, u: string) => RawBuilder<boolean>;
}
const byCreator = (table: string, file = table, column = 'creator_id'): Source => ({
  file,
  table,
  needsCreator: true,
  where: (c) => sql<boolean>`${sql.ref(column)} = ${c}::uuid`,
});
const byUser = (table: string, file = table, column = 'user_id'): Source => ({
  file,
  table,
  needsCreator: false,
  where: (_c, u) => sql<boolean>`${sql.ref(column)} = ${u}::uuid`,
});

const SOURCES: Source[] = [
  byUser('users', 'account', 'id'),
  byCreator('creators', 'profile', 'id'),
  byUser('applications'),
  byUser('consents'),
  byUser('sessions'),
  byCreator('creator_subcategories', 'profile_subcategories'),
  byCreator('creator_formats', 'profile_formats'),
  byCreator('creator_collab_types', 'profile_collab_types'),
  byCreator('creator_languages', 'profile_languages'),
  byCreator('social_accounts'),
  byCreator('bio_links'),
  byCreator('audience_snapshots'),
  byCreator('services'),
  byCreator('portfolio_items'),
  byCreator('media_assets', 'media_files', 'owner_creator_id'),
  byCreator('media_kits'),
  byCreator('profile_view_daily', 'insights_daily'),
  byCreator('brands'),
  byCreator('brand_contacts'),
  byCreator('deals'),
  byCreator('deal_activities'),
  byCreator('collaborations'),
  byCreator('deliverables'),
  byCreator('deliverable_revisions'),
  byCreator('usage_rights'),
  byCreator('exclusivities'),
  byCreator('barter_items'),
  byCreator('campaign_metrics'),
  byCreator('content_plan_items'),
  byCreator('tasks'),
  byCreator('setup_call_requests'),
  byCreator('creator_payment_details', 'payment_details'),
  byCreator('invoices'),
  {
    file: 'invoice_line_items',
    table: 'invoice_line_items',
    needsCreator: true,
    where: (c) => sql<boolean>`invoice_id IN (SELECT id FROM invoices WHERE creator_id = ${c}::uuid)`,
  },
  byCreator('payments'),
  byCreator('expenses'),
  byCreator('reminders'),
  {
    file: 'connections',
    table: 'connections',
    needsCreator: true,
    where: (c) => sql<boolean>`${c}::uuid IN (requester_id, addressee_id)`,
  },
  {
    file: 'collaboration_requests',
    table: 'collab_requests',
    needsCreator: true,
    where: (c) => sql<boolean>`${c}::uuid IN (requester_id, recipient_id)`,
  },
  byCreator('saved_creators'),
  byCreator('blocks', 'blocks', 'blocker_id'),
  byCreator('brand_enquiry_creators', 'enquiry_inbox'),
  byCreator('opportunity_applications'),
  byUser('notifications'),
  byUser('notification_preferences'),
  byUser('feedback'),
  byUser('feature_interest'),
  byUser('privacy_requests'),
];
/** The files an export contains (tests check the list). */
export const EXPORT_FILES = SOURCES.map((s) => s.file);

function clean(ring: KeyRing, row: Row): Row {
  const out: Row = {};
  for (const [k, v] of Object.entries(row)) {
    if (DROP.has(k) || Buffer.isBuffer(v)) continue;
    if (k.endsWith('_encrypted')) {
      out[k.slice(0, -'_encrypted'.length)] = typeof v === 'string' ? decrypt(ring, v) : null;
      continue;
    }
    out[k] = v instanceof Date ? v.toISOString() : v;
  }
  return out;
}

function toCsv(rows: Row[]): string {
  const cols = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  const cell = (v: unknown) =>
    csvCell(
      v === null || v === undefined
        ? null
        : typeof v === 'object'
          ? JSON.stringify(v)
          : typeof v === 'number'
            ? v
            : String(v as string | boolean | bigint)
    );
  return (
    [cols.map((c) => csvCell(c)).join(','), ...rows.map((r) => cols.map((c) => cell(r[c])).join(','))].join('\r\n') +
    '\r\n'
  );
}

const README = (reference: string, at: string) => `Grovyn data export ${reference}
Created ${at}

json/ has every record exactly as stored, one file per kind of record.
csv/ has the same records for spreadsheets. Long text and lists are kept as JSON inside a cell.
Amounts ending in _paise are in paise (100 paise = Rs 1). Times are UTC (ISO 8601).
Records that involve another creator show only that creator's id.

Questions? Email contact@grovyn.in and mention ${reference}.
`;

export async function buildExport(
  db: Db,
  ring: KeyRing,
  who: { userId: string; creatorId: string | null; reference: string },
  at: Date = new Date()
): Promise<ZipEntry[]> {
  const entries: ZipEntry[] = [{ name: 'README.txt', data: README(who.reference, at.toISOString()) }];
  for (const s of SOURCES) {
    let rows: Row[] = [];
    if (who.creatorId || !s.needsCreator) {
      const filter = s.where(who.creatorId ?? '00000000-0000-0000-0000-000000000000', who.userId);
      rows = (await sql<Row>`SELECT * FROM ${sql.table(s.table)} WHERE ${filter}`.execute(db)).rows.map((r) =>
        clean(ring, r)
      );
    }
    entries.push({ name: `json/${s.file}.json`, data: JSON.stringify(rows, null, 2) + '\n' });
    entries.push({ name: `csv/${s.file}.csv`, data: toCsv(rows) });
  }
  return entries;
}
