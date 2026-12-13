import { useRef, useState } from 'react';
import type { ApplicationRecord, ConsoleState, RqTabKey } from '../types';
import { age, CATS, fDT, H, ini, NEXT_APP, W } from '../utils/helpers';
import { Icon } from '../components/Icon';
import { Badge, EmptyState, SegControl, StatusBadge } from '../components/Primitives';

export function ReviewQueueView({
  state,
  now,
  canDecide,
  tab,
  selectedId,
  query,
  cat,
  bulkSelected,
  list,
  searchInputRef,
  onTabChange,
  onSelect,
  onQueryChange,
  onCatChange,
  onToggleBulk,
  onBulkAssign,
  onBulkStart,
  onBulkClear,
  onAssignChange,
  onResend,
  onToggleRubric,
  onAddNote,
  onStartReview,
  onApprove,
  onAskInfo,
  onReject,
  onBackToReview,
  onReconsider,
}: {
  state: ConsoleState;
  now: Date;
  canDecide: boolean;
  tab: RqTabKey;
  selectedId: number | null;
  query: string;
  cat: string;
  bulkSelected: number[];
  list: ApplicationRecord[];
  searchInputRef: React.RefObject<HTMLInputElement | null>;
  onTabChange: (t: RqTabKey) => void;
  onSelect: (id: number) => void;
  onQueryChange: (q: string) => void;
  onCatChange: (c: string) => void;
  onToggleBulk: (id: number) => void;
  onBulkAssign: () => void;
  onBulkStart: () => void;
  onBulkClear: () => void;
  onAssignChange: (id: number, assignee: string) => void;
  onResend: (id: number) => void;
  onToggleRubric: (id: number, idx: number, checked: boolean) => void;
  onAddNote: (id: number, text: string) => void;
  onStartReview: (a: ApplicationRecord) => void;
  onApprove: (a: ApplicationRecord) => void;
  onAskInfo: (a: ApplicationRecord) => void;
  onReject: (a: ApplicationRecord) => void;
  onBackToReview: (a: ApplicationRecord) => void;
  onReconsider: (a: ApplicationRecord) => void;
}) {
  const detailRef = useRef<HTMLElement>(null);
  const [noteText, setNoteText] = useState('');

  const sel = list.find((a) => a.id === selectedId) || (list.length ? list[0] : null);

  const ageBadge = (a: ApplicationRecord) => {
    const h = (now.getTime() - a.at.getTime()) / H;
    const cls = a.status === 'SUBMITTED' ? (h > 48 ? 'bd' : h > 24 ? 'wn' : '') : '';
    return <Badge text={age(a.at, now)} cls={cls} />;
  };

  const handleSelect = (id: number) => {
    onSelect(id);
    if (window.innerWidth < 1100) {
      requestAnimationFrame(() => {
        detailRef.current?.scrollIntoView({ behavior: 'smooth' });
      });
    }
  };

  const rd = sel ? state.rubric.filter((_, i) => sel.rub[i]).length : 0;
  const link = sel && sel.link ? `https://${sel.link}` : '';

  return (
    <>
      <div className="row btw" style={{ margin: '-6px 0 14px' }}>
        <SegControl
          value={tab}
          options={[
            ['NEW', `New ${state.apps.filter((a) => a.status === 'SUBMITTED').length}`],
            ['REVIEW', `In review ${state.apps.filter((a) => a.status === 'UNDER_REVIEW').length}`],
            ['INFO', `Info requested ${state.apps.filter((a) => a.status === 'INFO_REQUESTED').length}`],
            ['DONE', 'Decided'],
          ]}
          onChange={onTabChange}
        />
        <span className="xs mut only-w">
          <span className="kbd">J</span>
          <span className="kbd">K</span> move · <span className="kbd">M</span> assign me ·{' '}
          <span className="kbd">S</span> start · <span className="kbd">A</span> approve ·{' '}
          <span className="kbd">I</span> ask · <span className="kbd">R</span> reject ·{' '}
          <span className="kbd">/</span> search
        </span>
      </div>

      <div className="rq">
        <section className="card flush">
          <div style={{ padding: '12px 14px', borderBottom: '1px solid var(--ln)' }} className="row">
            <input
              ref={searchInputRef}
              className="in grow"
              placeholder="Name, email or reference"
              value={query}
              onChange={(e) => onQueryChange(e.target.value)}
              aria-label="Search applications"
            />
            <select
              className="in"
              style={{ width: 'auto', maxWidth: '100%' }}
              value={cat}
              onChange={(e) => onCatChange(e.target.value)}
              aria-label="Category"
            >
              <option value="">All categories</option>
              {CATS.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          {bulkSelected.length > 0 && (
            <div
              className="row"
              style={{
                padding: '8px 14px',
                background: 'var(--sf2)',
                borderBottom: '1px solid var(--ln)',
              }}
            >
              <b className="sm">{bulkSelected.length} selected</b>
              <button
                className="btn sm"
                type="button"
                disabled={!canDecide}
                onClick={onBulkAssign}
              >
                Assign to me
              </button>
              <button
                className="btn sm"
                type="button"
                disabled={!canDecide}
                onClick={onBulkStart}
              >
                Start review
              </button>
              <button className="btn sm gh" type="button" onClick={onBulkClear}>
                Clear
              </button>
            </div>
          )}

          <div className="ql">
            {list.length ? (
              list.map((a) => (
                <div
                  key={a.id}
                  className="qi"
                  role="button"
                  tabIndex={0}
                  aria-current={sel?.id === a.id ? 'true' : 'false'}
                  onClick={(e) => {
                    if ((e.target as HTMLElement).tagName === 'INPUT') return;
                    handleSelect(a.id);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handleSelect(a.id);
                    }
                  }}
                >
                  {tab === 'NEW' && (
                    <input
                      type="checkbox"
                      aria-label={`Select ${a.name}`}
                      checked={bulkSelected.includes(a.id)}
                      onChange={() => onToggleBulk(a.id)}
                    />
                  )}
                  <div className="grow">
                    <div className="row btw">
                      <b className="sm">{a.name}</b>
                      {ageBadge(a)}
                    </div>
                    <div className="xs mut">
                      {a.cat} · {a.loc}
                    </div>
                    <div className="row" style={{ marginTop: 4, gap: 4 }}>
                      {tab === 'DONE' && <StatusBadge status={a.status} />}
                      {a.assignee && <Badge text={a.assignee} cls="nd" />}
                      {!a.verified && <Badge text="Email not confirmed" cls="dash" />}
                      {a.dup && <Badge text="Check duplicate" cls="wn" />}
                      {a.info && a.info.a && a.status === 'INFO_REQUESTED' && (
                        <Badge text="Creator replied" cls="ok" />
                      )}
                    </div>
                  </div>
                </div>
              ))
            ) : (
              <EmptyState title="The queue is clear." />
            )}
          </div>
        </section>

        {sel ? (
          <section className="card" ref={detailRef}>
            <div className="row btw">
              <div className="row">
                <div className="av">{ini(sel.name)}</div>
                <div>
                  <h2 style={{ margin: 0, fontSize: '1.1rem' }}>{sel.name}</h2>
                  <span className="xs mut">
                    {sel.ref} · submitted {fDT(sel.at)} ({age(sel.at, now)} ago)
                  </span>
                </div>
              </div>
              <div className="row">
                <StatusBadge status={sel.status} />
                <select
                  className="in"
                  style={{ width: 'auto' }}
                  value={sel.assignee}
                  disabled={!canDecide}
                  onChange={(e) => onAssignChange(sel.id, e.target.value)}
                  aria-label="Assigned reviewer"
                >
                  <option value="">Unassigned</option>
                  {['Neha', 'Sakshi'].map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="g2 mt">
              <dl className="kv">
                <dt>Email</dt>
                <dd>
                  {sel.email}{' '}
                  {sel.verified ? (
                    <Badge text="Confirmed" cls="ok" />
                  ) : (
                    <Badge text="Not confirmed" cls="dash" />
                  )}
                </dd>
                <dt>Category</dt>
                <dd>{sel.cat}</dd>
                <dt>Location</dt>
                <dd>{sel.loc}</dd>
                <dt>What they make</dt>
                <dd>{sel.intro}</dd>
                <dt>Allowed next</dt>
                <dd className="xs">
                  {NEXT_APP[sel.status].length
                    ? NEXT_APP[sel.status].map(W).join(', ')
                    : 'None. Account actions are on the creator record.'}
                </dd>
              </dl>

              <div>
                <a
                  className="att"
                  href={`https://instagram.com/${encodeURIComponent(sel.ig)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <Icon name="link" />
                  <span className="grow">
                    <b className="sm">Instagram</b>
                    <br />
                    <span className="xs mut">@{sel.ig}</span>
                  </span>
                  <Icon name="ext" size={14} />
                </a>
                {link ? (
                  <a className="att" href={link} target="_blank" rel="noopener noreferrer">
                    <Icon name="link" />
                    <span className="grow">
                      <b className="sm">Other link</b>
                      <br />
                      <span className="xs mut">{sel.link}</span>
                    </span>
                    <Icon name="ext" size={14} />
                  </a>
                ) : (
                  <p className="xs mut">No other link shared.</p>
                )}
                <p className="xs mut">
                  Links open the applicant&apos;s own pages. Nothing is verified automatically.
                </p>
              </div>
            </div>

            {sel.dup && (
              <div className="flag w">
                <Icon name="alert" />
                <span>
                  Same network as another applicant within 24 hours. This is a weak signal, for
                  example a shared college Wi-Fi. Use it to look closer. Never reject on it alone.
                </span>
              </div>
            )}

            {!sel.verified && (
              <div className="flag w">
                <Icon name="mail" />
                <span className="grow">
                  Email not confirmed. Approval stays blocked until the applicant confirms.
                </span>
                <button className="btn sm" type="button" onClick={() => onResend(sel.id)}>
                  Resend link
                </button>
              </div>
            )}

            {sel.info && (
              <>
                <h4>Information request</h4>
                <div className={`flag ${sel.info.a ? 'o' : 'n'}`}>
                  <span>
                    <b>Asked:</b> {sel.info.q}
                    <br />
                    {sel.info.a ? (
                      <>
                        <b>Reply:</b> {sel.info.a}
                      </>
                    ) : (
                      <i>Waiting for the creator ({age(sel.info.at, now)}).</i>
                    )}
                  </span>
                </div>
              </>
            )}

            {['SUBMITTED', 'UNDER_REVIEW', 'INFO_REQUESTED'].includes(sel.status) && (
              <>
                <h4>
                  Review checklist · {rd} of {state.rubric.length}
                </h4>
                <div className="rub">
                  {state.rubric.map((r, i) => (
                    <label key={i}>
                      <input
                        type="checkbox"
                        checked={Boolean(sel.rub[i])}
                        onChange={(e) => onToggleRubric(sel.id, i, e.target.checked)}
                      />
                      {r}
                    </label>
                  ))}
                </div>
              </>
            )}

            <h4>Internal notes</h4>
            {sel.notes.length > 0 && (
              <ul className="list">
                {sel.notes.map((n, idx) => (
                  <li className="sm" key={idx}>
                    <span className="grow">
                      {n.t}
                      <br />
                      <span className="xs mut">
                        {n.by} · {fDT(n.at)}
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
                value={noteText}
                onChange={(e) => setNoteText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && noteText.trim()) {
                    e.preventDefault();
                    onAddNote(sel.id, noteText.trim());
                    setNoteText('');
                  }
                }}
              />
              <button
                className="btn sm"
                type="button"
                onClick={() => {
                  if (noteText.trim()) {
                    onAddNote(sel.id, noteText.trim());
                    setNoteText('');
                  }
                }}
              >
                Add
              </button>
            </div>

            <h4>Status history</h4>
            <ul className="list">
              {[...sel.hist].reverse().map((h, idx) => (
                <li className="sm" key={idx}>
                  <span className="grow">{h.t}</span>
                  <span className="xs mut">
                    {h.by} · {fDT(h.at)}
                  </span>
                </li>
              ))}
            </ul>

            <div className="decide">
              <div className="row">
                {sel.status === 'SUBMITTED' && (
                  <button
                    className="btn"
                    type="button"
                    disabled={!canDecide}
                    onClick={() => onStartReview(sel)}
                  >
                    Start review <span className="kbd only-w">S</span>
                  </button>
                )}
                {['SUBMITTED', 'UNDER_REVIEW'].includes(sel.status) && (
                  <>
                    <button
                      className="btn acc"
                      type="button"
                      disabled={!canDecide}
                      onClick={() => onApprove(sel)}
                    >
                      <Icon name="check" size={14} />
                      Approve <span className="kbd only-w">A</span>
                    </button>
                    <button
                      className="btn"
                      type="button"
                      disabled={!canDecide}
                      onClick={() => onAskInfo(sel)}
                    >
                      Request info <span className="kbd only-w">I</span>
                    </button>
                  </>
                )}
                {['SUBMITTED', 'UNDER_REVIEW', 'INFO_REQUESTED'].includes(sel.status) && (
                  <button
                    className="btn dng"
                    type="button"
                    disabled={!canDecide}
                    onClick={() => onReject(sel)}
                  >
                    Reject <span className="kbd only-w">R</span>
                  </button>
                )}
                {sel.status === 'INFO_REQUESTED' && (
                  <button
                    className="btn"
                    type="button"
                    disabled={!canDecide}
                    onClick={() => onBackToReview(sel)}
                  >
                    Back to review
                  </button>
                )}
                {sel.status === 'REJECTED' && (
                  <button
                    className="btn"
                    type="button"
                    disabled={!canDecide}
                    onClick={() => onReconsider(sel)}
                  >
                    Reopen for reconsideration
                  </button>
                )}
                {!canDecide && <span className="xs mut">Your role can view but not decide.</span>}
              </div>
            </div>
          </section>
        ) : (
          <section className="card">
            <EmptyState title="Nothing selected." sub="Pick an application from the list." />
          </section>
        )}
      </div>
    </>
  );
}
