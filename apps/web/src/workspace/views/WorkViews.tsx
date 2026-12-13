import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import {
  AUTOMATION_SURVEY_OPTIONS,
  automationSurveySchema,
  dayDiff,
  fmtDayLong,
  inr,
  isActiveStage,
  PLAN_STAGES,
  relDay,
  sumBy,
  usageEnd,
  usageStatus,
  invoicePaid,
} from '@grovyn/contracts';
import { Icon } from '@grovyn/ui';
import { useWs, type WorkspaceUi } from '../context';
import { useLegacyForm } from '../Modal';
import { Badge, Empty, Head, Seg } from '../ui';
import { LogEnquiryModal } from '../modals/common';
import { BrandNewModal } from '../modals/deals';
import { PlanModal } from '../modals/planner';
import { CollabSteps } from '../drawers/CollabDrawer';

export function BrandsView() {
  const ws = useWs();
  const { S, M, ui } = ws;
  const q = ui.bq.toLowerCase();
  const list = S.brands.filter((b) => !q || (b.name + ' ' + b.industry + ' ' + b.city).toLowerCase().includes(q));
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
          onChange={(e) => ws.setUi({ bq: e.target.value })}
        />
      </div>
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
              const paid = sumBy(
                S.invoices.filter((i) => i.b === b.id),
                invoicePaid
              );
              const lc = M.lastContact(b);
              return (
                <tr className="clk" key={b.id} onClick={() => ws.openDrawer({ kind: 'brand', id: b.id })}>
                  <td>
                    <b>{b.name}</b>
                    <div className="xs mut">{[b.industry, b.city].filter(Boolean).join(' · ') || '–'}</div>
                  </td>
                  <td>
                    <Badge text={b.rel} tone={b.rel === 'Active' ? 'ok' : b.rel === 'Do not work with' ? 'bd' : ''} />
                  </td>
                  <td>{S.deals.filter((d) => d.b === b.id && isActiveStage(d.stage)).length}</td>
                  <td>{S.collabs.filter((c) => c.b === b.id).length}</td>
                  <td className="sm">{lc ? relDay(lc, ws.now) : '–'}</td>
                  <td className="n">{paid ? inr(paid) : '–'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {list.length ? null : S.brands.length ? (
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
    </>
  );
}

export function CollabsView() {
  const ws = useWs();
  const { S, M, ui, now } = ws;
  const f = ui.cf;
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
  if (f === 'rights') {
    const rl = S.collabs.filter((c) => c.status !== 'Cancelled' && c.b);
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
                const s = usageStatus(c.usage, now);
                return (
                  <tr className="clk" key={c.id} onClick={() => ws.openDrawer({ kind: 'collab', id: c.id }, 'terms')}>
                    <td>
                      <b>{M.collabName(c)}</b>
                      <div className="xs mut">{c.title}</div>
                    </td>
                    <td className="sm">{c.usage.scope || '–'}</td>
                    <td>{fmtDayLong(usageEnd(c.usage))}</td>
                    <td>
                      <Badge text={s[0]} tone={s[1]} />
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
  const list = S.collabs.filter((c) =>
    f === 'done' ? ['Completed', 'Cancelled'].includes(c.status) : !['Completed', 'Cancelled'].includes(c.status)
  );
  return (
    <>
      {h}
      {list.length ? (
        <section className="card" style={{ padding: '4px 18px' }}>
          {list.map((c) => (
            <div
              className="vrow clk"
              key={c.id}
              onClick={() => ws.openDrawer({ kind: 'collab', id: c.id }, 'overview')}
            >
              <div className="grow">
                <div className="row btw">
                  <b>{c.title}</b>
                  <span className="row">
                    {c.value ? (
                      <span className="sm">
                        <b>{inr(M.collabPaid(c))}</b> <span className="mut">of {inr(c.value)}</span>
                      </span>
                    ) : (
                      <Badge text={c.p ? 'Creator collaboration' : 'Barter only'} tone="if" />
                    )}
                    {c.barter ? <Badge text={'+ barter ' + inr(c.barter.value)} tone="lm" /> : null}
                  </span>
                </div>
                <div className="xs mut" style={{ marginBottom: 6 }}>
                  {M.collabName(c)} ·{' '}
                  <Badge
                    text={c.status}
                    tone={c.status === 'Waiting on brand' ? 'wn' : c.status === 'Completed' ? 'ok' : ''}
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

export function PlannerView() {
  const ws = useWs();
  const { S, M, ui, now } = ws;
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
  const pubs: { t: string; d: Date; s: string; c?: number; p?: number }[] = [];
  S.collabs.forEach((c) =>
    c.dels.forEach((x) => {
      if (x.pub && dayDiff(x.pub, now) >= 0 && x.st !== 'Published')
        pubs.push({ t: x.t, d: x.pub, s: M.collabName(c), c: c.id });
    })
  );
  S.plan.forEach((p) => {
    if (p.date && p.st === 'Scheduled' && dayDiff(p.date, now) >= 0)
      pubs.push({ t: p.t, d: p.date, s: 'Your content · ' + p.pl, p: p.id });
  });
  pubs.sort((a, b) => a.d.getTime() - b.d.getTime());
  return (
    <>
      {h}
      <section className="card" style={{ marginBottom: 16 }}>
        <h2>Publishing next</h2>
        {pubs.length ? (
          <ul className="list">
            {pubs.slice(0, 6).map((x, i) => (
              <li
                className="sm"
                key={i}
                style={{ cursor: 'pointer' }}
                onClick={() =>
                  x.c ? ws.openDrawer({ kind: 'collab', id: x.c }, 'dels') : ws.openModal(<PlanModal id={x.p!} />)
                }
              >
                <span style={{ width: 84, fontWeight: 700, flex: 'none' }}>{relDay(x.d, now)}</span>
                <span className="grow">
                  <b>{x.t}</b>
                  <br />
                  <span className="xs mut">{x.s}</span>
                </span>
                {x.c ? <Badge text="Brand" tone="if" /> : <Badge text="Yours" />}
              </li>
            ))}
          </ul>
        ) : (
          <Empty title="Nothing scheduled yet." sub="Schedule an idea or a brand deliverable and it shows up here." />
        )}
      </section>
      <div className="kb">
        {PLAN_STAGES.map((s) => {
          const ps = S.plan.filter((p) => p.st === s);
          return (
            <section className="col" aria-label={s} key={s}>
              <h3>
                <span>
                  {s} · {ps.length}
                </span>
              </h3>
              {ps.map((p) => (
                <button type="button" className="kc" key={p.id} onClick={() => ws.openModal(<PlanModal id={p.id} />)}>
                  <b className="sm">{p.t}</b>
                  <div className="row" style={{ marginTop: 6 }}>
                    <Badge text={p.pl} />
                    {p.c ? <Badge text="Brand" tone="if" /> : null}
                    {p.inPortfolio ? <Badge text="In portfolio" tone="ok" /> : null}
                    {p.date ? (
                      <Badge
                        text={relDay(p.date, now)}
                        tone={dayDiff(p.date, now) < 0 && s !== 'Published' ? 'bd' : ''}
                      />
                    ) : null}
                  </div>
                </button>
              ))}
              {s === 'Ideas' ? <IdeaQuickAdd /> : null}
              {ps.length || s === 'Ideas' ? null : (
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

function IdeaQuickAdd() {
  const ws = useWs();
  const [v, setV] = useState('');
  const add = async () => {
    if (!v.trim()) return;
    await ws.act({ type: 'plan.quickIdea', t: v });
    setV('');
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
      <button className="btn sm" type="button" onClick={add}>
        Add
      </button>
    </div>
  );
}

function PlannerCalendar() {
  const ws = useWs();
  const { S, now, ui } = ws;
  const base = new Date(now.getFullYear(), now.getMonth() + ui.calM, 1);
  const y = base.getFullYear();
  const mo = base.getMonth();
  const sd = (base.getDay() + 6) % 7;
  const days = new Date(y, mo + 1, 0).getDate();
  const ev: Record<number, { t: string; open: () => void; cls: string }[]> = {};
  const put = (d: Date | null, o: { t: string; open: () => void; cls: string }) => {
    if (d && d.getFullYear() === y && d.getMonth() === mo) (ev[d.getDate()] = ev[d.getDate()] || []).push(o);
  };
  S.plan.forEach((p) => put(p.date, { t: p.t, open: () => ws.openModal(<PlanModal id={p.id} />), cls: 'p' }));
  S.collabs.forEach((c) =>
    c.dels.forEach((x) => {
      put(x.due, { t: 'Due: ' + x.t, open: () => ws.openDrawer({ kind: 'collab', id: c.id }, 'overview'), cls: '' });
      put(x.pub, {
        t: 'Publish: ' + x.t,
        open: () => ws.openDrawer({ kind: 'collab', id: c.id }, 'overview'),
        cls: 'g',
      });
    })
  );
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
  k,
  icon,
  title,
  text,
  bullets,
  extra,
}: {
  k: 'opps' | 'automations';
  icon: string;
  title: string;
  text: string;
  bullets?: string[];
  extra?: ReactNode;
}) {
  const ws = useWs();
  const on = ws.S.notifyMe[k];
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
              onClick={async () => {
                const r = await ws.act({ type: 'interest.toggle', key: k });
                ws.toast(r.saved ? "We'll notify you when it opens." : 'Notification turned off.');
              }}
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
  return (
    <>
      <Head title="Opportunities" desc="Real brand opportunities, reviewed by the Grovyn team before they reach you." />
      <SoonPanel
        k="opps"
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
          await ws.act({ type: 'interest.survey', options: v.o, more: v.more });
          f.reset();
          ws.toast('Thank you! Your answer helps us decide what to build first.');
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
        k="automations"
        icon="↻"
        title="Instagram Automations are coming soon"
        text="Spend less time on repetitive Instagram tasks. Automate parts of your creator workflow and manage interactions more efficiently."
        extra={survey}
      />
    </>
  );
}

