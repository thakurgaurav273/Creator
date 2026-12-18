// Review queue (legacy vReview) on /admin/applications: list by tab, detail, rubric, notes, history and decisions.
// Every decision sends the application's version; the server decides which actions are allowed (allowedActions).
import { useEffect, useMemo, useRef, useState } from 'react';
import type { AdminApplicationDetail, AdminApplicationSummary, RejectRequest } from '@grovyn/api-client';
import { REJECTION_REASON_LABELS } from '@grovyn/contracts';
import type { RqTabKey } from '../types';
import { age, fDT, H, ini, W } from '../utils/helpers';
import { Icon } from '../components/Icon';
import { Badge, EmptyState, ModalShell, SegControl, StatusBadge } from '../components/Primitives';
import { at, client, errorMessage, keys, useApi } from '../api';
import { useConsole } from '../console';
import { useRouteQuery } from '../App';

const TAB_LABEL: Record<RqTabKey, string> = { NEW: 'New', REVIEW: 'In review', INFO: 'Info requested', DONE: 'Decided' };

export function ReviewQueueView() {
  const c = useConsole();
  const routeQuery = useRouteQuery();
  const [tab, setTab] = useState<RqTabKey>('NEW');
  const [q, setQ] = useState('');
  const [term, setTerm] = useState('');
  const [cat, setCat] = useState('');
  const [selId, setSelId] = useState<string | null>(routeQuery.get('sel'));
  const [bulk, setBulk] = useState<string[]>([]);
  const searchRef = useRef<HTMLInputElement>(null);
  const detailRef = useRef<HTMLElement>(null);
  const canDecide = c.can('decide');
  useEffect(() => {
    const t = window.setTimeout(() => setTerm(q.trim()), 250);
    return () => window.clearTimeout(t);
  }, [q]);
  useEffect(() => {
    const s = routeQuery.get('sel');
    if (s) setSelId(s);
  }, [routeQuery]);

  const ref = useApi(keys.of('getPublicReference'), () => client.getPublicReference({}), { staleTime: Infinity });
  const counts = useApi(keys.of('getAdminOverview', 'badges'), () => client.getAdminOverview({}));
  const list = useApi(keys.of('listApplications', tab, term, cat), () =>
    client.listApplications({
      query: { tab, limit: 100, ...(term ? { q: term } : {}), ...(cat ? { category: cat } : {}) },
    })
  );
  const items = list.data?.items ?? [];
  const selected = items.find((a) => a.id === selId) ?? (selId ? null : (items[0] ?? null));
  const effectiveId = selected?.id ?? selId;
  const detail = useApi(keys.of('getApplication', effectiveId), () => client.getApplication({ id: effectiveId! }), {
    enabled: !!effectiveId,
  });
  const d = detail.data;

  const select = (id: string) => {
    setSelId(id);
    if (window.innerWidth < 1100) requestAnimationFrame(() => detailRef.current?.scrollIntoView({ behavior: 'smooth' }));
  };

  // Keyboard: J/K move, M assign me, S start, A approve, I ask, R reject, / search.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = ((e.target as HTMLElement)?.tagName || '').toLowerCase();
      if (['input', 'textarea', 'select'].includes(tag) || e.ctrlKey || e.metaKey || e.altKey) return;
      if (document.querySelector('.modal-backdrop')) return;
      const idx = items.findIndex((a) => a.id === effectiveId);
      const k = e.key.toLowerCase();
      if (k === 'j' || k === 'k') {
        const next = items[Math.min(items.length - 1, Math.max(0, idx + (k === 'j' ? 1 : -1)))];
        if (next) select(next.id);
      } else if (k === '/') {
        e.preventDefault();
        searchRef.current?.focus();
      } else if (d && canDecide) {
        if (k === 'm') void assign(d, c.me.id);
        else if (k === 's' && d.allowedActions.includes('START_REVIEW')) void start(d);
        else if (k === 'a' && d.allowedActions.includes('APPROVE')) c.openModal(<ApproveModal a={d} />);
        else if (k === 'i' && d.allowedActions.includes('REQUEST_INFO')) c.openModal(<AskModal a={d} />);
        else if (k === 'r' && d.allowedActions.includes('REJECT')) c.openModal(<RejectModal a={d} />);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const assign = (a: { id: string; version: number }, staffId: string | null) =>
    c
      .run(() => client.assignApplication({ id: a.id, body: { version: a.version, staffId } }))
      .then(() => c.toast(staffId ? 'Assigned.' : 'Unassigned.'))
      .catch(() => undefined);
  const start = (a: { id: string; version: number }) =>
    c
      .run(() => client.startReview({ id: a.id, body: { version: a.version } }))
      .then(() => c.toast('Review started.'))
      .catch(() => undefined);

  const bulkRun = async (what: 'assign' | 'start') => {
    const chosen = items.filter((a) => bulk.includes(a.id));
    let done = 0;
    for (const a of chosen) {
      try {
        if (what === 'assign') await client.assignApplication({ id: a.id, body: { version: a.version, staffId: c.me.id } });
        else if (a.status === 'SUBMITTED') await client.startReview({ id: a.id, body: { version: a.version } });
        done++;
      } catch {
        /* counted below */
      }
    }
    await c.run(async () => undefined);
    c.toast(
      `${done} of ${chosen.length} ${what === 'assign' ? 'assigned to you' : 'moved to In review'}.` +
        (done < chosen.length ? ' Some changed meanwhile; reload them.' : '')
    );
    setBulk([]);
  };

  const ageBadge = (a: AdminApplicationSummary) => {
    const sub = at(a.submittedAt)!;
    const h = (c.now.getTime() - sub.getTime()) / H;
    const cls = a.status === 'SUBMITTED' ? (h > 48 ? 'bd' : h > 24 ? 'wn' : '') : '';
    return <Badge text={age(sub, c.now)} cls={cls} />;
  };
  const b = counts.data?.backlog;
  const tabCount = (t: RqTabKey) =>
    t === 'NEW' ? b?.newApplications : t === 'REVIEW' ? b?.underReview : t === 'INFO' ? b?.awaitingCreatorInfo : undefined;

  return (
    <>
      <div className="row btw" style={{ margin: '-6px 0 14px' }}>
        <SegControl
          value={tab}
          options={(['NEW', 'REVIEW', 'INFO', 'DONE'] as RqTabKey[]).map((t) => [
            t,
            TAB_LABEL[t] + (tabCount(t) !== undefined ? ` ${tabCount(t)}` : ''),
          ])}
          onChange={(t) => {
            setTab(t);
            setBulk([]);
            setSelId(null);
          }}
        />
        <span className="xs mut only-w">
          <span className="kbd">J</span>
          <span className="kbd">K</span> move · <span className="kbd">M</span> assign me · <span className="kbd">S</span>{' '}
          start · <span className="kbd">A</span> approve · <span className="kbd">I</span> ask ·{' '}
          <span className="kbd">R</span> reject · <span className="kbd">/</span> search
        </span>
      </div>

      <div className="rq">
        <section className="card flush">
          <div style={{ padding: '12px 14px', borderBottom: '1px solid var(--ln)' }} className="row">
            <input
              ref={searchRef}
              className="in grow"
              placeholder="Name, email or reference"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              aria-label="Search applications"
            />
            <select
              className="in"
              style={{ width: 'auto', maxWidth: '100%' }}
              value={cat}
              onChange={(e) => setCat(e.target.value)}
              aria-label="Category"
            >
              <option value="">All categories</option>
              {(ref.data?.categories ?? []).map((x) => (
                <option key={x.slug} value={x.label}>
                  {x.label}
                </option>
              ))}
            </select>
          </div>

          {bulk.length > 0 && (
            <div
              className="row"
              style={{ padding: '8px 14px', background: 'var(--sf2)', borderBottom: '1px solid var(--ln)' }}
            >
              <b className="sm">{bulk.length} selected</b>
              <button className="btn sm" type="button" disabled={!canDecide} onClick={() => void bulkRun('assign')}>
                Assign to me
              </button>
              <button className="btn sm" type="button" disabled={!canDecide} onClick={() => void bulkRun('start')}>
                Start review
              </button>
              <button className="btn sm gh" type="button" onClick={() => setBulk([])}>
                Clear
              </button>
            </div>
          )}

          <div className="ql">
            {list.isPending ? (
              <p className="sm mut" style={{ padding: 14 }}>
                Loading…
              </p>
            ) : list.isError ? (
              <EmptyState title="We couldn't load the queue." sub={errorMessage(list.error)} />
            ) : items.length ? (
              items.map((a) => (
                <div
                  key={a.id}
                  className="qi"
                  aria-current={effectiveId === a.id ? 'true' : 'false'}
                  onClick={(e) => {
                    if ((e.target as HTMLElement).tagName === 'INPUT') return;
                    select(a.id);
                  }}
>
                  {tab === 'NEW' && (
                    <input
                      type="checkbox"
                      aria-label={`Select ${a.fullName}`}
                      checked={bulk.includes(a.id)}
                      onChange={() => setBulk((x) => (x.includes(a.id) ? x.filter((y) => y !== a.id) : [...x, a.id]))}
                    />
                  )}
                  <div
                    className="grow"
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        select(a.id);
                      }
                    }}
                  >
                    <div className="row btw">
                      <b className="sm">{a.fullName}</b>
                      {ageBadge(a)}
                    </div>
                    <div className="xs mut">
                      {a.category} · {a.location}
                    </div>
                    <div className="row" style={{ marginTop: 4, gap: 4 }}>
                      {tab === 'DONE' && <StatusBadge status={a.status} />}
                      {a.assignee && <Badge text={a.assignee.name} cls="nd" />}
                      {!a.emailConfirmed && <Badge text="Email not confirmed" cls="dash" />}
                      {a.possibleDuplicateOf && <Badge text="Check duplicate" cls="wn" />}
                      {a.creatorReplied && a.status === 'INFO_REQUESTED' && <Badge text="Creator replied" cls="ok" />}
                    </div>
                  </div>
                </div>
              ))
            ) : (
              <EmptyState title="The queue is clear." />
            )}
          </div>
        </section>

        {d ? (
          <Detail key={d.id} a={d} detailRef={detailRef} onAssign={assign} onStart={start} />
        ) : (
          <section className="card" ref={detailRef}>
            {detail.isFetching ? (
              <p className="sm mut">Loading…</p>
            ) : (
              <EmptyState title="Nothing selected." sub="Pick an application from the list." />
            )}
          </section>
        )}
      </div>
    </>
  );
}

function Detail({
  a,
  detailRef,
  onAssign,
  onStart,
}: {
  a: AdminApplicationDetail;
  detailRef: React.RefObject<HTMLElement | null>;
  onAssign: (a: { id: string; version: number }, staffId: string | null) => Promise<unknown>;
  onStart: (a: { id: string; version: number }) => Promise<unknown>;
}) {
  const c = useConsole();
  const canDecide = c.can('decide');
  const [note, setNote] = useState('');
  const staff = useApi(keys.of('listStaff'), () => client.listStaff({}), { enabled: c.can('super') });
  const sub = at(a.submittedAt)!;
  const allowed = new Set(a.allowedActions);
  // Ticks are written one after another, each with the version the server returned for the previous one, so quick
  // successive clicks never collide. The box shows the new state at once; the server's copy replaces it when idle.
  const rubricNow = useRef({ version: a.version, checked: Object.fromEntries(a.rubric.map((r) => [r.key, r.checked])) });
  const tickQueue = useRef<Promise<unknown>>(Promise.resolve());
  const ticking = useRef(0);
  const [shown, setShown] = useState<Record<string, boolean>>({});
  useEffect(() => {
    if (ticking.current > 0) return;
    rubricNow.current = { version: a.version, checked: Object.fromEntries(a.rubric.map((r) => [r.key, r.checked])) };
    setShown({});
  }, [a.version, a.rubric]);
  const tick = (key: string, value: boolean) => {
    setShown((s) => ({ ...s, [key]: value }));
    ticking.current++;
    tickQueue.current = tickQueue.current
      .then(async () => {
        const next = { ...rubricNow.current.checked, [key]: value };
        const res = await c.run(() => client.setApplicationRubric({ id: a.id, body: { version: rubricNow.current.version, checked: next } }));
        rubricNow.current = { version: res.version, checked: Object.fromEntries(res.rubric.map((r) => [r.key, r.checked])) };
      })
      .catch(() => {
        // The write failed (the console showed why): fall back to the server's copy.
        setShown({});
      })
      .finally(() => {
        ticking.current--;
        if (ticking.current === 0) setShown({});
      });
  };
  const rubric = a.rubric.map((r) => ({ ...r, checked: shown[r.key] ?? r.checked }));
  const checked = rubric.filter((r) => r.checked).length;
  // While a tick is being saved this copy of the application has an old version, so a decision would be refused.
  const saving = Object.keys(shown).length > 0;
  const link = a.otherLink ? (/^https?:\/\//.test(a.otherLink) ? a.otherLink : `https://${a.otherLink}`) : '';
  const ig = (a.instagram ?? '').replace(/^@/, '');
  const assignees = useMemo(() => {
    const list = (staff.data?.items ?? []).filter((s) => s.status === 'ACTIVE').map((s) => ({ id: s.id, name: s.name }));
    if (!list.some((s) => s.id === c.me.id)) list.unshift({ id: c.me.id, name: c.me.name + ' (me)' });
    if (a.assignee && !list.some((s) => s.id === a.assignee!.id)) list.push(a.assignee);
    return list;
  }, [staff.data, c.me, a.assignee]);
  const addNote = () => {
    const t = note.trim();
    if (!t) return;
    void c
      .run(() => client.addApplicationNote({ id: a.id, body: { body: t } }))
      .then(() => setNote(''))
      .catch(() => undefined);
  };
  return (
    <section className="card" ref={detailRef}>
      <div className="row btw">
        <div className="row">
          <div className="av">{ini(a.fullName)}</div>
          <div>
            <h2 style={{ margin: 0, fontSize: '1.1rem' }}>{a.fullName}</h2>
            <span className="xs mut">
              {a.reference} · submitted {fDT(sub)} ({age(sub, c.now)} ago)
            </span>
          </div>
        </div>
        <div className="row">
          <StatusBadge status={a.status} />
          <select
            className="in"
            style={{ width: 'auto' }}
            value={a.assignee?.id ?? ''}
            disabled={!canDecide}
            onChange={(e) => void onAssign(a, e.target.value || null)}
            aria-label="Assigned reviewer"
          >
            <option value="">Unassigned</option>
            {assignees.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="g2 mt">
        <dl className="kv">
          <dt>Email</dt>
          <dd>
            {a.email} {a.emailConfirmed ? <Badge text="Confirmed" cls="ok" /> : <Badge text="Not confirmed" cls="dash" />}
          </dd>
          <dt>Category</dt>
          <dd>{a.category}</dd>
          <dt>Location</dt>
          <dd>{[a.city, a.location].filter(Boolean).join(' · ')}</dd>
          <dt>What they make</dt>
          <dd>{a.intro ?? '–'}</dd>
          <dt>Allowed next</dt>
          <dd className="xs">
            {a.allowedActions.length
              ? a.allowedActions.map(W).join(', ')
              : 'None. Account actions are on the creator record.'}
          </dd>
        </dl>

        <div>
          {ig ? (
            <a className="att" href={`https://instagram.com/${encodeURIComponent(ig)}`} target="_blank" rel="noopener noreferrer">
              <Icon name="link" />
              <span className="grow">
                <b className="sm">Instagram</b>
                <br />
                <span className="xs mut">@{ig}</span>
              </span>
              <Icon name="ext" size={14} />
            </a>
          ) : null}
          {link ? (
            <a className="att" href={link} target="_blank" rel="noopener noreferrer">
              <Icon name="link" />
              <span className="grow">
                <b className="sm">Other link</b>
                <br />
                <span className="xs mut">{a.otherLink}</span>
              </span>
              <Icon name="ext" size={14} />
            </a>
          ) : (
            <p className="xs mut">No other link shared.</p>
          )}
          <p className="xs mut">Links open the applicant&apos;s own pages. Nothing is checked automatically.</p>
        </div>
      </div>

      {a.possibleDuplicateOf && (
        <div className="flag w">
          <Icon name="alert" />
          <span>
            Looks like another application ({a.possibleDuplicateOf}). This is a weak signal: use it to look closer, and
            never reject on it alone.
          </span>
        </div>
      )}

      {!a.emailConfirmed && (
        <div className="flag w">
          <Icon name="mail" />
          <span className="grow">Email not confirmed. Approval stays blocked until the applicant confirms.</span>
          <button
            className="btn sm"
            type="button"
            onClick={() =>
              void c
                .run(() => client.resendApplicationConfirmation({ id: a.id }))
                .then(() => c.toast('Confirmation link sent again.'))
                .catch(() => undefined)
            }
          >
            Resend link
          </button>
        </div>
      )}

      {a.informationRequest && (
        <>
          <h4>Information request</h4>
          <div className={`flag ${a.informationRequest.response ? 'o' : 'n'}`}>
            <span>
              <b>Asked:</b> {a.informationRequest.message}
              <br />
              {a.informationRequest.response ? (
                <>
                  <b>Reply:</b> {a.informationRequest.response.displayName}, {a.informationRequest.response.city} ·{' '}
                  {a.informationRequest.response.link}
                  {a.informationRequest.response.note ? ' · ' + a.informationRequest.response.note : ''}
                </>
              ) : (
                <i>Waiting for the creator ({age(at(a.informationRequest.requestedAt)!, c.now)}).</i>
              )}
            </span>
          </div>
        </>
      )}

      {a.decision && (
        <>
          <h4>Decision</h4>
          <p className="sm">
            {a.decision.reason ? REJECTION_REASON_LABELS[a.decision.reason] + ' · ' : ''}
            {a.decision.message}
            <br />
            <span className="xs mut">
              {a.decision.by?.name ?? 'System'} · {fDT(at(a.decision.at))}
              {a.decision.reapplyFrom ? ' · may apply again from ' + a.decision.reapplyFrom : ''}
            </span>
          </p>
        </>
      )}

      {['SUBMITTED', 'UNDER_REVIEW', 'INFO_REQUESTED'].includes(a.status) && (
        <>
          <h4>
            Review checklist · {checked} of {a.rubric.length}
          </h4>
          <div className="rub">
            {rubric.map((r) => (
              <label key={r.key}>
                <input type="checkbox" checked={r.checked} disabled={!canDecide} onChange={(e) => tick(r.key, e.target.checked)} />
                {r.label}
              </label>
            ))}
          </div>
        </>
      )}

      <h4>Internal notes</h4>
      {a.notes.length > 0 && (
        <ul className="list">
          {a.notes.map((n) => (
            <li className="sm" key={n.id}>
              <span className="grow">
                {n.body}
                <br />
                <span className="xs mut">
                  {n.author?.name ?? 'Staff'} · {fDT(at(n.at))}
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}
      <div className="row">
        <input
          className="in grow"
          placeholder="Note only the team can see"
          aria-label="Internal note"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              addNote();
            }
          }}
        />
        <button className="btn sm" type="button" onClick={addNote}>
          Add
        </button>
      </div>

      <h4>Status history</h4>
      <ul className="list">
        {[...a.history].reverse().map((h, i) => (
          <li className="sm" key={i}>
            <span className="grow">
              {W(h.action.replace(/^application\./, ''))}
              {h.note ? ' · ' + h.note : ''}
            </span>
            <span className="xs mut">
              {h.actor?.name ?? 'System'} · {fDT(at(h.at))}
            </span>
          </li>
        ))}
      </ul>

      <div className="decide">
        <div className="row">
          {allowed.has('START_REVIEW') && (
            <button className="btn" type="button" disabled={!canDecide} onClick={() => void onStart(a)}>
              Start review <span className="kbd only-w">S</span>
            </button>
          )}
          {allowed.has('APPROVE') && (
            <button className="btn acc" type="button" disabled={!canDecide || saving} onClick={() => c.openModal(<ApproveModal a={a} />)}>
              <Icon name="check" size={14} />
              Approve <span className="kbd only-w">A</span>
            </button>
          )}
          {allowed.has('REQUEST_INFO') && (
            <button className="btn" type="button" disabled={!canDecide} onClick={() => c.openModal(<AskModal a={a} />)}>
              Request info <span className="kbd only-w">I</span>
            </button>
          )}
          {allowed.has('REJECT') && (
            <button className="btn dng" type="button" disabled={!canDecide} onClick={() => c.openModal(<RejectModal a={a} />)}>
              Reject <span className="kbd only-w">R</span>
            </button>
          )}
          {allowed.has('BACK_TO_REVIEW') && (
            <button
              className="btn"
              type="button"
              disabled={!canDecide}
              onClick={() =>
                void c
                  .run(() => client.backToReview({ id: a.id, body: { version: a.version } }))
                  .then(() => c.toast('Back in review.'))
                  .catch(() => undefined)
              }
            >
              Back to review
            </button>
          )}
          {allowed.has('RECONSIDER') && (
            <button className="btn" type="button" disabled={!canDecide} onClick={() => c.openModal(<ReconsiderModal a={a} />)}>
              Reopen for reconsideration
            </button>
          )}
          {!canDecide && <span className="xs mut">Your role can view but not decide.</span>}
        </div>
      </div>
    </section>
  );
}

function Foot({ busy, label, cls = 'pri' }: { busy: boolean; label: string; cls?: string }) {
  const c = useConsole();
  return (
    <>
      <button className="btn" type="button" onClick={c.closeModal}>
        Cancel
      </button>
      <button className={'btn ' + cls} type="submit" disabled={busy}>
        {busy ? 'Saving…' : label}
      </button>
    </>
  );
}

function useSubmit(write: () => Promise<unknown>, ok: string) {
  const c = useConsole();
  const [busy, setBusy] = useState(false);
  return {
    busy,
    submit: async () => {
      setBusy(true);
      try {
        await c.run(write);
        c.toast(ok);
        c.closeModal();
      } catch {
        setBusy(false);
      }
    },
  };
}

function ApproveModal({ a }: { a: AdminApplicationDetail }) {
  const c = useConsole();
  const [note, setNote] = useState('');
  const s = useSubmit(() => client.approveApplication({ id: a.id, body: { version: a.version, note: note.trim() } }), 'Approved. The creator gets an email to set up their account.');
  return (
    <ModalShell
      title={'Approve ' + a.fullName}
      onClose={c.closeModal}
      onSubmit={() => void s.submit()}
      body={
        <>
          {!a.emailConfirmed ? (
            <div className="flag w">
              <Icon name="mail" />
              <span>The applicant has not confirmed their email yet. The server will refuse the approval until they do.</span>
            </div>
          ) : null}
          <p className="sm">The creator gets an email with a link to set up their account (valid 72 hours).</p>
          <label className="lbl" htmlFor="ap1">
            Note for the team (optional)
          </label>
          <textarea className="in" id="ap1" value={note} onChange={(e) => setNote(e.target.value)} />
        </>
      }
      footer={<Foot busy={s.busy} label="Approve" cls="acc" />}
    />
  );
}

function useTemplates(kind: 'REJECTION' | 'INFO_REQUEST') {
  const t = useApi(keys.of('listMessageTemplates'), () => client.listMessageTemplates({}), { staleTime: 60_000 });
  return (t.data?.items ?? []).filter((x) => x.kind === kind);
}

function AskModal({ a }: { a: AdminApplicationDetail }) {
  const c = useConsole();
  const tpl = useTemplates('INFO_REQUEST');
  const [msg, setMsg] = useState('');
  const s = useSubmit(() => client.requestApplicationInfo({ id: a.id, body: { version: a.version, message: msg.trim() } }), 'Request sent to the applicant.');
  return (
    <ModalShell
      title={'Ask ' + a.fullName + ' for more information'}
      onClose={c.closeModal}
      onSubmit={() => {
        if (msg.trim().length < 10) return c.toast('Write what you need to know (at least 10 characters).');
        void s.submit();
      }}
      body={
        <>
          {tpl.length ? (
            <>
              <label className="lbl" htmlFor="ak0">
                Start from
              </label>
              <select className="in" id="ak0" value="" onChange={(e) => setMsg(tpl.find((x) => x.key === e.target.value)?.body ?? msg)}>
                <option value="">Choose a starter</option>
                {tpl.map((x) => (
                  <option key={x.key} value={x.key}>
                    {x.label}
                  </option>
                ))}
              </select>
            </>
          ) : null}
          <label className="lbl" htmlFor="ak1">
            Message to the applicant
          </label>
          <textarea className="in" id="ak1" style={{ minHeight: 120 }} value={msg} onChange={(e) => setMsg(e.target.value)} />
          <p className="xs mut">They answer through the link in the email. The application waits until they do.</p>
        </>
      }
      footer={<Foot busy={s.busy} label="Send request" />}
    />
  );
}

const REASONS = Object.keys(REJECTION_REASON_LABELS) as RejectRequest['reason'][];

function RejectModal({ a }: { a: AdminApplicationDetail }) {
  const c = useConsole();
  const tpl = useTemplates('REJECTION');
  const [reason, setReason] = useState<RejectRequest['reason']>('INSUFFICIENT_PORTFOLIO');
  const [msg, setMsg] = useState('');
  const [internal, setInternal] = useState('');
  const [reapply, setReapply] = useState(true);
  useEffect(() => {
    const t = tpl.find((x) => x.key === reason);
    if (t) setMsg(t.body);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reason, tpl.length]);
  const s = useSubmit(
    () =>
      client.rejectApplication({
        id: a.id,
        body: {
          version: a.version,
          reason,
          message: msg.trim(),
          ...(internal.trim() ? { internalNote: internal.trim() } : {}),
          allowReapply: reapply,
        },
      }),
    'Rejected. The applicant gets the message by email.'
  );
  return (
    <ModalShell
      title={'Reject ' + a.fullName}
      onClose={c.closeModal}
      onSubmit={() => {
        if (msg.trim().length < 10) return c.toast('The applicant needs a short, kind reason.');
        void s.submit();
      }}
      body={
        <>
          <label className="lbl" htmlFor="rj1">
            Reason
          </label>
          <select className="in" id="rj1" value={reason} onChange={(e) => setReason(e.target.value as RejectRequest['reason'])}>
            {REASONS.map((r) => (
              <option key={r} value={r}>
                {REJECTION_REASON_LABELS[r]}
              </option>
            ))}
          </select>
          <label className="lbl" htmlFor="rj2">
            Message to the applicant
          </label>
          <textarea className="in" id="rj2" style={{ minHeight: 120 }} value={msg} onChange={(e) => setMsg(e.target.value)} />
          <label className="lbl" htmlFor="rj3">
            Internal note (optional)
          </label>
          <input className="in" id="rj3" value={internal} onChange={(e) => setInternal(e.target.value)} />
          <label className="row sm mt">
            <input type="checkbox" checked={reapply} onChange={(e) => setReapply(e.target.checked)} /> They may apply again
            after the cooldown
          </label>
        </>
      }
      footer={<Foot busy={s.busy} label="Reject" cls="dng" />}
    />
  );
}

function ReconsiderModal({ a }: { a: AdminApplicationDetail }) {
  const c = useConsole();
  const [reason, setReason] = useState('');
  const s = useSubmit(() => client.reconsiderApplication({ id: a.id, body: { version: a.version, reason: reason.trim() } }), 'Reopened for review.');
  return (
    <ModalShell
      title={'Reconsider ' + a.fullName}
      onClose={c.closeModal}
      onSubmit={() => {
        if (reason.trim().length < 10) return c.toast('Say why (at least 10 characters). It goes in the audit log.');
        void s.submit();
      }}
      body={
        <>
          <label className="lbl" htmlFor="rc1">
            Why reopen it?
          </label>
          <textarea className="in" id="rc1" value={reason} onChange={(e) => setReason(e.target.value)} />
        </>
      }
      footer={<Foot busy={s.busy} label="Reopen" />}
    />
  );
}
