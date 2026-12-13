import type { SafetyCaseRecord } from '../types';
import { age } from '../utils/helpers';
import { Icon } from '../components/Icon';
import { DataTable, SegControl, StatusBadge } from '../components/Primitives';

export function SafetyView({
  cases,
  now,
  filter,
  onFilterChange,
  onNewCase,
  onOpenCase,
}: {
  cases: SafetyCaseRecord[];
  now: Date;
  filter: 'open' | 'closed' | 'all';
  onFilterChange: (f: 'open' | 'closed' | 'all') => void;
  onNewCase: () => void;
  onOpenCase: (id: number) => void;
}) {
  const list = cases.filter((c) => {
    if (filter === 'all') return true;
    if (filter === 'open') return ['OPEN', 'INVESTIGATING', 'APPEALED'].includes(c.status);
    return ['ACTION_TAKEN', 'DISMISSED'].includes(c.status);
  });

  return (
    <>
      <div className="row btw" style={{ margin: '-6px 0 14px' }}>
        <SegControl
          value={filter}
          options={[
            ['open', 'Open'],
            ['closed', 'Closed'],
            ['all', 'All'],
          ]}
          onChange={onFilterChange}
        />
        <button className="btn pri" type="button" onClick={onNewCase}>
          <Icon name="plus" size={14} />
          New case
        </button>
      </div>

      <div className="flag n">
        <Icon name="shield" />
        <span>
          Every enforcement decision needs a recorded reason. Suspensions need a fresh confirmation.
          AI may help sort cases later, but people make the decisions.
        </span>
      </div>

      <section className="card flush">
        <DataTable
          headers={['Case', 'Type', 'Severity', 'Subject', 'Owner', 'Status', 'Opened']}
          rows={list.map((c) => ({
            key: c.id,
            cells: [
              <b key="ref">{c.ref}</b>,
              c.type,
              <StatusBadge status={c.sev} key="sev" />,
              c.subject,
              c.owner || '–',
              <StatusBadge status={c.status} key="st" />,
              `${age(c.at, now)} ago`,
            ],
          }))}
          onRowClick={(idx) => onOpenCase(list[idx].id)}
        />
      </section>
    </>
  );
}
