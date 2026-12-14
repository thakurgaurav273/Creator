import { buildSearchDocument, CATEGORY_SEARCH_ALIASES } from '@grovyn/contracts';
import { sql } from 'kysely';
import type { Db } from '../../db/pool';

// Directory search documents (ADR-016). Database triggers mark a creator's document stale when a searchable field
// changes (0009_network.sql); this module rebuilds stale documents. Reads call `ensureFresh` first, so a change is
// searchable on the next read; the `search.refresh` job catches up in the background.
// Only public fields go in: name, link, shown handles, headline, place, category (with Hindi and Hinglish words),
// subcategories, formats, and languages when the creator shows them.

export const SEARCH_REFRESH_JOB = 'search.refresh';
const BATCH = 200;

interface Row {
  id: string;
  display_name: string;
  slug: string;
  headline: string | null;
  city: string | null;
  show_languages: boolean;
  category: string | null;
  district: string | null;
  district_hi: string | null;
  district_aliases: string[] | null;
  state: string | null;
  country: string | null;
  subs: string[] | null;
  formats: string[] | null;
  langs: string[] | null;
  handles: string[] | null;
}

/** Rebuilds up to one batch of stale documents. Rows another transaction is changing are skipped, not waited for. */
async function refreshBatch(db: Db): Promise<number> {
  return db.transaction().execute(async (trx) => {
    const { rows } = await sql<Row>`
      SELECT c.id, c.display_name, c.slug, c.headline, c.city,
             coalesce((c.visibility->>'showLanguages')::boolean, true) AS show_languages,
             cat.label AS category, di.name AS district, di.name_hi AS district_hi, di.aliases AS district_aliases,
             st.name AS state, co.name AS country,
             (SELECT array_agg(s.label) FROM creator_subcategories cs JOIN subcategories s ON s.id = cs.subcategory_id
               WHERE cs.creator_id = c.id) AS subs,
             (SELECT array_agg(f.label) FROM creator_formats cf JOIN formats f ON f.id = cf.format_id
               WHERE cf.creator_id = c.id) AS formats,
             (SELECT array_agg(l.label || ' ' || l.native_label) FROM creator_languages cl
               JOIN languages l ON l.code = cl.language_code WHERE cl.creator_id = c.id) AS langs,
             (SELECT array_agg(a.handle) FROM social_accounts a
               WHERE a.creator_id = c.id AND a.show_on_profile AND a.handle IS NOT NULL) AS handles
      FROM creators c
      LEFT JOIN categories cat ON cat.id = c.primary_category_id
      LEFT JOIN districts di ON di.id = c.district_id
      LEFT JOIN states st ON st.id = c.state_id
      LEFT JOIN countries co ON co.code = c.country_code
      WHERE c.search_stale
      ORDER BY c.id
      LIMIT ${BATCH}
      FOR UPDATE OF c SKIP LOCKED`.execute(trx);
    for (const r of rows) {
      const doc = buildSearchDocument({
        name: [r.display_name, r.slug, ...(r.handles ?? [])],
        other: [
          r.headline,
          r.city,
          r.district,
          r.district_hi,
          ...(r.district_aliases ?? []),
          r.state,
          r.country,
          r.category,
          ...(r.category ? (CATEGORY_SEARCH_ALIASES[r.category] ?? []) : []),
          ...(r.subs ?? []),
          ...(r.formats ?? []),
          ...(r.show_languages ? (r.langs ?? []) : []),
        ],
      });
      await trx
        .updateTable('creators')
        .set({
          search_text: doc.searchText,
          search_keys: doc.searchKeys,
          search_name: doc.searchName,
          search_stale: false,
        })
        .where('id', '=', r.id)
        .execute();
    }
    return rows.length;
  });
}

/** Rebuilds stale documents, at most `maxBatches` batches. Returns how many were rebuilt. */
export async function refreshSearch(db: Db, maxBatches = 50): Promise<number> {
  let total = 0;
  for (let i = 0; i < maxBatches; i++) {
    const n = await refreshBatch(db);
    total += n;
    if (n < BATCH) break;
  }
  return total;
}

/** Before a directory read: rebuilds stale documents if there are any (an index-only check when there are none). */
export async function ensureFresh(db: Db): Promise<void> {
  const stale = await db
    .selectFrom('creators')
    .select('id')
    .where('search_stale', '=', true)
    .limit(1)
    .executeTakeFirst();
  if (stale) await refreshSearch(db, 5);
}

export function searchRefreshHandler(db: Db) {
  return async () => {
    await refreshSearch(db);
  };
}
