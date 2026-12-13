import { useState } from 'react';
import {
  ACTIVE_STAGES,
  dayDiff,
  fmtDay,
  inr,
  isActiveStage,
  relDay,
  STAGES,
  sumBy,
  type Deal,
  type Stage,
} from '@grovyn/contracts';
import { Icon } from '@grovyn/ui';
import { useWs } from '../context';
import { Badge, Empty, Head, Seg } from '../ui';
import { LogEnquiryModal, ReportModal } from '../modals/common';
import { DealNewModal, EnquiryDeclineModal } from '../modals/deals';

/** Follow-up badge (legacy `fu`, WS L642). */
export function FollowUpBadge({ d }: { d: Deal }) {
  const { now } = useWs();
  if (!d.next || !isActiveStage(d.stage)) return null;
  const x = dayDiff(d.next, now);
  return (
    <Badge
      text={x < 0 ? 'Overdue ' + fmtDay(d.next) : x === 0 ? 'Follow up today' : 'Follow up ' + fmtDay(d.next)}
      tone={x < 0 ? 'bd' : x === 0 ? 'wn' : ''}
    />
  );
}

export function EnquiryInbox() {
  const ws = useWs();
  const list = ws.M.newEnquiries();
  if (!list.length) return null;
  return (
    <section className="card" style={{ marginBottom: 16, borderColor: 'var(--if)' }}>
      <div className="row btw">
        <h2 style={{ margin: 0 }}>
          New brand enquiries <Badge text={String(list.length)} tone="if" />
        </h2>
        <span className="xs mut">
          Reviewed by the Grovyn team. The brand&apos;s contact details are shared with you only if you accept.
        </span>
      </div>
      <div className="enq-list mt">
        {list.map((r) => (
          <article className="enq-card" key={r.id}>
            <div className="row btw">
              <b>{r.brand}</b>
              <span className="xs mut">{relDay(r.at, ws.now)}</span>
            </div>
            <div className="xs mut">
              {r.industry} · {r.city}
            </div>
            <p className="sm" style={{ margin: 0 }}>
              {r.ask}
            </p>
            <div className="row">
              <Badge text={r.budget} />
              <Badge text={r.when} />
              <Badge text="Reviewed by Grovyn" tone="ok" />
            </div>
            <div className="row">
              <button
                className="btn sm acc"
                type="button"
                onClick={async () => {
                  const res = await ws.act({ type: 'enquiry.accept', id: r.id });
                  ws.toast(
                    'Accepted. ' + (res.brandName ?? r.brand) + "'s contact details are now in Brands. Reply today."
                  );
                }}
              >
                Accept
              </button>
              <button className="btn sm" type="button" onClick={() => ws.openModal(<EnquiryDeclineModal id={r.id} />)}>
                Decline
              </button>
              <button
                className="btn sm gh"
                type="button"
                onClick={() => ws.openModal(<ReportModal name={r.brand} target="enquiry" id={r.id} />)}
              >
                Report
              </button>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

export function DealsView() {
  const ws = useWs();
  const { S, M, ui } = ws;
  const f = ui.df;
  const list = S.deals.filter(
    (d) =>
      f === 'all' || (f === 'active' ? isActiveStage(d.stage) : f === 'won' ? d.stage === 'Won' : d.stage === 'Lost')
  );
  const openDeal = (id: number) => ws.openDrawer({ kind: 'deal', id });
  const top = (
    <>
      <Head
        title="Deals"
        desc="Every brand you are pitching or talking to. Won deals become collaborations."
        actions={
          <>
            <button className="btn" type="button" onClick={() => ws.openModal(<LogEnquiryModal />)}>
              Log an enquiry
            </button>
            <button className="btn pri" type="button" onClick={() => ws.openModal(<DealNewModal brandId={null} />)}>
              <Icon name="plus" size={15} />
              New deal
            </button>
          </>
        }
      />
      <EnquiryInbox />
      <div className="row btw" style={{ marginBottom: 14 }}>
        <Seg
          value={f}
          options={[
            ['active', 'Active ' + S.deals.filter((d) => isActiveStage(d.stage)).length],
            ['won', 'Won'],
            ['lost', 'Lost'],
            ['all', 'All'],
          ]}
          onChange={(v) => ws.setUi({ df: v })}
        />
        <Seg
          value={ui.dv}
          options={[
            ['board', 'Board'],
            ['list', 'List'],
          ]}
          onChange={(v) => ws.setUi({ dv: v })}
        />
      </div>
      {S.deals.length ? null : (
        <div className="phase">
          <Icon name="info" />
          <span>
            No deals yet. Add brands you want to pitch in <b>Lead</b>, or log an enquiry when a brand messages you.
          </span>
        </div>
      )}
    </>
  );
  if (ui.dv === 'list') {
    return (
      <>
        {top}
        <section className="card flush tw">
          <table>
            <thead>
              <tr>
                <th>Brand and deal</th>
                <th>Stage</th>
                <th>Last contact</th>
                <th>Next</th>
                <th className="n">Value</th>
              </tr>
            </thead>
            <tbody>
              {list.map((d) => (
                <tr className="clk" key={d.id} onClick={() => openDeal(d.id)}>
                  <td>
                    <b>{M.brandName(d.b)}</b>
                    <div className="xs mut">{d.title}</div>
                  </td>
                  <td>
                    <Badge text={d.stage} tone={d.stage === 'Won' ? 'ok' : d.stage === 'Lost' ? 'dash' : ''} />
                  </td>
                  <td className="sm">{d.last ? relDay(d.last, ws.now) : '–'}</td>
                  <td>{d.next && isActiveStage(d.stage) ? <FollowUpBadge d={d} /> : '–'}</td>
                  <td className="n">{d.value ? inr(d.value) : '–'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {list.length ? null : <Empty title="Nothing here." sub="" />}
        </section>
      </>
    );
  }
  const cols: readonly Stage[] =
    f === 'active' ? ACTIVE_STAGES : f === 'won' ? ['Won'] : f === 'lost' ? ['Lost'] : STAGES;
  return (
    <>
      {top}
      <div className="kb">
        {cols.map((s) => {
          const ds = list.filter((d) => d.stage === s);
          const tot = sumBy(ds, (d) => d.value);
          return (
            <section className="col" aria-label={s} key={s}>
              <h3>
                <span>
                  {s} · {ds.length}
                </span>
                <span>{tot ? inr(tot) : ''}</span>
              </h3>
              {ds.map((d) => (
                <button type="button" className="kc" key={d.id} onClick={() => openDeal(d.id)}>
                  <div className="row btw">
                    <b className="sm">{M.brandName(d.b)}</b>
                    {M.brand(d.b)?.source === 'Grovyn enquiry' ? <Badge text="Grovyn" tone="if" /> : null}
                  </div>
                  <div className="xs mut">{d.title}</div>
                  <div className="row" style={{ marginTop: 8 }}>
                    {d.value ? <b className="sm">{inr(d.value)}</b> : null}
                    <FollowUpBadge d={d} />
                  </div>
                </button>
              ))}
              {s === 'Lead' ? <LeadQuickAdd /> : null}
              {ds.length || s === 'Lead' ? null : (
                <p className="xs mut" style={{ padding: 4 }}>
                  Empty
                </p>
              )}
            </section>
          );
        })}
      </div>
    </>
  );
}

function LeadQuickAdd() {
  const ws = useWs();
  const [v, setV] = useState('');
  const add = async () => {
    if (!v.trim()) return;
    await ws.act({ type: 'deal.createLead', brand: v });
    setV('');
    ws.toast('Lead added.');
  };
  return (
    <div className="qa">
      <input
        id="qa-lead"
        placeholder="Brand to pitch"
        aria-label="Quick add a lead"
        value={v}
        onChange={(e) => setV(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            void add();
          }
        }}
      />
      <button className="btn sm" type="button" onClick={add}>
        Add
      </button>
    </div>
  );
}
