import type { CSSProperties } from 'react';
import { Link } from 'react-router';
import { dayDiff, inr, num, relDay, type TaskAction, type TodayTask } from '@grovyn/contracts';
import { Icon } from '@grovyn/ui';
import { useWs } from '../context';
import { Badge, Empty, FoundingBadge, Seg } from '../ui';
import { LogEnquiryModal, SetupCallModal, ShareModal, TaskNewModal } from '../modals/common';
import { EnquiryDeclineModal } from '../modals/deals';
import { InvoiceNewModal, PaymentModal, ReminderModal } from '../modals/money';
import { PlanModal } from '../modals/planner';

export function TodayView() {
  const ws = useWs();
  const { S, M, now, ui } = ws;
  const h = now.getHours();
  const greet = h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
  const dayOne = M.isDayOne();
  const t = M.allTasks();
  const isNet = M.isNetworkTask;
  const by = (a: TodayTask, b: TodayTask) => a.due!.getTime() - b.due!.getTime();
  const od = t.filter((x) => x.due && dayDiff(x.due, now) < 0 && !isNet(x)).sort(by);
  const net = t.filter(isNet);
  const td = t.filter((x) => x.due && dayDiff(x.due, now) === 0 && !isNet(x));
  const wk = t.filter((x) => x.due && dayDiff(x.due, now) > 0 && dayDiff(x.due, now) <= 7 && !isNet(x)).sort(by);
  const later = t.filter((x) => x.due && dayDiff(x.due, now) > 7 && !isNet(x)).sort(by);
  const wait = t.filter((x) => !x.due);
  const f = ui.tf;
  const groups: [string, TodayTask[], string][] = [
    ['Overdue', od, 'bd'],
    ['Today', td, 'wn'],
    ['New for you', net, 'if'],
  ];
  if (f !== 'focus') groups.push(['Next 7 days', wk, '']);
  if (f === 'all') groups.push(['Later', later, '']);
  groups.push(['Waiting on brands', wait, '']);
  const cnt = od.length + td.length + net.length;
  const st = M.strength();
  const views30 = S.insights.dailyViews.slice(-30).reduce((a, v) => a + v, 0);
  const m = M.moneyNow();
  const activeC = S.collabs.filter((c) => ['Not started', 'In production', 'Waiting on brand'].includes(c.status));
  const nonEmpty = groups.filter((g) => g[1].length);

  const hello = (
    <section className="card hello">
      <div className="row btw">
        <div>
          <p className="sm" style={{ fontWeight: 700, margin: 0 }}>
            {greet}, {S.me.name.split(' ')[0]} ·{' '}
            {now.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}
          </p>
          <h2>{cnt ? cnt + ' thing' + (cnt > 1 ? 's' : '') + ' need you today.' : 'Nothing urgent today.'}</h2>
          <span className="motto">Dikho. Judo. Kamao.</span>
        </div>
        <div className="row">
          <button className="btn pri" type="button" onClick={() => ws.openModal(<LogEnquiryModal />)}>
            <Icon name="plus" size={15} />
            Log an enquiry
          </button>
          <button className="btn" type="button" onClick={() => ws.openModal(<TaskNewModal />)}>
            Add a task
          </button>
        </div>
      </div>
    </section>
  );
  const moneyStrip = M.hasMoney() ? (
    <div className="money" aria-label="Money summary">
      <Link to="/app/money">
        <span>Received this month</span>
        <b>{inr(m.received)}</b>
      </Link>
      <Link to="/app/money">
        <span>Outstanding</span>
        <b>{inr(m.outstanding)}</b>
      </Link>
      <Link to="/app/money">
        <span>Overdue</span>
        <b style={{ color: m.overdue ? 'var(--bd)' : 'inherit' }}>{inr(m.overdue)}</b>
      </Link>
      <Link to="/app/collabs">
        <span>Won, not yet invoiced</span>
        <b>{inr(m.expected)}</b>
      </Link>
    </div>
  ) : null;

  return (
    <div className="stack">
      {dayOne ? (
        <WelcomeCard />
      ) : (
        <>
          {hello}
          {moneyStrip}
        </>
      )}
      <div className="split">
        <section className="card">
          <div className="row btw">
            <h2 style={{ margin: 0 }}>What needs you</h2>
            <Seg
              value={f}
              options={[
                ['focus', 'Today'],
                ['week', 'This week'],
                ['all', 'Everything'],
              ]}
              onChange={(v) => ws.setUi({ tf: v })}
            />
          </div>
          {nonEmpty.length ? (
            nonEmpty.map((g) => <TaskGroup key={g[0]} title={g[0]} tone={g[2]} tasks={g[1]} />)
          ) : (
            <Empty
              title={dayOne ? 'Your list is empty for now.' : 'You are all caught up.'}
              sub={
                dayOne
                  ? 'When a brand messages you, a deadline comes up or a payment is due, it shows here automatically.'
                  : 'Follow-ups, deadlines, payments, enquiries and requests appear here automatically.'
              }
              action={
                dayOne ? (
                  <button className="btn" type="button" onClick={() => ws.openModal(<TaskNewModal />)}>
                    Add your first task
                  </button>
                ) : undefined
              }
            />
          )}
        </section>
        <div className="stack">
          {dayOne ? null : <SetupCard />}
          <section className="card">
            <div className="row btw">
              <h2 style={{ margin: 0 }}>Your public profile</h2>
              <Badge text="Public" tone="ok" />
            </div>
            <div className="row mt">
              <div className="grow">
                <div className="bar">
                  <span style={{ width: st.p + '%' }} />
                </div>
              </div>
              <b className="sm">{st.p}% complete</b>
            </div>
            {views30 ? (
              <>
                <dl className="kv mt">
                  <dt>Views, 30 days</dt>
                  <dd>{num(views30)}</dd>
                  <dt>Portfolio views</dt>
                  <dd>{num(S.insights.portfolioViews[30])}</dd>
                  <dt>Shares</dt>
                  <dd>{num(S.insights.shares[30])}</dd>
                </dl>
                {S.insights.sample ? (
                  <p className="xs mut mt">Sample numbers. Grovyn counts real profile views and shares after launch.</p>
                ) : null}
              </>
            ) : (
              <p className="sm mut mt">No views yet. Share your link and your first visitors will show up here.</p>
            )}
            <div className="row mt">
              <button className="btn sm" type="button" onClick={() => ws.openModal(<ShareModal />)}>
                <Icon name="share" size={13} />
                Share profile
              </button>
              <Link className="btn sm gh" to="/app/profile">
                Edit
              </Link>
              <Link className="btn sm gh" to="/app/insights">
                Insights
              </Link>
            </div>
          </section>
          <section className="card">
            <h2>Your network</h2>
            {S.conn.connected.length || S.conn.incoming.length || S.conn.saved.length ? (
              <dl className="kv">
                <dt>Connections</dt>
                <dd>{S.conn.connected.length}</dd>
                <dt>Requests to answer</dt>
                <dd>{S.conn.incoming.length + M.pendingCollabIn()}</dd>
                <dt>Saved creators</dt>
                <dd>{S.conn.saved.length}</dd>
              </dl>
            ) : (
              <p className="sm mut">Find photographers, editors and creators near you to work with.</p>
            )}
            <div className="row mt">
              <Link className="btn sm" to="/app/discover">
                Discover creators
              </Link>
              <Link className="btn sm gh" to="/app/network">
                My network
              </Link>
            </div>
          </section>
          {activeC.length ? (
            <section className="card">
              <div className="row btw">
                <h2 style={{ margin: 0 }}>Active collaborations</h2>
                <Link className="btn sm gh" to="/app/collabs">
                  All
                </Link>
              </div>
              <ul className="list mt">
                {activeC.map((c) => {
                  const done = c.dels.filter((x) => ['Approved', 'Published'].includes(x.st)).length;
                  return (
                    <li
                      key={c.id}
                      style={{ cursor: 'pointer' }}
                      onClick={() => ws.openDrawer({ kind: 'collab', id: c.id }, 'overview')}
                    >
                      <div className="grow">
                        <b className="sm">{c.title}</b>
                        <div className="xs mut">
                          {M.collabName(c)} · {done} of {c.dels.length} approved
                        </div>
                      </div>
                      <Badge text={c.status} tone={c.status === 'Waiting on brand' ? 'wn' : ''} />
                    </li>
                  );
                })}
              </ul>
            </section>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function TaskGroup({ title, tone, tasks }: { title: string; tone: string; tasks: TodayTask[] }) {
  return (
    <>
      <div className="grp">
        {title} <Badge text={String(tasks.length)} tone={tone} />
      </div>
      {tasks.map((x, i) => (
        <TaskRow key={x.k + i + x.title} x={x} />
      ))}
    </>
  );
}

function TaskRow({ x }: { x: TodayTask }) {
  const ws = useWs();
  const { M, now } = ws;
  const isNet = M.isNetworkTask(x);
  const tone =
    x.due && dayDiff(x.due, now) < 0 && !isNet ? 'bd' : x.due && dayDiff(x.due, now) === 0 && !isNet ? 'wn' : '';
  const when = isNet ? 'New' : x.due ? relDay(x.due, now) : 'Waiting';
  return (
    <div className="task">
      {x.manual ? (
        <input
          type="checkbox"
          aria-label={'Mark done: ' + x.title}
          onChange={async () => {
            await ws.act({ type: 'task.complete', id: x.manual! });
            ws.toast('Done.');
          }}
        />
      ) : null}
      <span className={'when ' + tone}>{when}</span>
      <div className="grow">
        <Badge text={x.k} tone={x.tone} /> <b className="sm">{x.title}</b>
        <div className="xs mut">{x.sub}</div>
      </div>
      <div className="row">
        {x.actions.map((a, i) => (
          <TaskActionButton key={i} a={a} />
        ))}
      </div>
    </div>
  );
}

function TaskActionButton({ a }: { a: TaskAction }) {
  const ws = useWs();
  switch (a.kind) {
    case 'enq-accept':
      return (
        <button
          className="btn sm acc"
          type="button"
          onClick={async () => {
            const r = await ws.act({ type: 'enquiry.accept', id: a.id });
            ws.toast('Accepted. ' + (r.brandName ?? '') + "'s contact details are now in Brands. Reply today.");
          }}
        >
          Accept
        </button>
      );
    case 'enq-decline':
      return (
        <button className="btn sm gh" type="button" onClick={() => ws.openModal(<EnquiryDeclineModal id={a.id} />)}>
          Decline
        </button>
      );
    case 'log-fu':
      return (
        <button
          className="btn sm"
          type="button"
          onClick={async () => {
            await ws.act({ type: 'deal.followUpDone', id: a.id });
            ws.toast('Logged. Next reminder in ' + ws.S.set.followDays + ' days.');
          }}
        >
          Done, remind me in {a.days} days
        </button>
      );
    case 'deal':
      return (
        <button className="btn sm gh" type="button" onClick={() => ws.openDrawer({ kind: 'deal', id: a.id })}>
          Open
        </button>
      );
    case 'collab':
      return (
        <button className="btn sm gh" type="button" onClick={() => ws.openDrawer({ kind: 'collab', id: a.id }, a.tab)}>
          {a.tab === 'terms' ? 'Review' : 'Open'}
        </button>
      );
    case 'inv-new':
      return (
        <button className="btn sm" type="button" onClick={() => ws.openModal(<InvoiceNewModal collabId={a.collab} />)}>
          Create invoice
        </button>
      );
    case 'plan':
      return (
        <button className="btn sm gh" type="button" onClick={() => ws.openModal(<PlanModal id={a.id} />)}>
          Open
        </button>
      );
    case 'inv-pay':
      return (
        <button className="btn sm" type="button" onClick={() => ws.openModal(<PaymentModal id={a.id} />)}>
          Record payment
        </button>
      );
    case 'inv-rem':
      return (
        <button className="btn sm gh" type="button" onClick={() => ws.openModal(<ReminderModal id={a.id} />)}>
          Reminder
        </button>
      );
    case 'conn-accept':
      return (
        <button
          className="btn sm"
          type="button"
          onClick={async () => {
            const r = await ws.act({ type: 'connection.accept', id: a.id });
            ws.toast('Connected with ' + (r.personName ?? '') + '.');
          }}
        >
          Accept
        </button>
      );
    case 'conn-decline':
      return (
        <button
          className="btn sm gh"
          type="button"
          onClick={async () => {
            await ws.act({ type: 'connection.decline', id: a.id });
            ws.toast('Declined. They are not told.');
          }}
        >
          Decline
        </button>
      );
    case 'go':
      return (
        <button className="btn sm" type="button" onClick={() => ws.go(a.route)}>
          Respond
        </button>
      );
  }
}

function SetupCard() {
  const ws = useWs();
  const { S, M } = ws;
  if (S.setup.hidden) return null;
  const items = M.setupItems();
  const done = items.filter((x) => x[1]).length;
  return (
    <section className="card setup">
      <div className="row btw">
        <h2 style={{ margin: 0 }}>Your founding setup</h2>
        <FoundingBadge show={S.me.founding} />
      </div>
      <div className="row mt">
        <div className="grow">
          <div className="bar">
            <span style={{ width: (done / items.length) * 100 + '%' }} />
          </div>
        </div>
        <b className="sm">
          {done} of {items.length}
        </b>
      </div>
      <div className="mt">
        {items.map((x) => (
          <div className="item" key={x[0]}>
            <span className={'tick' + (x[1] ? ' on' : '')} aria-hidden="true">
              {x[1] ? '✓' : ''}
            </span>
            <span className={'grow' + (x[1] ? ' mut' : '')}>
              {x[0]}
              {x[1] ? <span className="sr-only"> (done)</span> : null}
            </span>
            {x[1] ? null : <SetupGo target={x[2]} label={x[3]} />}
          </div>
        ))}
      </div>
      {done === items.length ? (
        <div className="row mt">
          <span className="sm grow">All done. You&apos;re ready to get discovered.</span>
          <button className="btn sm gh" type="button" onClick={() => ws.act({ type: 'setup.hide' })}>
            Hide
          </button>
        </div>
      ) : (
        <p className="xs mut mt">Founding creators get a free setup with our team, in person or on a call.</p>
      )}
    </section>
  );
}

function SetupGo({
  target,
  label,
  className = 'btn sm',
  style,
}: {
  target: string;
  label: string;
  className?: string;
  style?: CSSProperties;
}) {
  const ws = useWs();
  return (
    <button
      className={className}
      type="button"
      style={style}
      onClick={() => {
        if (target === 'share') ws.openModal(<ShareModal />);
        else if (target === 'setup-call') ws.openModal(<SetupCallModal />);
        else ws.go(target);
      }}
    >
      {label}
    </button>
  );
}

function WelcomeCard() {
  const ws = useWs();
  const { S, M } = ws;
  const st = M.strength();
  const steps: [string, string, boolean, string, string][] = [
    [
      'Build your profile',
      'Add a headline, a few lines about you and what you offer. Brands decide in seconds.',
      st.p >= 60,
      'profile',
      'Build my profile',
    ],
    [
      'Add your best work',
      'Link 3 Reels, videos or photos you are proud of. Quality beats quantity.',
      S.work.filter((w) => w.feat).length >= 3,
      'portfolio',
      'Add my work',
    ],
    [
      'Share your link',
      'Put it in your Instagram bio and send it on WhatsApp so brands can find you.',
      S.setup.shared,
      'share',
      'Share my link',
    ],
  ];
  return (
    <section className="card welcome">
      <div className="row btw" style={{ alignItems: 'flex-start' }}>
        <div>
          <p className="sm" style={{ margin: 0, color: 'var(--lime)', fontWeight: 700 }}>
            Welcome to Grovyn · your profile is live
          </p>
          <h2 style={{ margin: '4px 0 0' }}>Let&apos;s get you discovered.</h2>
          <p className="mut sm" style={{ margin: '6px 0 0' }}>
            Three steps to start. The rest of your workspace fills up as you work.
          </p>
        </div>
        <FoundingBadge show={S.me.founding} />
      </div>
      <div className="wsteps">
        {steps.map((s, i) => (
          <div className={'wstep' + (s[2] ? ' done' : '')} key={s[0]}>
            <span className="n">{s[2] ? '✓' : '0' + (i + 1)}</span>
            <b>{s[0]}</b>
            <span className="sm mut">{s[1]}</span>
            {s[2] ? (
              <span className="sm" style={{ color: 'var(--lime)', marginTop: 'auto' }}>
                Done
              </span>
            ) : (
              <SetupGo
                target={s[3]}
                label={s[4]}
                className="btn sm acc"
                style={{ marginTop: 'auto', alignSelf: 'flex-start' }}
              />
            )}
          </div>
        ))}
      </div>
      <div className="row mt">
        <button className="btn sm ghl" type="button" onClick={() => ws.openModal(<LogEnquiryModal />)}>
          Already talking to a brand? Log it
        </button>
        <button className="btn sm ghl" type="button" onClick={() => ws.openModal(<SetupCallModal />)}>
          <Icon name="phone" size={13} />
          Book your free setup call
        </button>
      </div>
    </section>
  );
}
