// Privacy requests on GET /admin/privacy-requests. The "internal target" comes from the server and is a working
// target, not a legal deadline.
import { useState } from 'react';
import { Icon } from '../components/Icon';
import { Badge, DataTable, EmptyState, SegControl, StatusBadge } from '../components/Primitives';
import { client, errorMessage, keys, useApi } from '../api';
import { useConsole } from '../console';
import { fD } from '../utils/helpers';

type Filter = 'open' | 'closed' | 'all';

export function PrivacyView() {
  const c = useConsole();
  const [filter, setFilter] = useState<Filter>('open');
  const q = useApi(keys.of('listPrivacyRequestsAdmin', filter), () => client.listPrivacyRequestsAdmin({ query: { filter, limit: 100 } }));
  return (
    <>
      <div className="row btw" style={{ margin: '-6px 0 14px' }}>
        <SegControl<Filter>
          value={filter}
          options={[
            ['open', 'Open'],
            ['closed', 'Closed'],
            ['all', 'All'],
          ]}
          onChange={setFilter}
        />
      </div>
      <div className="flag w">
        <Icon name="alert" />
        <span>
          The response target below is an internal working target, not a legal deadline. Confirm the applicable timelines under the
          DPDP Act and Rules, and their commencement dates, with counsel.
        </span>
      </div>
      <section className="card flush">
        {q.isPending ? (
          <p className="sm mut" style={{ padding: 16 }}>
            Loading…
          </p>
        ) : !q.data ? (
          <EmptyState title="We couldn't load the privacy requests." sub={errorMessage(q.error)} />
        ) : (
          <DataTable
            headers={['Request', 'Type', 'From', 'Received', 'Identity check', 'Owner', 'Internal target', 'Status']}
            rows={q.data.items.map((p) => {
              const closed = p.status === 'COMPLETED' || p.status === 'CANCELLED';
              const due = p.scheduledFor ? new Date(p.scheduledFor) : null;
              return {
                key: p.id,
                cells: [
                  <b key="ref">{p.reference}</b>,
                  p.kindLabel,
                  <span className="sm" key="em">
                    {p.from}
                  </span>,
                  fD(new Date(p.receivedAt)),
                  <Badge text={p.idCheckLabel} cls={p.idCheck === 'PENDING' ? 'wn' : 'ok'} key="id" />,
                  p.owner?.name ?? '–',
                  closed || !due ? '–' : <Badge text={fD(due)} cls={due < c.now ? 'bd' : ''} key="due" />,
                  <StatusBadge status={p.status} key="st" />,
                ],
              };
            })}
            onRowClick={(i) => c.openDrawer({ type: 'privacy', id: q.data!.items[i]!.id })}
          />
        )}
      </section>
    </>
  );
}
