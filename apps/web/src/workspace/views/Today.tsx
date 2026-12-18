// Today (legacy vToday, WS L683–760) on GET /me/today: the server groups the tasks, counts what needs the creator
// and computes the money strip and network numbers. This view only lays them out.
import { FinishedTasksModal, TaskMenu } from '../modals/edit';
import type { CSSProperties } from 'react';
import { Link } from 'react-router';
import type { SetupChecklist, Task, TodayResponse } from '@grovyn/api-client';
import { num, relDay } from '@grovyn/contracts';
import { Icon } from '@grovyn/ui';
import { client, errorMessage, keys, newKey, useApi } from '../../api';
import { useWs } from '../context';
import { Badge, Empty, FoundingBadge, Seg } from '../ui';
import { LogEnquiryModal, SetupCallModal, ShareModal, TaskNewModal } from '../modals/common';
import { EnquiryDeclineModal } from '../modals/deals';
import { InvoiceNewModal, PaymentModal, ReminderModal } from '../modals/money';
import { PlanModal } from '../modals/planner';
import { day, money } from '../data/server';

const RANGE = { focus: 'today', week: 'week', all: 'all' } as const;
const BUCKET: Record<TodayResponse['groups'][number]['bucket'], [string, string]> = {
  OVERDUE: ['Overdue', 'bd'],
  TODAY: ['Today', 'wn'],
  NEW_FOR_YOU: ['New for you', 'if'],
  NEXT_7_DAYS: ['Next 7 days', ''],
  LATER: ['Later', ''],
  WAITING: ['Waiting on brands', ''],
  NO_DATE: ['No date', ''],
};
const KIND: Record<Task['kind'], [string, string]> = {
  MANUAL: ['Task', ''],
  ENQUIRY: ['Brand enquiry', 'lm'],
  FOLLOW_UP: ['Follow-up', ''],
  DELIVERABLE: ['Deliverable', ''],
  REVISION: ['Revision', 'wn'],
  PUBLISH: ['Publish', ''],
  WAITING: ['Waiting', ''],
  RIGHTS_ENDING: ['Usage rights', 'wn'],
  EXCLUSIVITY_ENDING: ['Exclusivity', 'wn'],
  CONTENT: ['Content', ''],
  INVOICE: ['Invoice', 'wn'],
  PAYMENT: ['Payment', 'wn'],
  REMINDER: ['Reminder', ''],
  CONNECTION: ['Connection', 'if'],
  COLLAB_REQUEST: ['Collab request', 'if'],
};
const NETWORK_KINDS: Task['kind'][] = ['ENQUIRY', 'CONNECTION', 'COLLAB_REQUEST'];

export function useSetupChecklist() {
  return useApi(keys.of('getSetupChecklist'), () => client.getSetupChecklist({}));
}

export function TodayView() {
  const ws = useWs();
  const { now, ui } = ws;
  const today = useApi(keys.of('getToday', ui.tf), () => client.getToday({ query: { range: RANGE[ui.tf] } }));
  const insights = useApi(keys.of('getInsights', '30'), () => client.getInsights({ query: { days: '30' } }));
  const t = today.data;
  const h = now.getHours();
  const greet = h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
  if (today.isPending) return <p className="sm mut">Loading…</p>;
  if (!t)
    return (
      <Empty
        title="We couldn't load Today."
        sub={errorMessage(today.error)}
        action={
          <button className="btn" type="button" onClick={() => void today.refetch()}>
            Try again
          </button>
        }
      />
    );
  const cnt = t.needsYouToday;
  const nonEmpty = t.groups.filter((g) => g.items.length);
  const ins = insights.data?.totals;
  const firstName = t.displayName.split(' ')[0];

  const hello = (
    <section className="card hello">
      <div className="row btw">
        <div>
          <p className="sm" style={{ fontWeight: 700, margin: 0 }}>
            {greet}, {firstName} · {now.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}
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
  const m = t.money;
  const moneyStrip = m ? (
    <div className="money" aria-label="Money summary">
      <Link to="/app/money">
        <span>Received this month</span>
        <b>{money(m.receivedThisMonthPaise)}</b>
      </Link>
      <Link to="/app/money">
        <span>Outstanding</span>
        <b>{money(m.outstandingPaise)}</b>
      </Link>
      <Link to="/app/money">
        <span>Overdue</span>
        <b style={{ color: m.overduePaise ? 'var(--bd)' : 'inherit' }}>{money(m.overduePaise)}</b>
      </Link>
      <Link to="/app/collabs">
        <span>Won, not yet invoiced</span>
        <b>{money(m.wonNotInvoicedPaise)}</b>
      </Link>
    </div>
  ) : null;

  return (
    <div className="stack">
      {t.isDayOne ? (
        <WelcomeCard strength={t.profileStrengthPercent} />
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
              value={ui.tf}
              options={[
                ['focus', 'Today'],
                ['week', 'This week'],
                ['all', 'Everything'],
              ]}
              onChange={(v) => ws.setUi({ tf: v })}
            />
          </div>
          <button className="btn sm gh" type="button" onClick={() => ws.openModal(<FinishedTasksModal />)}>
            Finished tasks
          </button>
          {nonEmpty.length ? (
            nonEmpty.map((g) => (
              <TaskGroup key={g.bucket} title={BUCKET[g.bucket][0]} tone={BUCKET[g.bucket][1]} tasks={g.items} />
            ))
          ) : (
            <Empty
              title={t.isDayOne ? 'Your list is empty for now.' : 'You are all caught up.'}
              sub={
                t.isDayOne
                  ? 'When a brand messages you, a deadline comes up or a payment is due, it shows here automatically.'
                  : 'Follow-ups, deadlines, payments, enquiries and requests appear here automatically.'
              }
              action={
                t.isDayOne ? (
                  <button className="btn" type="button" onClick={() => ws.openModal(<TaskNewModal />)}>
                    Add your first task
                  </button>
                ) : undefined
              }
            />
          )}
        </section>
        <div className="stack">
          {t.isDayOne ? null : <SetupCard />}
          <section className="card">
            <div className="row btw">
              <h2 style={{ margin: 0 }}>Your public profile</h2>
              {ws.profile.status === 'PUBLISHED' ? (
                <Badge text="Public" tone="ok" />
              ) : (
                <Badge text="Not public" tone="dash" />
              )}
            </div>
            <div className="row mt">
              <div className="grow">
                <div className="bar">
                  <span style={{ width: t.profileStrengthPercent + '%' }} />
                </div>
              </div>
              <b className="sm">{t.profileStrengthPercent}% complete</b>
            </div>
            {ins && (ins.profileViews || ins.portfolioViews || ins.shares) ? (
              <dl className="kv mt">
                <dt>Views, 30 days</dt>
                <dd>{num(ins.profileViews)}</dd>
                <dt>Portfolio views</dt>
                <dd>{num(ins.portfolioViews)}</dd>
                <dt>Shares</dt>
                <dd>{num(ins.shares)}</dd>
              </dl>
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
            {t.network.connections || t.network.requestsToAnswer || t.network.saved ? (
              <dl className="kv">
                <dt>Connections</dt>
                <dd>{t.network.connections}</dd>
                <dt>Requests to answer</dt>
                <dd>{t.network.requestsToAnswer}</dd>
                <dt>Saved creators</dt>
                <dd>{t.network.saved}</dd>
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
          {t.activeCollaborations.length ? (
            <section className="card">
              <div className="row btw">
                <h2 style={{ margin: 0 }}>Active collaborations</h2>
                <Link className="btn sm gh" to="/app/collabs">
                  All
                </Link>
              </div>
              <ul className="list mt">
                {t.activeCollaborations.map((c) => (
                  <li
                    key={c.id}
                    style={{ cursor: 'pointer' }}
                    onClick={() => ws.openDrawer({ kind: 'collab', id: c.id }, 'overview')}
                  >
                    <div className="grow">
                      <b className="sm">{c.title}</b>
                      <div className="xs mut">
                        {c.with} · {c.approved} of {c.total} approved
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function TaskGroup({ title, tone, tasks }: { title: string; tone: string; tasks: Task[] }) {
  return (
    <>
      <div className="grp">
        {title} <Badge text={String(tasks.length)} tone={tone} />
      </div>
      {tasks.map((x) => (
        <TaskRow key={x.id} x={x} />
      ))}
    </>
  );
}

function TaskRow({ x }: { x: Task }) {
  const ws = useWs();
  const isNet = NETWORK_KINDS.includes(x.kind);
  const due = day(x.dueOn);
  const dd = due ? Math.round((due.getTime() - new Date(ws.now.toDateString() + ' 09:00').getTime()) / 864e5) : null;
  const tone = !isNet && dd !== null ? (dd < 0 ? 'bd' : dd === 0 ? 'wn' : '') : '';
  const when = isNet ? 'New' : due ? relDay(due, ws.now) : 'Waiting';
  return (
    <div className="task">
      {x.kind === 'MANUAL' ? (
        <input
          type="checkbox"
          aria-label={'Mark done: ' + x.title}
          onChange={async () => {
            await ws.run(() => client.completeTask({ id: x.id })).catch(() => undefined);
            ws.toast('Done.');
          }}
        />
      ) : null}
      <span className={'when ' + tone}>{when}</span>
      <div className="grow">
        <Badge text={KIND[x.kind][0]} tone={KIND[x.kind][1]} /> <b className="sm">{x.title}</b>
        {x.sub ? <div className="xs mut">{x.sub}</div> : null}
      </div>
      <div className="row">
        <TaskActions x={x} />
        <TaskMenu x={x} />
      </div>
    </div>
  );
}

/** The buttons for one task, chosen from its kind and source (WS L700–720). */
function TaskActions({ x }: { x: Task }) {
  const ws = useWs();
  const settings = useApi(keys.of('getSettings'), () => client.getSettings({}), { enabled: x.kind === 'FOLLOW_UP' });
  const src = x.source;
  const quiet = (p: Promise<unknown>) => p.catch(() => undefined);
  if (!src) return null;
  switch (x.kind) {
    case 'ENQUIRY':
      return (
        <>
          <button
            className="btn sm acc"
            type="button"
            onClick={() =>
              quiet(
                ws
                  .run(() => client.acceptEnquiry({ id: src.id, idempotencyKey: newKey() }))
                  .then((r) =>
                    ws.toast('Accepted. ' + r.deal.brand.name + "'s contact details are now in Brands. Reply today.")
                  )
              )
            }
          >
            Accept
          </button>
          <button className="btn sm gh" type="button" onClick={() => ws.openModal(<EnquiryDeclineModal id={src.id} />)}>
            Decline
          </button>
        </>
      );
    case 'FOLLOW_UP': {
      const days = settings.data?.followUpDays;
      return (
        <>
          <button
            className="btn sm"
            type="button"
            disabled={!days}
            onClick={() =>
              quiet(
                ws
                  .run(async () => {
                    const d = await client.getDeal({ id: src.id });
                    return client.dealFollowUpDone({ id: src.id, body: { version: d.version } });
                  })
                  .then(() => ws.toast('Logged. Next reminder in ' + days + ' days.'))
              )
            }
          >
            Done, remind me in {days ?? '…'} days
          </button>
          <button className="btn sm gh" type="button" onClick={() => ws.openDrawer({ kind: 'deal', id: src.id })}>
            Open
          </button>
        </>
      );
    }
    case 'CONTENT':
      return (
        <button className="btn sm gh" type="button" onClick={() => ws.openModal(<PlanModal id={src.id} />)}>
          Open
        </button>
      );
    case 'INVOICE':
    case 'PAYMENT':
      if (src.type === 'INVOICE')
        return (
          <>
            <button className="btn sm" type="button" onClick={() => ws.openModal(<PaymentModal id={src.id} />)}>
              Record payment
            </button>
            <button className="btn sm gh" type="button" onClick={() => ws.openModal(<ReminderModal id={src.id} />)}>
              Reminder
            </button>
          </>
        );
      if (x.collaborationId)
        return (
          <button
            className="btn sm"
            type="button"
            onClick={() => ws.openModal(<InvoiceNewModal collabId={x.collaborationId} />)}
          >
            Create invoice
          </button>
        );
      return null;
    case 'CONNECTION':
      return (
        <>
          <button
            className="btn sm"
            type="button"
            onClick={() =>
              quiet(ws.run(() => client.acceptConnectionRequest({ id: src.id })).then(() => ws.toast('Connected.')))
            }
          >
            Accept
          </button>
          <button
            className="btn sm gh"
            type="button"
            onClick={() =>
              quiet(
                ws
                  .run(() => client.declineConnectionRequest({ id: src.id }))
                  .then(() => ws.toast('Declined. They are not told.'))
              )
            }
          >
            Decline
          </button>
        </>
      );
    case 'COLLAB_REQUEST':
      return (
        <button className="btn sm" type="button" onClick={() => ws.go('requests')}>
          Respond
        </button>
      );
    default:
      if (x.collaborationId) {
        const terms = x.kind === 'RIGHTS_ENDING' || x.kind === 'EXCLUSIVITY_ENDING';
        return (
          <button
            className="btn sm gh"
            type="button"
            onClick={() => ws.openDrawer({ kind: 'collab', id: x.collaborationId! }, terms ? 'terms' : 'dels')}
          >
            {terms ? 'Review' : 'Open'}
          </button>
        );
      }
      if (src.type === 'DEAL')
        return (
          <button className="btn sm gh" type="button" onClick={() => ws.openDrawer({ kind: 'deal', id: src.id })}>
            Open
          </button>
        );
      return null;
  }
}

/** Where each setup step takes the creator, and its button. */
const SETUP_GO: Record<SetupChecklist['items'][number]['key'], [string, string]> = {
  PROFILE_COMPLETE: ['profile', 'Finish profile'],
  FEATURE_THREE: ['portfolio', 'Add work'],
  SHARE_LINK: ['share', 'Share'],
  FIRST_BRAND_OR_DEAL: ['log-enquiry', 'Log one'],
  SETUP_CALL: ['setup-call', 'Book'],
};

function SetupCard() {
  const ws = useWs();
  const r = useSetupChecklist();
  const s = r.data;
  if (!s || s.hidden) return null;
  return (
    <section className="card setup">
      <div className="row btw">
        <h2 style={{ margin: 0 }}>Your founding setup</h2>
        <FoundingBadge show={!!ws.profile.foundingBadgeAt} />
      </div>
      <div className="row mt">
        <div className="grow">
          <div className="bar">
            <span style={{ width: (s.total ? (s.doneCount / s.total) * 100 : 0) + '%' }} />
          </div>
        </div>
        <b className="sm">
          {s.doneCount} of {s.total}
        </b>
      </div>
      <div className="mt">
        {s.items.map((x) => (
          <div className="item" key={x.key}>
            <span className={'tick' + (x.done ? ' on' : '')} aria-hidden="true">
              {x.done ? '✓' : ''}
            </span>
            <span className={'grow' + (x.done ? ' mut' : '')}>
              {x.label}
              {x.done ? <span className="sr-only"> (done)</span> : null}
            </span>
            {x.done ? null : <SetupGo target={SETUP_GO[x.key][0]} label={SETUP_GO[x.key][1]} />}
          </div>
        ))}
      </div>
      {s.allDone ? (
        <div className="row mt">
          <span className="sm grow">All done. You&apos;re ready to get discovered.</span>
          <button
            className="btn sm gh"
            type="button"
            onClick={() => void ws.run(() => client.hideSetupChecklist({})).catch(() => undefined)}
          >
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
        else if (target === 'log-enquiry') ws.openModal(<LogEnquiryModal />);
        else ws.go(target);
      }}
    >
      {label}
    </button>
  );
}

function WelcomeCard({ strength }: { strength: number }) {
  const ws = useWs();
  const setup = useSetupChecklist().data;
  const done = (k: SetupChecklist['items'][number]['key']) => !!setup?.items.find((i) => i.key === k)?.done;
  const steps: [string, string, boolean, string, string][] = [
    [
      'Build your profile',
      'Add a headline, a few lines about you and what you offer. Brands decide in seconds.',
      strength >= 60,
      'profile',
      'Build my profile',
    ],
    [
      'Add your best work',
      'Link 3 Reels, videos or photos you are proud of. Quality beats quantity.',
      done('FEATURE_THREE'),
      'portfolio',
      'Add my work',
    ],
    [
      'Share your link',
      'Put it in your Instagram bio and send it on WhatsApp so brands can find you.',
      done('SHARE_LINK'),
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
        <FoundingBadge show={!!ws.profile.foundingBadgeAt} />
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
