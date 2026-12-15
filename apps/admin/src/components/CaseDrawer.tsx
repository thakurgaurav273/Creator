// The safety case drawer on GET /admin/safety-cases/{id}: evidence, the reports behind it, the recorded decision, and
// two separate writes: working the case (owner, status, severity, evidence) and deciding it (an action with a reason).
import { useState } from 'react';
import type { SafetyCaseDetail, SafetyCasePatchRequest, SafetyDecisionRequest } from '@grovyn/api-client';
import { DrawerHeader, StatusBadge } from './Primitives';
import { client, errorMessage, keys, useApi } from '../api';
import { useConsole } from '../console';
import { fDT, W } from '../utils/helpers';

type Status = SafetyCaseDetail['status'];
const ACTIONS: [SafetyDecisionRequest['action'], string][] = [
  ['NO_ACTION', 'No action'],
  ['WARNING', 'Warning'],
  ['REMOVE_CONTENT', 'Remove content'],
  ['UNPUBLISH_PROFILE', 'Unpublish profile'],
  ['SUSPEND_ACCOUNT', 'Suspend account'],
  ['BLOCK_BRAND', 'Block brand'],
];
const dt = (v: string) => fDT(new Date(v));

export function CaseDrawerContent({ id }: { id: string }) {
  const c = useConsole();
  const q = useApi(keys.of('getSafetyCase', id), () => client.getSafetyCase({ id }));
  const k = q.data;
  if (!k)
    return (
      <>
        <DrawerHeader kicker="CASE" title={q.isPending ? 'Loading…' : 'Not available'} onClose={c.closeDrawer} />
        {q.isPending ? null : <p className="sm mut mt">{errorMessage(q.error)}</p>}
      </>
    );
  return (
    <>
      <DrawerHeader kicker={`CASE · ${k.reference}`} title={k.typeLabel} onClose={c.closeDrawer} />
      <div className="row mt">
        <StatusBadge status={k.severity} />
        <StatusBadge status={k.status} />
      </div>
      <dl className="kv mt">
        <dt>Subject</dt>
        <dd>{k.subject.label}</dd>
        <dt>Reported by</dt>
        <dd>{k.reporter ?? '–'}</dd>
        <dt>Owner</dt>
        <dd>{k.owner?.name ?? '–'}</dd>
        <dt>Opened</dt>
        <dd>{dt(k.openedAt)}</dd>
      </dl>

      <h4>Evidence</h4>
      {k.evidence.length ? (
        <ul className="list">
          {k.evidence.map((ev, i) => (
            <li className="sm" key={i}>
              {/^https?:\/\//.test(ev) ? (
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

      {k.reports.length ? (
        <>
          <h4>Reports behind this case</h4>
          <ul className="list">
            {k.reports.map((r) => (
              <li className="sm" key={r.id}>
                <span className="grow">
                  {r.reasonLabel}
                  {r.details ? <span className="mut"> · {r.details}</span> : null}
                </span>
                <span className="xs mut">
                  {r.reporter} · {dt(r.createdAt)}
                </span>
              </li>
            ))}
          </ul>
        </>
      ) : null}

      {k.decision ? (
        <>
          <h4>Decision</h4>
          <div className="flag o">
            <span>
              <b>{k.decision.actionLabel}</b> · {k.decision.reason}
              <br />
              <span className="xs">
                {k.decision.by?.name ?? 'staff'} · {dt(k.decision.at)}
              </span>
            </span>
          </div>
        </>
      ) : null}

      {c.can('safety') ? (
        <>
          <Work key={'w' + k.version} k={k} />
          {k.canDecide ? <Decide key={'d' + k.version} k={k} /> : null}
        </>
      ) : (
        <p className="sm mut mt">Your role can view only.</p>
      )}
    </>
  );
}

function Work({ k }: { k: SafetyCaseDetail }) {
  const c = useConsole();
  const staff = useApi(keys.of('listStaff'), () => client.listStaff({}), { staleTime: 60_000, retry: false });
  const [owner, setOwner] = useState(k.owner?.id ?? '');
  const [status, setStatus] = useState<Status>(k.status);
  const [severity, setSeverity] = useState(k.severity);
  const [link, setLink] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const people: { id: string; name: string }[] = (staff.data?.items ?? []).filter((s) => s.status === 'ACTIVE').map((s) => ({ id: s.id, name: s.name }));
  if (k.owner && !people.some((p) => p.id === k.owner!.id)) people.push(k.owner);
  // Closing a case is a decision (it needs an action and a reason), so it is not offered as a plain status move.
  const moves = k.allowedStatuses.filter((s) => s !== 'ACTION_TAKEN' && s !== 'DISMISSED');

  const save = async () => {
    const body: SafetyCasePatchRequest = { version: k.version };
    if (owner !== (k.owner?.id ?? '')) body.ownerId = owner || null;
    if (status !== k.status) body.status = status;
    if (severity !== k.severity) body.severity = severity;
    if (link.trim()) body.addEvidence = [link.trim()];
    if (Object.keys(body).length === 1) return setErr('Nothing to save.');
    setBusy(true);
    setErr('');
    try {
      await c.run(() => client.updateSafetyCase({ id: k.id, body }));
      c.toast('Case saved.');
    } catch (e) {
      setErr(errorMessage(e));
      setBusy(false);
    }
  };

  return (
    <>
      <h4>Work the case</h4>
      <div className="g2-form">
        <div>
          <label className="lbl" htmlFor="k1">
            Owner
          </label>
          <select className="in" id="k1" value={owner} onChange={(e) => setOwner(e.target.value)}>
            <option value="">No owner</option>
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="lbl" htmlFor="k2">
            Status
          </label>
          <select className="in" id="k2" value={status} onChange={(e) => setStatus(e.target.value as Status)}>
            {[k.status, ...moves.filter((s) => s !== k.status)].map((s) => (
              <option key={s} value={s}>
                {W(s)}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="lbl" htmlFor="k3">
            Severity
          </label>
          <select className="in" id="k3" value={severity} onChange={(e) => setSeverity(e.target.value as typeof severity)}>
            <option value="LOW">Low</option>
            <option value="MEDIUM">Medium</option>
            <option value="HIGH">High</option>
          </select>
        </div>
      </div>
      <label className="lbl" htmlFor="k5">
        Add evidence (a link or a line)
      </label>
      <input className="in" id="k5" value={link} onChange={(e) => setLink(e.target.value)} />
      <p className="err">{err}</p>
      <button className="btn pri" type="button" disabled={busy} onClick={() => void save()}>
        {busy ? 'Saving…' : 'Save'}
      </button>
    </>
  );
}

function Decide({ k }: { k: SafetyCaseDetail }) {
  const c = useConsole();
  const [action, setAction] = useState<SafetyDecisionRequest['action']>('NO_ACTION');
  const [reason, setReason] = useState('');
  const [item, setItem] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const decide = async () => {
    if (reason.trim().length < 10) return setErr('Record the reason for this decision (at least 10 characters).');
    if (action === 'REMOVE_CONTENT' && !item.trim()) return setErr('Paste the id of the portfolio item to remove.');
    const body: SafetyDecisionRequest = { version: k.version, action, reason: reason.trim() };
    if (action === 'REMOVE_CONTENT') body.portfolioItemId = item.trim();
    setBusy(true);
    setErr('');
    try {
      await c.run(() => client.decideSafetyCase({ id: k.id, body }));
      c.toast('Decision recorded.');
    } catch (e) {
      setErr(errorMessage(e));
      setBusy(false);
    }
  };
  return (
    <>
      <h4>Decide</h4>
      <p className="xs mut">Recording a decision closes the case. Suspending an account asks for a fresh confirmation.</p>
      <label className="lbl" htmlFor="d1">
        Action
      </label>
      <select className="in" id="d1" value={action} onChange={(e) => setAction(e.target.value as typeof action)}>
        {ACTIONS.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
      {action === 'REMOVE_CONTENT' ? (
        <>
          <label className="lbl" htmlFor="d3">
            Portfolio item id
          </label>
          <input className="in" id="d3" value={item} onChange={(e) => setItem(e.target.value)} />
        </>
      ) : null}
      <label className="lbl" htmlFor="d2">
        Reason (recorded, and sent to the creator where it affects them)
      </label>
      <textarea className="in" id="d2" style={{ minHeight: 60 }} value={reason} onChange={(e) => setReason(e.target.value)} />
      <p className="err">{err}</p>
      <button className={'btn ' + (action === 'NO_ACTION' ? '' : 'dng')} type="button" disabled={busy} onClick={() => void decide()}>
        {busy ? 'Saving…' : 'Record decision'}
      </button>
    </>
  );
}
