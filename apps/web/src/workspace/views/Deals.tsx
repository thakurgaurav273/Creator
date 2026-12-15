// Deals (legacy vDeals, WS L762–830) and the Grovyn enquiry inbox, on /me/deals, /me/deals/pipeline and
// /me/brand-enquiries. Column counts and totals come from the pipeline endpoint, never from adding up on the client.
import { useState } from 'react';
import type { Deal, DealPipeline } from '@grovyn/api-client';
import { fmtDay, relDay } from '@grovyn/contracts';
import { Icon } from '@grovyn/ui';
import { client, errorMessage, keys, newKey, useApi } from '../../api';
import { useWs } from '../context';
import { Badge, Empty, Head, Seg } from '../ui';
import { LogEnquiryModal, ReportModal } from '../modals/common';
import { DealNewModal, EnquiryDeclineModal } from '../modals/deals';
import { STAGE } from '../data/labels';
import { allPages, at, day, daysUntil, money } from '../data/server';

const OPEN = ['LEAD', 'PITCHED', 'TALKING', 'NEGOTIATING'] as const;
const isOpen = (s: Deal['stage']) => (OPEN as readonly string[]).includes(s);

/** Follow-up badge (legacy `fu`, WS L642). */
export function FollowUpBadge({ d }: { d: Pick<Deal, 'stage' | 'nextFollowUpOn'> }) {
  const { now } = useWs();
  const x = daysUntil(d.nextFollowUpOn, now);
  if (x === null || !isOpen(d.stage)) return null;
  const on = fmtDay(day(d.nextFollowUpOn));
  return (
    <Badge
      text={x < 0 ? 'Overdue ' + on : x === 0 ? 'Follow up today' : 'Follow up ' + on}
      tone={x < 0 ? 'bd' : x === 0 ? 'wn' : ''}
    />
  );
}

export function useInbox() {
  return useApi(keys.of('listInbox', 'NEW'), () => client.listInbox({ query: { status: 'NEW' } }));
}

export function EnquiryInbox() {
  const ws = useWs();
  const r = useInbox();
  const list = r.data?.items ?? [];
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
        {list.map((e) => (
          <article className="enq-card" key={e.id}>
            <div className="row btw">
              <b>{e.brand}</b>
              <span className="xs mut">{relDay(at(e.routedAt), ws.now)}</span>
            </div>
            <div className="xs mut">{[e.industry, e.city].filter(Boolean).join(' · ')}</div>
            <p className="sm" style={{ margin: 0 }}>
              {e.ask}
            </p>
            <div className="row">
              {e.budget ? <Badge text={e.budget} /> : null}
              {e.timeline ? <Badge text={e.timeline} /> : null}
              <Badge text="Reviewed by Grovyn" tone="ok" />
            </div>
            <div className="row">
              <button
                className="btn sm acc"
                type="button"
                onClick={() =>
                  void ws
                    .run(() => client.acceptEnquiry({ id: e.id, idempotencyKey: newKey() }))
                    .then((res) =>
                      ws.toast(
                        'Accepted. ' + res.deal.brand.name + "'s contact details are now in Brands. Reply today."
                      )
                    )
                    .catch(() => undefined)
                }
              >
                Accept
              </button>
              <button className="btn sm" type="button" onClick={() => ws.openModal(<EnquiryDeclineModal id={e.id} />)}>
                Decline
              </button>
              <button
                className="btn sm gh"
                type="button"
                onClick={() => ws.openModal(<ReportModal name={e.brand} target={{ kind: 'enquiry', id: e.id }} />)}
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
  const { ui } = ws;
  const f = ui.df;
  const deals = useApi(keys.of('listDeals', f), () =>
    allPages((cursor) => client.listDeals({ query: { filter: f, limit: 100, ...(cursor ? { cursor } : {}) } }))
  );
  const pipeline = useApi(keys.of('getDealPipeline'), () => client.getDealPipeline({}));
  const stat = (s: DealPipeline['stages'][number]['stage']) => pipeline.data?.stages.find((x) => x.stage === s);
  const activeCount = OPEN.reduce((a, s) => a + (stat(s)?.count ?? 0), 0);
  const anyDeals = (pipeline.data?.stages ?? []).some((s) => s.count > 0);
  const list = deals.data ?? [];
  const openDeal = (id: string) => ws.openDrawer({ kind: 'deal', id });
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
            ['active', 'Active ' + activeCount],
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
      {pipeline.data && !anyDeals ? (
        <div className="phase">
          <Icon name="info" />
          <span>
            No deals yet. Add brands you want to pitch in <b>Lead</b>, or log an enquiry when a brand messages you.
          </span>
        </div>
      ) : null}
    </>
  );
  if (deals.isError)
    return (
      <>
        {top}
        <Empty
          title="We couldn't load your deals."
          sub={errorMessage(deals.error)}
          action={
            <button className="btn" type="button" onClick={() => void deals.refetch()}>
              Try again
            </button>
          }
        />
      </>
    );
  if (deals.isPending)
    return (
      <>
        {top}
        <p className="sm mut">Loading…</p>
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
                    <b>{d.brand.name}</b>
                    <div className="xs mut">{d.title}</div>
                  </td>
                  <td>
                    <Badge
                      text={STAGE.label(d.stage)}
                      tone={d.stage === 'WON' ? 'ok' : d.stage === 'LOST' ? 'dash' : ''}
                    />
                  </td>
                  <td className="sm">{d.lastContactAt ? relDay(at(d.lastContactAt), ws.now) : '–'}</td>
                  <td>{d.nextFollowUpOn && isOpen(d.stage) ? <FollowUpBadge d={d} /> : '–'}</td>
                  <td className="n">{d.valuePaise ? money(d.valuePaise) : '–'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {list.length ? null : <Empty title="Nothing here." sub="" />}
        </section>
      </>
    );
  }
  const cols: readonly Deal['stage'][] =
    f === 'active' ? OPEN : f === 'won' ? ['WON'] : f === 'lost' ? ['LOST'] : STAGE.codes;
  return (
    <>
      {top}
      <div className="kb">
        {cols.map((s) => {
          const ds = list.filter((d) => d.stage === s);
          const st = stat(s);
          return (
            <section className="col" aria-label={STAGE.label(s)} key={s}>
              <h3>
                <span>
                  {STAGE.label(s)} · {st?.count ?? ds.length}
                </span>
                <span>{st?.valuePaise ? money(st.valuePaise) : ''}</span>
              </h3>
              {ds.map((d) => (
                <button type="button" className="kc" key={d.id} onClick={() => openDeal(d.id)}>
                  <div className="row btw">
                    <b className="sm">{d.brand.name}</b>
                    {d.fromGrovynEnquiry ? <Badge text="Grovyn" tone="if" /> : null}
                  </div>
                  <div className="xs mut">{d.title}</div>
                  <div className="row" style={{ marginTop: 8 }}>
                    {d.valuePaise ? <b className="sm">{money(d.valuePaise)}</b> : null}
                    <FollowUpBadge d={d} />
                  </div>
                </button>
              ))}
              {s === 'LEAD' ? <LeadQuickAdd /> : null}
              {ds.length || s === 'LEAD' ? null : (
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
  const [busy, setBusy] = useState(false);
  const add = async () => {
    const name = v.trim();
    if (!name || busy) return;
    setBusy(true);
    try {
      await ws.run(() =>
        client.createDeal({ body: { brandName: name, title: 'Pitch', stage: 'LEAD', source: 'OWN_PITCH' } })
      );
      setV('');
      ws.toast('Lead added.');
    } catch {
      /* the toast says why */
    } finally {
      setBusy(false);
    }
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
      <button className="btn sm" type="button" disabled={busy} onClick={add}>
        Add
      </button>
    </div>
  );
}
