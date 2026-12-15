// Creators on GET /admin/creators: filter, search by name, link or id, and keyset paging. CSV export is the server's
// own file (GET /admin/creators/export.csv), downloaded as it arrives.
import { useEffect, useState } from 'react';
import type { AdminCreatorSummary } from '@grovyn/api-client';
import { Icon } from '../components/Icon';
import { Badge, DataTable, EmptyState, SegControl, StatusBadge } from '../components/Primitives';
import { client, errorMessage, keys, useApi } from '../api';
import { useConsole } from '../console';
import { fD, ini } from '../utils/helpers';

type Filter = 'all' | 'published' | 'in_review' | 'setup_pending' | 'featured' | 'suspended';

export function CreatorsView() {
  const c = useConsole();
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [term, setTerm] = useState('');
  // Cursors of the pages already shown; the last one is the page on screen.
  const [cursors, setCursors] = useState<(string | undefined)[]>([undefined]);
  const cursor = cursors[cursors.length - 1];

  useEffect(() => {
    const t = window.setTimeout(() => setTerm(query.trim()), 250);
    return () => window.clearTimeout(t);
  }, [query]);
  useEffect(() => setCursors([undefined]), [filter, term]);

  const q = useApi(
    keys.of('listCreatorsAdmin', filter, term, cursor ?? ''),
    () => client.listCreatorsAdmin({ query: { filter, q: term || undefined, cursor, limit: 25 } }),
    { placeholderData: (prev) => prev }
  );

  const exportCsv = async () => {
    try {
      const blob = (await client.exportCreatorsCsv({})) as Blob;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'grovyn-creators.csv';
      a.click();
      URL.revokeObjectURL(url);
      c.toast('CSV downloaded.');
    } catch (e) {
      c.toast(errorMessage(e));
    }
  };

  const items: AdminCreatorSummary[] = q.data?.items ?? [];
  return (
    <>
      <div className="row btw" style={{ margin: '-6px 0 14px' }}>
        <SegControl<Filter>
          value={filter}
          options={[
            ['all', 'All'],
            ['published', 'Published'],
            ['in_review', 'In review'],
            ['setup_pending', 'Setup pending'],
            ['featured', 'Featured'],
            ['suspended', 'Suspended'],
          ]}
          onChange={setFilter}
        />
        <div className="row" style={{ flex: '1 1 auto', justifyContent: 'flex-end' }}>
          <input className="in search-w" placeholder="Name, link or creator ID" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search creators" />
          {c.can('export') ? (
            <button className="btn" type="button" onClick={() => void exportCsv()}>
              <Icon name="dl" size={14} />
              Export CSV
            </button>
          ) : null}
        </div>
      </div>

      <section className="card flush">
        {q.isPending ? (
          <p className="sm mut" style={{ padding: 16 }}>
            Loading…
          </p>
        ) : !q.data ? (
          <EmptyState title="We couldn't load the creators." sub={errorMessage(q.error)} />
        ) : (
          <>
            <DataTable
              headers={['Creator', 'Category', 'City', 'Profile', 'Account', 'Ownership checked', 'Joined']}
              rows={items.map((x) => ({
                key: x.id,
                cells: [
                  <div className="row" style={{ flexWrap: 'nowrap' }} key="creator">
                    <div className="av s">{ini(x.displayName)}</div>
                    <span>
                      <b>{x.displayName}</b>
                      <br />
                      <span className="xs mut">{x.slug}</span>
                    </span>
                  </div>,
                  x.category ?? '–',
                  x.city ?? '–',
                  <span key="prof">
                    <StatusBadge status={x.profileStatus} />
                    {x.edited ? (
                      <>
                        {' '}
                        <Badge text="Edited" cls="wn" />
                      </>
                    ) : null}
                    {x.featured ? (
                      <>
                        {' '}
                        <Badge text="Featured" cls="in" />
                      </>
                    ) : null}
                  </span>,
                  <StatusBadge status={x.accountStatus} key="acc" />,
                  `${x.ownershipChecked.checked} of ${x.ownershipChecked.total}`,
                  fD(new Date(x.joinedAt)),
                ],
              }))}
              onRowClick={(i) => c.openDrawer({ type: 'creator', id: items[i]!.id })}
            />
            <div className="pager">
              <span>
                Page {cursors.length}
                {q.data.nextCursor ? '' : ' (last)'} · {items.length} shown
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
