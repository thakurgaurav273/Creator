import type { LeadRecord } from '../types';
import { age, fD, ini, LCOLS, TERM } from '../utils/helpers';
import { Badge, DataTable, SegControl, StatusBadge } from '../components/Primitives';

export function FollowUpBadge({ lead, now }: { lead: LeadRecord; now: Date }) {
  if (!lead.follow || TERM.includes(lead.status)) return null;
  const isToday = lead.follow.toDateString() === now.toDateString();
  const isOverdue = lead.follow < now && !isToday;
  const label = (isOverdue ? 'Overdue ' : isToday ? 'Today ' : 'Follow up ') + (isToday ? '' : fD(lead.follow));
  return <Badge text={label.trim()} cls={isOverdue ? 'bd' : isToday ? 'wn' : ''} />;
}

export function LeadsView({
  allLeads,
  now,
  filter,
  view,
  onFilterChange,
  onViewChange,
  onOpenLead,
}: {
  allLeads: LeadRecord[];
  now: Date;
  filter: string;
  view: 'board' | 'table';
  onFilterChange: (f: string) => void;
  onViewChange: (v: 'board' | 'table') => void;
  onOpenLead: (id: number) => void;
}) {
  const sameOrgCount = (l: LeadRecord) =>
    allLeads.filter((x) => x.domain === l.domain && x.id !== l.id).length;

  const filtered = allLeads.filter((l) => {
    if (filter === 'all') return true;
    if (filter === 'mine') return l.owner === 'Neha';
    if (filter === 'unassigned') return !l.owner;
    return Boolean(l.follow && l.follow < now && !TERM.includes(l.status));
  });

  return (
    <>
      <div className="row btw" style={{ margin: '-6px 0 14px' }}>
        <SegControl
          value={filter}
          options={[
            ['all', 'All'],
            ['mine', 'Mine'],
            ['unassigned', 'No owner'],
            ['overdue', 'Overdue'],
          ]}
          onChange={onFilterChange}
        />
        <SegControl
          value={view}
          options={[
            ['board', 'Board'],
            ['table', 'Table'],
          ]}
          onChange={onViewChange}
        />
      </div>

      {view === 'table' ? (
        <section className="card flush">
          <DataTable
            headers={[
              'Reference',
              'Brand',
              'Industry',
              'Looking for',
              'Budget',
              'Status',
              'Owner',
              'Follow-up',
              'Source',
              'Received',
            ]}
            rows={filtered.map((x) => ({
              key: x.id,
              cells: [
                <span className="xs" key="ref">
                  {x.ref}
                </span>,
                <span key="biz">
                  <b>{x.biz}</b>
                  {sameOrgCount(x) > 0 && (
                    <>
                      {' '}
                      <Badge text="Repeat" cls="if" />
                    </>
                  )}
                </span>,
                x.industry,
                x.cat,
                x.budget,
                <StatusBadge status={x.status} key="st" />,
                x.owner || '–',
                x.follow && !TERM.includes(x.status) ? (
                  <FollowUpBadge lead={x} now={now} key="fu" />
                ) : (
                  '–'
                ),
                x.source,
                `${age(x.at, now)} ago`,
              ],
            }))}
            onRowClick={(idx) => onOpenLead(filtered[idx].id)}
          />
        </section>
      ) : (
        <div className="kb">
          {LCOLS.map(([colKey, colLabel]) => {
            const ls = filtered.filter((x) =>
              colKey === 'CLOSED_ALL'
                ? x.status === 'CLOSED' || x.status === 'NOT_QUALIFIED'
                : x.status === colKey
            );
            return (
              <section className="col" key={colKey}>
                <h3>
                  <span>{colLabel}</span>
                  <span>{ls.length}</span>
                </h3>
                {ls.length ? (
                  ls.map((x) => {
                    const fu = <FollowUpBadge lead={x} now={now} />;
                    const hasFu = Boolean(x.follow && !TERM.includes(x.status));
                    return (
                      <button
                        type="button"
                        className="lc"
                        key={x.id}
                        onClick={() => onOpenLead(x.id)}
                      >
                        <div className="row btw">
                          <b className="sm">{x.biz}</b>
                          {x.owner && (
                            <span className="av s" title={x.owner}>
                              {ini(x.owner)}
                            </span>
                          )}
                        </div>
                        <div className="xs mut">
                          {x.cat} · {x.budget}
                        </div>
                        <div className="row" style={{ marginTop: 6, gap: 4 }}>
                          {hasFu ? fu : <span className="xs mut">{age(x.at, now)} ago</span>}
                          {sameOrgCount(x) > 0 && <Badge text="Repeat" cls="if" />}
                        </div>
                      </button>
                    );
                  })
                ) : (
                  <p className="xs mut" style={{ padding: 6 }}>
                    Empty
                  </p>
                )}
              </section>
            );
          })}
        </div>
      )}
    </>
  );
}
