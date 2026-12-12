import { useEffect, useState } from 'react';
import type {
  ConsoleState,
  CreatorRecord,
  CreatorTabKey,
  LeadRecord,
  LeadStatus,
  PrivacyRecord,
  PrivacyStatus,
  SafetyCaseRecord,
  SafetyStatus,
} from '../types';
import { fD, fDT, LNEXT, TERM, W } from '../utils/helpers';
import { Icon } from './Icon';
import {
  Badge,
  DrawerHeader,
  MiniProfile,
  StatusBadge,
  SubTabs,
  VerTable,
} from './Primitives';
import { FollowUpBadge } from '../views/LeadsView';

export function CreatorDrawerContent({
  creator,
  state,
  tab,
  canAdmin,
  canPrivacy,
  onTabChange,
  onClose,
  onToggleFeature,
  onSuspend,
  onRestore,
  onVerifySocial,
  onGoApplication,
  onAddNote,
}: {
  creator: CreatorRecord;
  state: ConsoleState;
  tab: CreatorTabKey;
  canAdmin: boolean;
  canPrivacy: boolean;
  onTabChange: (t: CreatorTabKey) => void;
  onClose: () => void;
  onToggleFeature: (id: number, featured: boolean) => void;
  onSuspend: (c: CreatorRecord) => void;
  onRestore: (id: number) => void;
  onVerifySocial: (c: CreatorRecord, socialIndex: number) => void;
  onGoApplication: (appId: number) => void;
  onAddNote: (id: number, text: string) => void;
}) {
  const [note, setNote] = useState('');
  const app = creator.appId ? state.apps.find((a) => a.id === creator.appId) : null;

  return (
    <>
      <DrawerHeader
        kicker={`CREATOR · ${creator.cid}`}
        title={creator.name}
        extra={
          <a
            className="btn sm"
            href={`https://creator.grovyn.in/creators/${creator.slug}`}
            target="_blank"
            rel="noopener noreferrer"
          >
            <Icon name="ext" size={13} />
            Public page
          </a>
        }
        onClose={onClose}
      />

      <SubTabs
        value={tab}
        options={[
          ['overview', 'Overview'],
          ['verification', 'Verification'],
          ['application', 'Application'],
          ['history', 'History'],
          ['notes', 'Notes'],
          ['privacy', 'Privacy'],
        ]}
        onChange={onTabChange}
      />

      <div className="mt">
        {tab === 'overview' && (
          <>
            <MiniProfile creator={creator} />
            <dl className="kv mt">
              <dt>Creator ID</dt>
              <dd>{creator.cid}</dd>
              <dt>Public link</dt>
              <dd>creator.grovyn.in/creators/{creator.slug}</dd>
              <dt>Profile complete</dt>
              <dd>{creator.complete}%</dd>
              <dt>Joined</dt>
              <dd>{fD(creator.joined)}</dd>
            </dl>
            {canAdmin && (
              <>
                <h4>Admin</h4>
                <div className="sw">
                  <span className="sm">Feature on Grovyn</span>
                  <input
                    type="checkbox"
                    className="toggle"
                    aria-label="Feature this creator"
                    checked={creator.featured}
                    onChange={(e) => onToggleFeature(creator.id, e.target.checked)}
                  />
                </div>
                <div className="row mt">
                  {creator.user === 'SUSPENDED' ? (
                    <button
                      className="btn"
                      type="button"
                      onClick={() => onRestore(creator.id)}
                    >
                      Reinstate account
                    </button>
                  ) : (
                    <button
                      className="btn dng"
                      type="button"
                      onClick={() => onSuspend(creator)}
                    >
                      Suspend account
                    </button>
                  )}
                </div>
              </>
            )}
          </>
        )}

        {tab === 'verification' && (
          <>
            <VerTable creator={creator} />
            {canAdmin && (
              <>
                <h4>Social ownership</h4>
                {creator.socials.map((s, i) => (
                  <div className="sw" key={s.p}>
                    <span className="sm">
                      <b>{s.p}</b> {s.h}
                    </span>
                    <button
                      className="btn sm"
                      type="button"
                      onClick={() => onVerifySocial(creator, i)}
                    >
                      {s.ver ? 'Remove verification' : 'Record ownership check'}
                    </button>
                  </div>
                ))}
                <p className="xs mut">
                  Only record a check after real proof, such as a code the creator placed in their
                  bio. This never verifies follower counts.
                </p>
              </>
            )}
          </>
        )}

        {tab === 'application' &&
          (app ? (
            <>
              <dl className="kv">
                <dt>Reference</dt>
                <dd>{app.ref}</dd>
                <dt>Submitted</dt>
                <dd>{fDT(app.at)}</dd>
                <dt>Decision</dt>
                <dd>
                  <StatusBadge status={app.status} /> {app.decided ? fD(app.decided) : ''}
                </dd>
                <dt>Reviewer</dt>
                <dd>{app.assignee || '–'}</dd>
              </dl>
              <div className="mt">
                <button
                  className="btn sm"
                  type="button"
                  onClick={() => onGoApplication(app.id)}
                >
                  Open in review queue
                </button>
              </div>
            </>
          ) : (
            <p className="sm mut">This sample creator is not linked to a sample application.</p>
          ))}

        {tab === 'history' && (
          <ul className="list">
            {[...creator.hist].reverse().map((h, i) => (
              <li className="sm" key={i}>
                <span className="grow">{h.t}</span>
                <span className="xs mut">
                  {h.by} · {fDT(h.at)}
                </span>
              </li>
            ))}
          </ul>
        )}

        {tab === 'notes' && (
          <>
            {creator.notes.length ? (
              <ul className="list">
                {creator.notes.map((n, i) => (
                  <li className="sm" key={i}>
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
            ) : (
              <p className="sm mut">No notes yet.</p>
            )}
            <div className="row mt">
              <input
                className="in grow"
                placeholder="Note only the team can see"
                aria-label="Note"
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
              <button
                className="btn sm"
                type="button"
                onClick={() => {
                  if (note.trim()) {
                    onAddNote(creator.id, note.trim());
                    setNote('');
                  }
                }}
              >
                Add
              </button>
            </div>
          </>
        )}

        {tab === 'privacy' && (
          <p className="sm mut">
            {canPrivacy
              ? 'No privacy requests from this creator.'
              : 'Your role cannot see privacy records.'}
          </p>
        )}
      </div>
    </>
  );
}

export function LeadDrawerContent({
  lead,
  state,
  now,
  canWrite,
  canAdmin,
  onClose,
  onSave,
  onRoute,
  onCopyShortlist,
}: {
  lead: LeadRecord;
  state: ConsoleState;
  now: Date;
  canWrite: boolean;
  canAdmin: boolean;
  onClose: () => void;
  onSave: (payload: {
    id: number;
    to: LeadStatus | '';
    closeReason: string;
    owner: string;
    follow: string;
    contacted: boolean;
    note: string;
  }) => string | null;
  onRoute: (id: number, creatorIds: number[]) => void;
  onCopyShortlist: (id: number, creatorIds: number[]) => void;
}) {
  const initialFollow = lead.follow
    ? new Date(lead.follow.getTime() - lead.follow.getTimezoneOffset() * 6e4)
        .toISOString()
        .slice(0, 10)
    : '';

  const [to, setTo] = useState<LeadStatus | ''>('');
  const [owner, setOwner] = useState(lead.owner);
  const [follow, setFollow] = useState(initialFollow);
  const [closeReason, setCloseReason] = useState('');
  const [contacted, setContacted] = useState(false);
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');
  const [checkedCreators, setCheckedCreators] = useState<number[]>([]);

  useEffect(() => {
    setTo('');
    setOwner(lead.owner);
    setFollow(
      lead.follow
        ? new Date(lead.follow.getTime() - lead.follow.getTimezoneOffset() * 6e4)
            .toISOString()
            .slice(0, 10)
        : ''
    );
    setCloseReason('');
    setContacted(false);
    setNote('');
    setErr('');
    setCheckedCreators([]);
  }, [lead.id, lead.status, lead.owner, lead.follow]);

  const org = state.leads.filter((x) => x.domain === lead.domain && x.id !== lead.id);
  const matching = state.creators
    .filter(
      (c) =>
        c.status === 'PUBLISHED' &&
        c.user === 'ACTIVE' &&
        (c.cat === lead.cat || c.city === lead.loc)
    )
    .slice(0, 6);

  const historyMerged = [
    ...lead.hist,
    ...lead.notes.map((n) => ({ t: `Note: ${n.t}`, at: n.at, by: n.by })),
  ].sort((a, b) => b.at.getTime() - a.at.getTime());

  const toggleCreator = (cid: number) => {
    setCheckedCreators((prev) =>
      prev.includes(cid) ? prev.filter((x) => x !== cid) : [...prev, cid]
    );
  };

  return (
    <>
      <DrawerHeader kicker={`BRAND ENQUIRY · ${lead.ref}`} title={lead.biz} onClose={onClose} />

      <div className="row mt">
        <StatusBadge status={lead.status} />
        <FollowUpBadge lead={lead} now={now} />
        <Badge text={`Source: ${lead.source}`} cls="nd" />
      </div>

      {org.length > 0 && (
        <div className="flag n mt">
          <Icon name="info" />
          <span>
            Same organisation ({lead.domain}) has {org.length} other{' '}
            {org.length > 1 ? 'enquiries' : 'enquiry'}:{' '}
            {org.map((o) => `${o.ref} (${W(o.status)})`).join(', ')}. Keep one owner for the
            relationship.
          </span>
        </div>
      )}

      <h4>Contact and request</h4>
      <dl className="kv">
        <dt>Contact</dt>
        <dd>{lead.contact}</dd>
        <dt>Email</dt>
        <dd>
          <a href={`mailto:${lead.email}`}>{lead.email}</a>
        </dd>
        {lead.phone && (
          <>
            <dt>Phone</dt>
            <dd>{lead.phone}</dd>
          </>
        )}
        <dt>Website</dt>
        <dd>
          <a href={lead.website} target="_blank" rel="noopener noreferrer">
            {lead.domain}
          </a>
        </dd>
        <dt>Industry</dt>
        <dd>{lead.industry}</dd>
        <dt>Looking for</dt>
        <dd>{lead.cat}</dd>
        <dt>Where</dt>
        <dd>{lead.loc}</dd>
        <dt>Budget</dt>
        <dd>
          {lead.budget} ({lead.cur})
        </dd>
        <dt>Timeline</dt>
        <dd>{lead.timeline}</dd>
        <dt>Brief</dt>
        <dd>{lead.msg}</dd>
        <dt>Received</dt>
        <dd>{fDT(lead.at)}</dd>
      </dl>

      {canWrite ? (
        <>
          <h4>Manage</h4>
          <div className="g2-form">
            <div>
              <label className="lbl" htmlFor="l1">
                Move to
              </label>
              <select
                className="in"
                id="l1"
                value={to}
                onChange={(e) => setTo(e.target.value as LeadStatus | '')}
              >
                <option value="">Keep as {W(lead.status)}</option>
                {LNEXT[lead.status].map((s) => (
                  <option key={s} value={s}>
                    {W(s)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="lbl" htmlFor="l2">
                Owner
              </label>
              <select
                className="in"
                id="l2"
                value={owner}
                onChange={(e) => setOwner(e.target.value)}
              >
                <option value="">No owner</option>
                {['Arpit', 'Neha'].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="lbl" htmlFor="l3">
                Next follow-up
              </label>
              <input
                className="in"
                id="l3"
                type="date"
                value={follow}
                onChange={(e) => setFollow(e.target.value)}
              />
            </div>
            <div>
              <label className="lbl" htmlFor="l4">
                Reason if closing
              </label>
              <select
                className="in"
                id="l4"
                value={closeReason}
                onChange={(e) => setCloseReason(e.target.value)}
              >
                <option value="">–</option>
                <option>No response</option>
                <option>Not a fit</option>
                <option>Budget</option>
                <option>Duplicate</option>
                <option>Spam</option>
              </select>
            </div>
          </div>

          <label className="row sm mt">
            <input
              type="checkbox"
              checked={contacted}
              onChange={(e) => setContacted(e.target.checked)}
            />{' '}
            I contacted them just now
          </label>
          <label className="lbl" htmlFor="l6">
            Note
          </label>
          <textarea
            className="in"
            id="l6"
            style={{ minHeight: 56 }}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          <p className="err">{err}</p>
          <button
            className="btn pri"
            type="button"
            onClick={() => {
              if ((to === 'CLOSED' || to === 'NOT_QUALIFIED') && !closeReason) {
                setErr('Choose a reason to close.');
                return;
              }
              if (TERM.includes(lead.status) && to && !canAdmin) {
                setErr('Only admins can reopen a closed enquiry.');
                return;
              }
              const saveErr = onSave({
                id: lead.id,
                to,
                closeReason,
                owner,
                follow,
                contacted,
                note: note.trim(),
              });
              if (saveErr) {
                setErr(saveErr);
              } else {
                setErr('');
                setTo('');
                setCloseReason('');
                setContacted(false);
                setNote('');
              }
            }}
          >
            Save
          </button>
        </>
      ) : (
        <p className="sm mut mt">Your role can view only.</p>
      )}

      <h4>Route to creators</h4>
      <p className="xs mut">
        Published creators in the same category or city. Routed enquiries appear in each
        creator&apos;s brand pipeline as &quot;Grovyn enquiry&quot;.
      </p>
      {lead.routed.length > 0 && (
        <div className="flag o">
          <Icon name="check" />
          <span>
            Routed to {lead.routed.map((r) => r.c).join(', ')} on {fD(lead.routed[0].at)}.
          </span>
        </div>
      )}
      {matching.length > 0 ? (
        <>
          {matching.map((c) => (
            <label
              className="sw"
              style={{ justifyContent: 'flex-start', gap: 10 }}
              key={c.id}
            >
              <input
                type="checkbox"
                checked={checkedCreators.includes(c.id)}
                onChange={() => toggleCreator(c.id)}
                style={{ width: 16, height: 16, accentColor: 'var(--ink)' }}
              />
              <span className="grow sm">
                <b>{c.name}</b>{' '}
                <span className="xs mut">
                  {c.cat} · {c.city}
                </span>
              </span>
            </label>
          ))}
          <div className="row mt">
            <button
              className="btn"
              type="button"
              disabled={!canWrite}
              onClick={() => {
                onRoute(lead.id, checkedCreators);
                if (checkedCreators.length) setCheckedCreators([]);
              }}
            >
              Route to selected
            </button>
            <button
              className="btn gh"
              type="button"
              onClick={() => onCopyShortlist(lead.id, checkedCreators)}
            >
              <Icon name="copy" size={13} />
              Copy shortlist
            </button>
          </div>
        </>
      ) : (
        <p className="sm mut">No published creators match yet. This is a supply gap worth noting.</p>
      )}

      <h4>History</h4>
      <ul className="list">
        {historyMerged.map((h, i) => (
          <li className="sm" key={i}>
            <span className="grow">{h.t}</span>
            <span className="xs mut">
              {h.by} · {fDT(h.at)}
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}

export function CaseDrawerContent({
  safetyCase,
  canSafety,
  onClose,
  onSave,
}: {
  safetyCase: SafetyCaseRecord;
  canSafety: boolean;
  onClose: () => void;
  onSave: (payload: {
    id: number;
    owner: string;
    status: SafetyStatus;
    action: string;
    reason: string;
  }) => void;
}) {
  const [owner, setOwner] = useState(safetyCase.owner);
  const [status, setStatus] = useState<SafetyStatus>(safetyCase.status);
  const [action, setAction] = useState('No action');
  const [reason, setReason] = useState('');
  const [err, setErr] = useState('');

  useEffect(() => {
    setOwner(safetyCase.owner);
    setStatus(safetyCase.status);
    setAction('No action');
    setReason('');
    setErr('');
  }, [safetyCase.id, safetyCase.status, safetyCase.owner]);

  return (
    <>
      <DrawerHeader
        kicker={`CASE · ${safetyCase.ref}`}
        title={safetyCase.type}
        onClose={onClose}
      />
      <div className="row mt">
        <StatusBadge status={safetyCase.sev} />
        <StatusBadge status={safetyCase.status} />
      </div>
      <dl className="kv mt">
        <dt>Subject</dt>
        <dd>{safetyCase.subject}</dd>
        <dt>Reported by</dt>
        <dd>{safetyCase.reporter}</dd>
        <dt>Opened</dt>
        <dd>{fDT(safetyCase.at)}</dd>
      </dl>

      <h4>Evidence</h4>
      {safetyCase.ev.length > 0 ? (
        <ul className="list">
          {safetyCase.ev.map((ev, i) => (
            <li className="sm" key={i}>
              {/^https?:/.test(ev) ? (
                <a href={ev} target="_blank" rel="noopener noreferrer">
                  {ev}
                </a>
              ) : (
                ev
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="sm mut">No evidence attached.</p>
      )}

      {safetyCase.decision && (
        <>
          <h4>Decision</h4>
          <div className="flag o">
            <span>
              <b>{safetyCase.decision.a}</b> · {safetyCase.decision.r}
              <br />
              <span className="xs">
                {safetyCase.decision.by} · {fDT(safetyCase.decision.at)}
              </span>
            </span>
          </div>
        </>
      )}

      {canSafety && (
        <>
          <h4>Work the case</h4>
          <div className="g2-form">
            <div>
              <label className="lbl" htmlFor="k1">
                Owner
              </label>
              <select
                className="in"
                id="k1"
                value={owner}
                onChange={(e) => setOwner(e.target.value)}
              >
                <option value="">No owner</option>
                {['Neha', 'Sakshi', 'Arpit'].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="lbl" htmlFor="k2">
                Status
              </label>
              <select
                className="in"
                id="k2"
                value={status}
                onChange={(e) => setStatus(e.target.value as SafetyStatus)}
              >
                {(['OPEN', 'INVESTIGATING', 'ACTION_TAKEN', 'DISMISSED', 'APPEALED'] as SafetyStatus[]).map(
                  (s) => (
                    <option key={s} value={s}>
                      {W(s)}
                    </option>
                  )
                )}
              </select>
            </div>
            <div>
              <label className="lbl" htmlFor="k3">
                Action
              </label>
              <select
                className="in"
                id="k3"
                value={action}
                onChange={(e) => setAction(e.target.value)}
              >
                {[
                  'No action',
                  'Warning',
                  'Remove content',
                  'Unpublish profile',
                  'Suspend account',
                  'Block brand',
                ].map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <label className="lbl" htmlFor="k4">
            Reason (recorded and required for any action)
          </label>
          <textarea
            className="in"
            id="k4"
            style={{ minHeight: 60 }}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
          <p className="err">{err}</p>
          <button
            className="btn pri"
            type="button"
            onClick={() => {
              const trimmed = reason.trim();
              if (action !== 'No action' && trimmed.length < 10) {
                setErr('Record the reason for this action (at least 10 characters).');
                return;
              }
              if ((status === 'ACTION_TAKEN' || status === 'DISMISSED') && trimmed.length < 10) {
                setErr('Closing a case needs a recorded reason.');
                return;
              }
              setErr('');
              onSave({ id: safetyCase.id, owner, status, action, reason: trimmed });
              setReason('');
            }}
          >
            Save
          </button>
        </>
      )}
    </>
  );
}

export function PrivacyDrawerContent({
  item,
  onClose,
  onSave,
}: {
  item: PrivacyRecord;
  onClose: () => void;
  onSave: (payload: {
    id: number;
    idCheck: string;
    owner: string;
    status: PrivacyStatus;
    hold: string;
    res: string;
  }) => void;
}) {
  const [idCheck, setIdCheck] = useState(item.idCheck);
  const [owner, setOwner] = useState(item.owner);
  const [status, setStatus] = useState<PrivacyStatus>(item.status);
  const [hold, setHold] = useState(item.hold);
  const [res, setRes] = useState(item.res);
  const [err, setErr] = useState('');

  useEffect(() => {
    setIdCheck(item.idCheck);
    setOwner(item.owner);
    setStatus(item.status);
    setHold(item.hold);
    setRes(item.res);
    setErr('');
  }, [item.id, item.idCheck, item.owner, item.status, item.hold, item.res]);

  return (
    <>
      <DrawerHeader
        kicker={`PRIVACY REQUEST · ${item.ref}`}
        title={`${W(item.type)} request`}
        onClose={onClose}
      />
      <dl className="kv mt">
        <dt>From</dt>
        <dd>{item.email}</dd>
        <dt>Received</dt>
        <dd>{fDT(item.at)}</dd>
      </dl>

      <div className="g2-form">
        <div>
          <label className="lbl" htmlFor="pv1">
            Identity check
          </label>
          <select
            className="in"
            id="pv1"
            value={idCheck}
            onChange={(e) => setIdCheck(e.target.value)}
          >
            {['Pending', 'Confirmed by email link', 'Confirmed by support call'].map((x) => (
              <option key={x} value={x}>
                {x}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="lbl" htmlFor="pv2">
            Owner
          </label>
          <select
            className="in"
            id="pv2"
            value={owner}
            onChange={(e) => setOwner(e.target.value)}
          >
            <option value="">No owner</option>
            <option value="Neha">Neha</option>
          </select>
        </div>
        <div>
          <label className="lbl" htmlFor="pv3">
            Status
          </label>
          <select
            className="in"
            id="pv3"
            value={status}
            onChange={(e) => setStatus(e.target.value as PrivacyStatus)}
          >
            {(['OPEN', 'IN_PROGRESS', 'COMPLETED'] as PrivacyStatus[]).map((s) => (
              <option key={s} value={s}>
                {W(s)}
              </option>
            ))}
          </select>
        </div>
      </div>

      <label className="lbl" htmlFor="pv4">
        Retention exception (if any data must be kept)
      </label>
      <input
        className="in"
        id="pv4"
        value={hold}
        onChange={(e) => setHold(e.target.value)}
      />

      <label className="lbl" htmlFor="pv5">
        What was done
      </label>
      <textarea
        className="in"
        id="pv5"
        style={{ minHeight: 60 }}
        value={res}
        onChange={(e) => setRes(e.target.value)}
      />

      <p className="err">{err}</p>
      <div className="row">
        <button
          className="btn pri"
          type="button"
          onClick={() => {
            if (status === 'COMPLETED' && idCheck === 'Pending') {
              setErr("Confirm the requester's identity before completing.");
              return;
            }
            if (status === 'COMPLETED' && !res.trim()) {
              setErr('Record what was done.');
              return;
            }
            setErr('');
            onSave({ id: item.id, idCheck, owner, status, hold, res });
          }}
        >
          Save
        </button>
      </div>
      <p className="xs mut mt">
        Completing a request sends the requester a confirmation email and writes an audit entry.
      </p>
    </>
  );
}
