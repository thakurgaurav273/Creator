// Brand enquiries on GET /admin/brand-enquiries: board and table, filtered by the server (mine, no owner, overdue).
import { useState } from 'react';
import type { AdminLeadPatchRequest, AdminLeadSummary } from '@grovyn/api-client';
import {
  LEAD_CLOSE_REASON_LABELS,
  LEAD_CLOSE_REASONS,
  LEAD_STATUS_LABELS,
  leadMove,
  type LeadStatus,
} from '@grovyn/contracts';
import { Foot, useSubmit } from '../components/Shared';
import { Badge, DataTable, EmptyState, ModalShell, SegControl, StatusBadge } from '../components/Primitives';
import { client, errorMessage, keys, useApi } from '../api';
import { useConsole } from '../console';
import { age, fD, ini, LCOLS } from '../utils/helpers';

export function FollowUpBadge({ on, overdue, done }: { on: string | null; overdue: boolean; done: boolean }) {
  if (!on || done) return null;
  const today = new Date().toISOString().slice(0, 10) === on.slice(0, 10);
  const label = overdue
    ? 'Overdue ' + fD(new Date(on.slice(0, 10) + 'T09:00:00'))
    : today
      ? 'Today'
      : 'Follow up ' + fD(new Date(on.slice(0, 10) + 'T09:00:00'));
  return <Badge text={label} cls={overdue ? 'bd' : today ? 'wn' : ''} />;
}

const isDone = (s: string) => s === 'CONVERTED' || s === 'CLOSED' || s === 'NOT_QUALIFIED';
type Filter = 'all' | 'mine' | 'unowned' | 'overdue';

/** Closing needs a reason, so dropping a card on the Closed column asks for one. */
function CloseModal({ lead, choices }: { lead: AdminLeadSummary; choices: LeadStatus[] }) {
  const c = useConsole();
  const [status, setStatus] = useState<LeadStatus>(choices[0]!);
  const [reason, setReason] = useState<NonNullable<AdminLeadPatchRequest['closeReason']> | ''>('');
  const s = useSubmit(
    () =>
      client.updateBrandEnquiry({
        id: lead.id,
        body: { version: lead.version, status, closeReason: reason || undefined },
      }),
    'Enquiry closed.'
  );
  return (
    <ModalShell
      title={`Close ${lead.organisation}`}
      onClose={c.closeModal}
      onSubmit={() => {
        if (!reason) return c.toast('Choose a reason to close.');
        void s.submit();
      }}
      body={
        <>
          <label className="lbl" htmlFor="cl1">
            Close as
          </label>
          <select className="in" id="cl1" value={status} onChange={(e) => setStatus(e.target.value as LeadStatus)}>
            {choices.map((x) => (
              <option key={x} value={x}>
                {LEAD_STATUS_LABELS[x]}
              </option>
            ))}
          </select>
          <label className="lbl" htmlFor="cl2">
            Reason
          </label>
          <select className="in" id="cl2" value={reason} onChange={(e) => setReason(e.target.value as typeof reason)}>
            <option value="">Choose a reason</option>
            {LEAD_CLOSE_REASONS.map((x) => (
              <option key={x} value={x}>
                {LEAD_CLOSE_REASON_LABELS[x]}
              </option>
            ))}
          </select>
        </>
      }
      footer={<Foot busy={s.busy} label="Close enquiry" />}
    />
  );
}

export function LeadsView() {
  const c = useConsole();
  const [filter, setFilter] = useState<Filter>('all');
  const [view, setView] = useState<'board' | 'table'>('board');
  const [dragged, setDragged] = useState<AdminLeadSummary | null>(null);
  const q = useApi(keys.of('listBrandEnquiries', filter), () =>
    client.listBrandEnquiries({ query: { filter, limit: 100 } })
  );
  if (q.isPending) return <p className="sm mut">Loading…</p>;
  if (!q.data) return <EmptyState title="We couldn't load the enquiries." sub={errorMessage(q.error)} />;
  const leads: AdminLeadSummary[] = q.data.items;
  const open = (id: string) => c.openDrawer({ type: 'lead', id });
  const ago = (l: AdminLeadSummary) => `${age(new Date(l.receivedAt), c.now)} ago`;
  // The statuses the dragged card may take in a column; the server checks the same rule again.
  const movesInto = (colKey: string): LeadStatus[] => {
    if (!dragged) return [];
    const targets: LeadStatus[] = colKey === 'CLOSED_ALL' ? ['CLOSED', 'NOT_QUALIFIED'] : [colKey as LeadStatus];
    return targets.filter((t) => leadMove(dragged.status, t, c.can('admin')) === 'OK');
  };
  const drop = async (colKey: string) => {
    const lead = dragged;
    const choices = movesInto(colKey);
    setDragged(null);
    if (!lead || !choices.length) return;
    if (colKey === 'CLOSED_ALL') return c.openModal(<CloseModal lead={lead} choices={choices} />);
    try {
      await c.run(() =>
        client.updateBrandEnquiry({ id: lead.id, body: { version: lead.version, status: choices[0] } })
      );
      c.toast(`${lead.organisation} moved to ${LEAD_STATUS_LABELS[choices[0]!]}.`);
    } catch {
      /* the console already told the staff member */
    }
  };
  return (
    <>
      <div className="row btw" style={{ margin: '-6px 0 14px' }}>
        <SegControl<Filter>
          value={filter}
          options={[
            ['all', 'All'],
            ['mine', 'Mine'],
            ['unowned', 'No owner'],
            ['overdue', 'Overdue'],
          ]}
          onChange={setFilter}
        />
        <SegControl
          value={view}
          options={[
            ['board', 'Board'],
            ['table', 'Table'],
          ]}
          onChange={setView}
        />
      </div>
      {q.data.nextCursor ? (
        <p className="xs mut">Showing the newest 100. Narrow with a filter to see the rest.</p>
      ) : null}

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
            rows={leads.map((x) => ({
              key: x.id,
              cells: [
                <span className="xs" key="ref">
                  {x.reference}
                </span>,
                <span key="biz">
                  <b>{x.organisation}</b>
                  {x.repeat ? (
                    <>
                      {' '}
                      <Badge text="Repeat" cls="if" />
                    </>
                  ) : null}
                </span>,
                x.industry ?? '–',
                x.lookingFor,
                x.budget ?? '–',
                <StatusBadge status={x.status} key="st" />,
                x.owner?.name ?? '–',
                <FollowUpBadge key="fu" on={x.followUpOn} overdue={x.overdue} done={isDone(x.status)} />,
                x.source,
                ago(x),
              ],
            }))}
            onRowClick={(i) => open(leads[i]!.id)}
          />
        </section>
      ) : (
        <>
          {c.can('leadsW') ? (
            <p className="xs mut">Drag a card to another column, or open it to change its status.</p>
          ) : null}
          <div className="kb">
            {LCOLS.map(([colKey, colLabel]) => {
              const ls = leads.filter((x) =>
                colKey === 'CLOSED_ALL' ? x.status === 'CLOSED' || x.status === 'NOT_QUALIFIED' : x.status === colKey
              );
              return (
                <section
                  className={'col' + (dragged ? (movesInto(colKey).length ? ' can' : ' cannot') : '')}
                  key={colKey}
                  aria-label={colLabel}
                  onDragOver={(e) => {
                    if (movesInto(colKey).length) e.preventDefault();
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    void drop(colKey);
                  }}
                >
                  <h3>
                    <span>{colLabel}</span>
                    <span>{ls.length}</span>
                  </h3>
                  {ls.length ? (
                    ls.map((x) => (
                      <button
                        type="button"
                        className="lc"
                        key={x.id}
                        onClick={() => open(x.id)}
                        draggable={c.can('leadsW')}
                        onDragStart={(e) => {
                          e.dataTransfer.setData('text/plain', x.reference);
                          e.dataTransfer.effectAllowed = 'move';
                          setDragged(x);
                        }}
                        onDragEnd={() => setDragged(null)}
                      >
                        <div className="row btw">
                          <b className="sm">{x.organisation}</b>
                          {x.owner ? (
                            <span className="av s" title={x.owner.name}>
                              {ini(x.owner.name)}
                            </span>
                          ) : null}
                        </div>
                        <div className="xs mut">
                          {x.lookingFor} · {x.budget ?? 'No budget'}
                        </div>
                        <div className="row" style={{ marginTop: 6, gap: 4 }}>
                          {x.followUpOn && !isDone(x.status) ? (
                            <FollowUpBadge on={x.followUpOn} overdue={x.overdue} done={false} />
                          ) : (
                            <span className="xs mut">{ago(x)}</span>
                          )}
                          {x.repeat ? <Badge text="Repeat" cls="if" /> : null}
                        </div>
                      </button>
                    ))
                  ) : (
                    <p className="xs mut" style={{ padding: 6 }}>
                      Empty
                    </p>
                  )}
                </section>
              );
            })}
          </div>
        </>
      )}
    </>
  );
}
