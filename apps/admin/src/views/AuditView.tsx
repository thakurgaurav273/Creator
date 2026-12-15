// Audit log on GET /admin/audit-log: filter by category, search by person, action or reference, page with a cursor.
// Append-only on the server; details never hold passwords, tokens or document contents.
import { useEffect, useState } from 'react';
import type { AdminAuditEntry } from '@grovyn/api-client';
import { DataTable, EmptyState } from '../components/Primitives';
import { client, errorMessage, keys, useApi } from '../api';
import { fDT, W } from '../utils/helpers';

const CATS: AdminAuditEntry['category'][] = ['AUTH', 'DECISIONS', 'ENQUIRIES', 'PRIVACY', 'SETTINGS', 'EXPORTS', 'TEAM', 'PROFILES', 'MONEY'];

export function AuditView() {
  const [category, setCategory] = useState<'all' | AdminAuditEntry['category']>('all');
  const [query, setQuery] = useState('');
  const [term, setTerm] = useState('');
  const [cursors, setCursors] = useState<(string | undefined)[]>([undefined]);
  const cursor = cursors[cursors.length - 1];
  useEffect(() => {
    const t = window.setTimeout(() => setTerm(query.trim()), 250);
    return () => window.clearTimeout(t);
  }, [query]);
  useEffect(() => setCursors([undefined]), [category, term]);
  const q = useApi(
    keys.of('listAuditLog', category, term, cursor ?? ''),
    () => client.listAuditLog({ query: { category: category === 'all' ? undefined : category, q: term || undefined, cursor, limit: 50 } }),
    { placeholderData: (prev) => prev }
  );
  return (
    <>
      <div className="row" style={{ margin: '-6px 0 14px' }}>
        <select className="in" style={{ width: 'auto' }} value={category} onChange={(e) => setCategory(e.target.value as typeof category)} aria-label="Event category">
          <option value="all">All events</option>
          {CATS.map((x) => (
            <option key={x} value={x}>
              {W(x)}
            </option>
          ))}
        </select>
        <input className="in audit-search-w" placeholder="Person, action or reference" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Filter audit log" />
        <span className="xs mut">Append-only. Never contains passwords, tokens or document contents.</span>
      </div>
      <section className="card flush">
        {q.isPending ? (
          <p className="sm mut" style={{ padding: 16 }}>
            Loading…
          </p>
        ) : !q.data ? (
          <EmptyState title="We couldn't load the audit log." sub={errorMessage(q.error)} />
        ) : (
          <>
            <DataTable
              headers={['When', 'Who', 'Category', 'Action', 'Subject', 'Network']}
              rows={q.data.items.map((a) => ({
                key: a.id,
                cells: [
                  fDT(new Date(a.at)),
                  a.actor.name ?? W(a.actor.type),
                  W(a.category),
                  <code className="sm" key="act">
                    {a.action}
                  </code>,
                  <span className="sm" key="sub">
                    {a.subject ? `${W(a.subject.type)} ${a.subject.id.slice(0, 8)}` : '–'}
                  </span>,
                  <span className="xs mut" key="ip">
                    {a.network ?? '–'}
                  </span>,
                ],
              }))}
            />
            <div className="pager">
              <span>
                Page {cursors.length}
                {q.data.nextCursor ? '' : ' (last)'}
              </span>
              <div className="row">
                <button className="btn sm" type="button" disabled={cursors.length <= 1} onClick={() => setCursors((s) => s.slice(0, -1))}>
                  Previous
                </button>
                <button className="btn sm" type="button" disabled={!q.data.nextCursor} onClick={() => setCursors((s) => [...s, q.data!.nextCursor!])}>
                  Next
                </button>
              </div>
            </div>
          </>
        )}
      </section>
    </>
  );
}
