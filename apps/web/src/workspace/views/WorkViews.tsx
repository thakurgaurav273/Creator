// Brands, Collaborations, Content planner, Opportunities and Instagram automations (legacy WS L832–1010), on the
// API. Counts, money and rights status are the server's; the client only filters what the server returned.
import { RemoveButton } from '../modals/manage';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import type { Collaboration, FeatureInterestRequest, Opportunity, PlanCalendar } from '@grovyn/api-client';
import {
  AUTOMATION_SURVEY_OPTIONS,
  automationSurveySchema,
  fmtDayLong,
  isoDate,
  PLAN_STAGES,
  relDay,
} from '@grovyn/contracts';
import { Icon } from '@grovyn/ui';
import { client, errorMessage, keys, useApi } from '../../api';
import { useWs, type WorkspaceUi } from '../context';
import { useLegacyForm } from '../Modal';
import { Badge, Empty, Head, Seg } from '../ui';
import { LogEnquiryModal } from '../modals/common';
import { BrandNewModal } from '../modals/deals';
import { PlanModal } from '../modals/planner';
import { COLLAB_STATUS, CONTENT_PLATFORM, PLAN_STAGE, RELATIONSHIP } from '../data/labels';
import { allPages, at, day, daysUntil, money } from '../data/server';

const Loading = () => <p className="sm mut">Loading…</p>;
const LoadError = ({ e, retry }: { e: unknown; retry: () => void }) => (
  <Empty
    title="We couldn't load this."
    sub={errorMessage(e)}
    action={
      <button className="btn" type="button" onClick={retry}>
        Try again
      </button>
    }
  />
);

/* ---------------- Brands ---------------- */

export function BrandsView() {
  const ws = useWs();
  const { ui } = ws;
  const [term, setTerm] = useState(ui.bq);
  const brands = useApi(keys.of('listBrands', term), () =>
    allPages((cursor) =>
      client.listBrands({
        query: { ...(term.trim() ? { q: term.trim() } : {}), limit: 100, ...(cursor ? { cursor } : {}) },
      })
    )
  );
  // "Paid you" per brand, all time: the server's money summary grouped by client.
  const paid = useApi(keys.of('getMoneySummary', 'brand-all'), () =>
    client.getMoneySummary({ query: { groupBy: 'brand', from: '2000-01-01', to: isoDate(ws.now) } })
  );
  const paidFor = (id: string) => paid.data?.groups.find((g) => g.key === 'brand:' + id)?.receivedPaise ?? 0;
  const list = brands.data ?? [];
  return (
    <>
      <Head
        title="Brands"
        desc="Everyone you have worked with or pitched: contacts, history and what they have paid you."
        actions={
          <button className="btn pri" type="button" onClick={() => ws.openModal(<BrandNewModal />)}>
            <Icon name="plus" size={15} />
            Add a brand
          </button>
        }
      />
      <div className="row" style={{ marginBottom: 14 }}>
        <input
          className="in"
          id="bq"
          style={{ maxWidth: 320 }}
          placeholder="Search brands"
          value={ui.bq}
          aria-label="Search brands"
          onChange={(e) => {
            const v = e.target.value;
            ws.setUi({ bq: v });
            window.setTimeout(() => setTerm(v), 250);
          }}
        />
      </div>
      {brands.isError ? (
        <LoadError e={brands.error} retry={() => void brands.refetch()} />
      ) : brands.isPending ? (
        <Loading />
      ) : (
        <section className="card flush tw">
          <table>
            <thead>
              <tr>
                <th>Brand</th>
                <th>Relationship</th>
                <th>Open deals</th>
                <th>Collaborations</th>
                <th>Last contact</th>
                <th className="n">Paid you</th>
              </tr>
            </thead>
            <tbody>
              {list.map((b) => {
                const p = paidFor(b.id);
                return (
                  <tr className="clk" key={b.id} onClick={() => ws.openDrawer({ kind: 'brand', id: b.id })}>
                    <td>
                      <b>{b.name}</b>
                      <div className="xs mut">{[b.industry, b.city].filter(Boolean).join(' · ') || '–'}</div>
                    </td>
                    <td>
                      <Badge
                        text={RELATIONSHIP.label(b.relationship)}
                        tone={b.relationship === 'ACTIVE' ? 'ok' : b.relationship === 'DO_NOT_WORK_WITH' ? 'bd' : ''}
                      />
                    </td>
                    <td>{b.openDealCount}</td>
                    <td>{b.collaborationCount}</td>
                    <td className="sm">{b.lastContactAt ? relDay(at(b.lastContactAt), ws.now) : '–'}</td>
                    <td className="n">{paid.data ? (p ? money(p) : '–') : '…'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {list.length ? null : term.trim() ? (
            <Empty title="No brands match." sub="" />
          ) : (
            <Empty
              title="No brands yet."
              sub="Brands appear here when you log an enquiry or add a deal."
              action={
                <button className="btn" type="button" onClick={() => ws.openModal(<LogEnquiryModal />)}>
                  Log an enquiry
                </button>
              }
            />
          )}
        </section>
      )}
    </>
  );
}

/* ---------------- Collaborations ---------------- */

/** Progress steps for one collaboration, from the server's deliverable counts and money (legacy collabSteps). */
export function CollabSteps({ c }: { c: Pick<Collaboration, 'deliverableCounts' | 'agreedFeePaise' | 'money'> }) {
  const n = c.deliverableCounts;
  const has = n.total > 0;
  const free = c.agreedFeePaise === 0;
  const invoiced = free || c.money.uninvoicedPaise === 0;
  const steps: [string, boolean][] = [
    ['Submitted', has && n.submitted + n.approved >= n.total],
    ['Approved', has && n.approved >= n.total],
    ['Published', has && n.published >= n.total],
    ['Invoiced', invoiced],
    ['Paid', free || (invoiced && c.money.balancePaise === 0)],
  ];
  let next = false;
  return (
    <div className="steps">
      {steps.map((s) => {
        let cls = '';
        if (s[1]) cls = 'd';
        else if (!next) {
          next = true;
          cls = 'n';
        }
        return (
          <span className={cls} key={s[0]}>
            {(s[1] ? '✓ ' : '') + s[0]}
          </span>
        );
      })}
    </div>
  );
}

export const RIGHTS_STATUS: Record<NonNullable<Collaboration['usageRights']>['status'], [string, string]> = {
  STARTS_LATER: ['Starts later', ''],
  ACTIVE: ['Active', 'ok'],
  ENDING_SOON: ['Ending soon', 'wn'],
  EXPIRED: ['Expired', 'dash'],
};

export function CollabsView() {
  const ws = useWs();
  const { ui } = ws;
  const f = ui.cf;
  const filter = f === 'done' ? 'done' : f === 'rights' ? 'all' : 'active';
  const q = useApi(keys.of('listCollaborations', filter), () =>
    allPages((cursor) => client.listCollaborations({ query: { filter, limit: 100, ...(cursor ? { cursor } : {}) } }))
  );
  const h = (
    <>
      <Head
        title="Collaborations"
        desc="One workspace per confirmed deal or creator project: brief, deliverables, revisions, rights, payments and barter."
      />
      <div style={{ marginBottom: 14 }}>
        <Seg<WorkspaceUi['cf']>
          value={f}
          options={[
            ['active', 'Active'],
            ['done', 'Completed'],
            ['rights', 'Usage rights'],
          ]}
          onChange={(v) => ws.setUi({ cf: v })}
        />
      </div>
    </>
  );
  if (q.isError)
    return (
      <>
        {h}
        <LoadError e={q.error} retry={() => void q.refetch()} />
      </>
    );
  if (q.isPending)
    return (
      <>
        {h}
        <Loading />
      </>
    );
  const all = q.data;
  if (f === 'rights') {
    const rl = all.filter((c) => c.status !== 'CANCELLED' && c.with.kind === 'BRAND' && c.usageRights);
    return (
      <>
        {h}
        <section className="card flush tw">
          <table>
            <thead>
              <tr>
                <th>With</th>
                <th>What they can use it for</th>
                <th>Rights end</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {rl.map((c) => {
                const u = c.usageRights!;
                return (
                  <tr className="clk" key={c.id} onClick={() => ws.openDrawer({ kind: 'collab', id: c.id }, 'terms')}>
                    <td>
                      <b>{c.with.name}</b>
                      <div className="xs mut">{c.title}</div>
                    </td>
                    <td className="sm">{u.scopeText || '–'}</td>
                    <td>{fmtDayLong(day(u.endsOn))}</td>
                    <td>
                      <Badge text={RIGHTS_STATUS[u.status][0]} tone={RIGHTS_STATUS[u.status][1]} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {rl.length ? null : <Empty title="No usage rights to track yet." sub="" />}
        </section>
      </>
    );
  }
  return (
    <>
      {h}
      {all.length ? (
        <section className="card" style={{ padding: '4px 18px' }}>
          {all.map((c) => (
            <div
              className="vrow clk"
              key={c.id}
              onClick={() => ws.openDrawer({ kind: 'collab', id: c.id }, 'overview')}
            >
              <div className="grow">
                <div className="row btw">
                  <b>{c.title}</b>
                  <span className="row">
                    {c.agreedFeePaise ? (
                      <span className="sm">
                        <b>{money(c.money.receivedPaise)}</b> <span className="mut">of {money(c.agreedFeePaise)}</span>
                      </span>
                    ) : (
                      <Badge text={c.with.kind === 'CREATOR' ? 'Creator collaboration' : 'Barter only'} tone="if" />
                    )}
                    {c.barter ? <Badge text={'+ barter ' + money(c.barter.valuePaise)} tone="lm" /> : null}
                  </span>
                </div>
                <div className="xs mut" style={{ marginBottom: 6 }}>
                  {c.with.name} ·{' '}
                  <Badge
                    text={COLLAB_STATUS.label(c.status)}
                    tone={c.status === 'WAITING_ON_BRAND' ? 'wn' : c.status === 'COMPLETED' ? 'ok' : ''}
                  />
                </div>
                <CollabSteps c={c} />
              </div>
            </div>
          ))}
        </section>
      ) : (
        <div className="card">
          <Empty
            title={f === 'done' ? 'Nothing completed yet.' : 'No active collaborations.'}
            sub="Won deals and accepted creator collaborations appear here."
            action={
              <Link className="btn" to="/app/deals">
                Go to Deals
              </Link>
            }
          />
        </div>
      )}
    </>
  );
}

/* ---------------- Content planner ---------------- */

export function PlannerView() {
  const ws = useWs();
  const { ui, now } = ws;
  const items = useApi(keys.of('listPlanItems'), () => client.listPlanItems({}));
  const ahead = useApi(keys.of('getPlanCalendar', 'next'), () =>
    client.getPlanCalendar({ query: { from: isoDate(now), to: isoDate(new Date(now.getTime() + 90 * 864e5)) } })
  );
  const h = (
    <>
      <Head
        title="Content planner"
        desc="Your ideas, drafts and posting dates, alongside every brand deadline."
        actions={
          <button className="btn pri" type="button" onClick={() => ws.openModal(<PlanModal id={null} />)}>
            <Icon name="plus" size={15} />
            New idea
          </button>
        }
      />
      <div style={{ marginBottom: 14 }}>
        <Seg<WorkspaceUi['pv']>
          value={ui.pv}
          options={[
            ['board', 'Board'],
            ['cal', 'Calendar'],
          ]}
          onChange={(v) => ws.setUi({ pv: v })}
        />
      </div>
    </>
  );
  if (ui.pv === 'cal')
    return (
      <>
        {h}
        <PlannerCalendar />
      </>
    );
  const pubs = (ahead.data?.events ?? [])
    .filter((e) => !e.done && (e.type === 'CONTENT' || e.type === 'DELIVERABLE_PUBLISH'))
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, 6);
  const plan = items.data?.items ?? [];
  return (
    <>
      {h}
      <section className="card" style={{ marginBottom: 16 }}>
        <h2>Publishing next</h2>
        {pubs.length ? (
          <ul className="list">
            {pubs.map((x, i) => (
              <li
                className="sm"
                key={i}
                style={{ cursor: 'pointer' }}
                onClick={() =>
                  x.type !== 'CONTENT' && x.collaborationId
                    ? ws.openDrawer({ kind: 'collab', id: x.collaborationId }, 'dels')
                    : x.planItemId
                      ? ws.openModal(<PlanModal id={x.planItemId} />)
                      : undefined
                }
              >
                <span style={{ width: 84, fontWeight: 700, flex: 'none' }}>{relDay(day(x.date), now)}</span>
                <span className="grow">
                  <b>{x.title}</b>
                </span>
                {x.type === 'CONTENT' ? <Badge text="Yours" /> : <Badge text="Brand" tone="if" />}
              </li>
            ))}
          </ul>
        ) : (
          <Empty title="Nothing scheduled yet." sub="Schedule an idea or a brand deliverable and it shows up here." />
        )}
      </section>
      {items.isError ? (
        <LoadError e={items.error} retry={() => void items.refetch()} />
      ) : items.isPending ? (
        <Loading />
      ) : (
        <div className="kb">
          {PLAN_STAGE.codes.map((s, i) => {
            const label = PLAN_STAGES[i]!;
            const ps = plan.filter((p) => p.stage === s);
            return (
              <section className="col" aria-label={label} key={s}>
                <h3>
                  <span>
                    {label} · {ps.length}
                  </span>
                </h3>
                {ps.map((p) => {
                  const dd = daysUntil(p.plannedOn, now);
                  return (
                    <button
                      type="button"
                      className="kc"
                      key={p.id}
                      onClick={() => ws.openModal(<PlanModal id={p.id} />)}
                    >
                      <b className="sm">{p.title}</b>
                      <div className="row" style={{ marginTop: 6 }}>
                        <Badge text={CONTENT_PLATFORM.label(p.platform)} />
                        {p.collaboration ? <Badge text="Brand" tone="if" /> : null}
                        {p.portfolioItemId ? <Badge text="In portfolio" tone="ok" /> : null}
                        {p.plannedOn ? (
                          <Badge
                            text={relDay(day(p.plannedOn), now)}
                            tone={dd !== null && dd < 0 && s !== 'PUBLISHED' ? 'bd' : ''}
                          />
                        ) : null}
                      </div>
                    </button>
                  );
                })}
                {s === 'IDEAS' ? <IdeaQuickAdd /> : null}
                {ps.length || s === 'IDEAS' ? null : (
                  <p className="xs mut" style={{ padding: 4 }}>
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

function IdeaQuickAdd() {
  const ws = useWs();
  const [v, setV] = useState('');
  const [busy, setBusy] = useState(false);
  const add = async () => {
    const t = v.trim();
    if (!t || busy) return;
    setBusy(true);
    try {
      await ws.run(() => client.createPlanItem({ body: { title: t, stage: 'IDEAS' } }));
      setV('');
    } catch {
      /* the toast says why */
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="qa">
      <input
        id="qa-idea"
        placeholder="New idea"
        aria-label="Quick add an idea"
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

const CAL_STYLE: Record<PlanCalendar['events'][number]['type'], [string, string]> = {
  CONTENT: ['', 'p'],
  DELIVERABLE_DUE: ['Due: ', ''],
  DELIVERABLE_PUBLISH: ['Publish: ', 'g'],
};

function PlannerCalendar() {
  const ws = useWs();
  const { now, ui } = ws;
  const base = new Date(now.getFullYear(), now.getMonth() + ui.calM, 1);
  const y = base.getFullYear();
  const mo = base.getMonth();
  const sd = (base.getDay() + 6) % 7;
  const days = new Date(y, mo + 1, 0).getDate();
  const from = isoDate(base);
  const to = isoDate(new Date(y, mo, days));
  const cal = useApi(keys.of('getPlanCalendar', from), () => client.getPlanCalendar({ query: { from, to } }));
  const ev: Record<number, { t: string; open: () => void; cls: string }[]> = {};
  (cal.data?.events ?? []).forEach((e) => {
    const d = Number(e.date.slice(8, 10));
    (ev[d] = ev[d] || []).push({
      t: CAL_STYLE[e.type][0] + e.title,
      cls: CAL_STYLE[e.type][1],
      open: () => {
        if (e.type === 'CONTENT' && e.planItemId) ws.openModal(<PlanModal id={e.planItemId} />);
        else if (e.collaborationId) ws.openDrawer({ kind: 'collab', id: e.collaborationId }, 'dels');
      },
    });
  });
  return (
    <section className="card">
      <div className="row btw" style={{ marginBottom: 10 }}>
        <h2 style={{ margin: 0 }}>{base.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })}</h2>
        <div className="row">
          <button
            className="btn sm"
            type="button"
            aria-label="Previous month"
            onClick={() => ws.setUi({ calM: ui.calM - 1 })}
          >
            ←
          </button>
          <button className="btn sm" type="button" onClick={() => ws.setUi({ calM: 0 })}>
            Today
          </button>
          <button
            className="btn sm"
            type="button"
            aria-label="Next month"
            onClick={() => ws.setUi({ calM: ui.calM + 1 })}
          >
            →
          </button>
        </div>
      </div>
      {cal.isError ? <p className="err">{errorMessage(cal.error)}</p> : null}
      <div className="tw">
        <div className="cal" style={{ minWidth: 560 }}>
          {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((x) => (
            <div className="h" key={x}>
              {x}
            </div>
          ))}
          {Array.from({ length: sd }, (_, i) => (
            <div className="d x" aria-hidden="true" key={'b' + i} />
          ))}
          {Array.from({ length: days }, (_, i) => {
            const d = i + 1;
            const isT = y === now.getFullYear() && mo === now.getMonth() && d === now.getDate();
            return (
              <div className={'d' + (isT ? ' t' : '')} key={d}>
                <b>{d}</b>
                {(ev[d] || []).map((e, k) => (
                  <button type="button" className={'ev ' + e.cls} title={e.t} key={k} onClick={e.open}>
                    {e.t}
                  </button>
                ))}
              </div>
            );
          })}
        </div>
      </div>
      <div className="row mt xs mut">
        <Badge text="Your content" />
        <Badge text="Brand deadline" tone="if" />
        <Badge text="Publish date" tone="lm" />
      </div>
    </section>
  );
}

/* ---------------- Coming soon: opportunities and automations ---------------- */

const CLOCK = (
  <svg
    width="12"
    height="12"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.6"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7v5l3 2" />
  </svg>
);

function SoonPanel({
  feature,
  icon,
  title,
  text,
  bullets,
  extra,
}: {
  feature: FeatureInterestRequest['feature'];
  icon: string;
  title: string;
  text: string;
  bullets?: string[];
  extra?: ReactNode;
}) {
  const ws = useWs();
  const interest = useApi(keys.of('listFeatureInterest'), () => client.listFeatureInterest({}));
  // Interest is kept once registered: there is no "stop notifying me" endpoint, so the button does not pretend.
  const on = !!interest.data?.items.some((i) => i.feature === feature);
  return (
    <section className="soon-panel">
      <span className="soon-pill">
        {CLOCK}
        Coming soon
      </span>
      <div className="row" style={{ gap: 16, marginTop: 16, alignItems: 'flex-start', flexWrap: 'nowrap' }}>
        <div className="soon-ic" aria-hidden="true">
          {icon}
        </div>
        <div className="grow">
          <h2 style={{ fontSize: '1.6rem', margin: '0 0 6px' }}>{title}</h2>
          <p className="mut" style={{ maxWidth: '62ch' }}>
            {text}
          </p>
          {bullets ? (
            <ul className="list">
              {bullets.map((b) => (
                <li className="sm" key={b}>
                  <Icon name="check" size={15} />
                  {b}
                </li>
              ))}
            </ul>
          ) : null}
          <div className="row mt">
            <button
              className={'btn ' + (on ? '' : 'pri')}
              type="button"
              aria-pressed={on}
              disabled={on || interest.isPending}
              onClick={() =>
                void ws
                  .run(() => client.putFeatureInterest({ body: { feature } }))
                  .then(() => ws.toast("We'll notify you when it opens."))
                  .catch(() => undefined)
              }
            >
              {on ? (
                <>
                  <Icon name="check" size={15} />
                  We&apos;ll notify you
                </>
              ) : (
                <>
                  <Icon name="bell" size={15} />
                  Notify me when it opens
                </>
              )}
            </button>
          </div>
        </div>
      </div>
      {extra}
    </section>
  );
}

export function OppsView() {
  const flags = useApi(keys.of('getMyFeatureFlags'), () => client.getMyFeatureFlags({}));
  if (flags.isPending) return <Loading />;
  if (flags.data?.flags.opportunities) return <OpportunityList />;
  return (
    <>
      <Head title="Opportunities" desc="Real brand opportunities, reviewed by the Grovyn team before they reach you." />
      <SoonPanel
        feature="OPPORTUNITIES"
        icon="★"
        title="Opportunities are coming soon"
        text="Discover relevant brand opportunities matched to your category and location. Every opportunity will be reviewed by our team before it appears here."
        bullets={[
          'Matched to your category and city',
          'Clear deliverables, budget or barter terms and dates',
          'Apply in a few taps and track your application',
        ]}
      />
      <p className="xs mut mt">
        Until then, brand enquiries reviewed by Grovyn arrive in <Link to="/app/deals">Deals</Link>.
      </p>
    </>
  );
}

const budgetText = (o: Opportunity): string | null =>
  o.budget.text ??
  ([o.budget.minPaise, o.budget.maxPaise]
    .filter((p): p is number => p != null)
    .map((p) => money(p))
    .join(' to ') ||
    null);

/** Opportunities, when the flag is on (P7): reviewed by the Grovyn team; the creator applies with a short pitch. */
function OpportunityList() {
  const ws = useWs();
  const q = useApi(keys.of('listOpportunities'), () =>
    allPages((cursor) => client.listOpportunities({ query: { limit: 50, ...(cursor ? { cursor } : {}) } }))
  );
  return (
    <>
      <Head title="Opportunities" desc="Real brand opportunities, reviewed by the Grovyn team before they reach you." />
      {q.isError ? (
        <LoadError e={q.error} retry={() => void q.refetch()} />
      ) : q.isPending ? (
        <Loading />
      ) : q.data.length ? (
        <div className="stack">
          {q.data.map((o) => {
            const b = budgetText(o);
            return (
              <section className="card" key={o.id}>
                <div className="row btw">
                  <div>
                    <b>{o.title}</b>
                    <div className="xs mut">
                      {o.brandDisplayName} · apply by {fmtDayLong(day(o.applyBy))}
                    </div>
                  </div>
                  {o.myApplication ? <Badge text={o.myApplication.statusLabel} tone="if" /> : null}
                </div>
                <p className="sm" style={{ whiteSpace: 'pre-line' }}>
                  {o.description}
                </p>
                <div className="row">
                  {o.categories.map((c) => (
                    <Badge key={c.slug} text={c.label} />
                  ))}
                  {o.cities.map((c) => (
                    <Badge key={c} text={c} />
                  ))}
                  {b ? <Badge text={b} tone="lm" /> : null}
                </div>
                {o.myApplication && o.myApplication.status !== 'WITHDRAWN' ? (
                  <div className="row mt">
                    <RemoveButton
                      label="Withdraw application"
                      ask="Withdraw your application?"
                      done="Application withdrawn."
                      write={() => client.withdrawOpportunityApplication({ id: o.myApplication!.id })}
                    />
                  </div>
                ) : null}
                {!o.myApplication && o.applyOpen ? (
                  <div className="row mt">
                    <button className="btn pri" type="button" onClick={() => ws.openModal(<ApplyModal o={o} />)}>
                      Apply
                    </button>
                  </div>
                ) : null}
              </section>
            );
          })}
        </div>
      ) : (
        <Empty
          title="No open opportunities right now."
          sub="New ones appear here after the Grovyn team reviews them."
        />
      )}
    </>
  );
}

function ApplyModal({ o }: { o: Opportunity }) {
  const ws = useWs();
  const [pitch, setPitch] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <form
      noValidate
      onSubmit={async (e) => {
        e.preventDefault();
        if (pitch.trim().length < 20) {
          ws.toast('Write a couple of lines about why you are a good fit.', true);
          return;
        }
        setBusy(true);
        try {
          await ws.run(() => client.applyToOpportunity({ id: o.id, body: { pitch: pitch.trim() } }));
          ws.toast('Applied. The Grovyn team will let you know.');
          ws.closeModal();
        } catch {
          setBusy(false);
        }
      }}
    >
      <div className="mh">
        <h2>Apply: {o.title}</h2>
        <button type="button" className="ib" aria-label="Close" onClick={ws.closeModal}>
          <Icon name="x" />
        </button>
      </div>
      <div className="mb">
        <label className="lbl" htmlFor="op1">
          Why you are a good fit
        </label>
        <textarea className="in" id="op1" maxLength={1000} value={pitch} onChange={(e) => setPitch(e.target.value)} />
      </div>
      <div className="mf">
        <button className="btn" type="button" onClick={ws.closeModal}>
          Cancel
        </button>
        <button className="btn pri" type="submit" disabled={busy}>
          {busy ? 'Sending…' : 'Send application'}
        </button>
      </div>
    </form>
  );
}

export function AutomationsView() {
  const ws = useWs();
  const f = useLegacyForm(automationSurveySchema, { o: [], more: '' });
  const survey = (
    <form
      className="mt"
      style={{ borderTop: '1px dashed var(--soon-line)', paddingTop: 16 }}
      noValidate
      onSubmit={f.handleSubmit(
        async (v) => {
          try {
            await ws.run(() =>
              client.putFeatureInterest({
                body: {
                  feature: 'INSTAGRAM_AUTOMATIONS',
                  options: v.o as FeatureInterestRequest['options'],
                  note: v.more.trim() || null,
                },
              })
            );
            f.reset();
            ws.toast('Thank you! Your answer helps us decide what to build first.');
          } catch {
            /* the toast says why */
          }
        },
        (e) => ws.toast(String(Object.values(e)[0]?.message ?? ''), true)
      )}
    >
      <h4 style={{ marginTop: 0 }}>Help us build it: what would save you the most time?</h4>
      <div className="cb">
        {AUTOMATION_SURVEY_OPTIONS.map((o) => (
          <label key={o}>
            <input type="checkbox" value={o} {...f.register('o')} />
            {o}
          </label>
        ))}
      </div>
      <label className="lbl" htmlFor="au9">
        Tell us more (optional)
      </label>
      <textarea className="in" id="au9" style={{ minHeight: 64 }} {...f.register('more')} />
      <div className="row mt">
        <button className="btn" type="submit">
          Send
        </button>
      </div>
    </form>
  );
  return (
    <>
      <Head title="Instagram automations" desc="Built for creators who would rather create than repeat themselves." />
      <SoonPanel
        feature="INSTAGRAM_AUTOMATIONS"
        icon="↻"
        title="Instagram Automations are coming soon"
        text="Spend less time on repetitive Instagram tasks. Automate parts of your creator workflow and manage interactions more efficiently."
        extra={survey}
      />
    </>
  );
}
