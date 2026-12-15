// The privacy request drawer on GET /admin/privacy-requests/{id}: identity check, owner, status, retention hold and
// what was done, saved in one PATCH. Completing sends the requester a confirmation and is audited by the server.
import { useState } from 'react';
import type { AdminPrivacyPatchRequest, AdminPrivacyRequest } from '@grovyn/api-client';
import { DrawerHeader } from './Primitives';
import { client, errorMessage, keys, useApi } from '../api';
import { useConsole } from '../console';
import { fD, fDT } from '../utils/helpers';

type Status = AdminPrivacyRequest['status'];
type IdCheck = AdminPrivacyRequest['idCheck'];
const ID_CHECKS: [IdCheck, string][] = [
  ['PENDING', 'Pending'],
  ['SIGNED_IN', 'Confirmed: signed in'],
  ['EMAIL_LINK', 'Confirmed by email link'],
  ['SUPPORT_CALL', 'Confirmed by support call'],
];
const STATUSES: [Status, string][] = [
  ['OPEN', 'Open'],
  ['IN_PROGRESS', 'In progress'],
  ['ON_HOLD', 'On hold'],
  ['COMPLETED', 'Completed'],
  ['CANCELLED', 'Cancelled'],
];

export function PrivacyDrawerContent({ id }: { id: string }) {
  const c = useConsole();
  const q = useApi(keys.of('getPrivacyRequestAdmin', id), () => client.getPrivacyRequestAdmin({ id }));
  if (!q.data)
    return (
      <>
        <DrawerHeader kicker="PRIVACY REQUEST" title={q.isPending ? 'Loading…' : 'Not available'} onClose={c.closeDrawer} />
        {q.isPending ? null : <p className="sm mut mt">{errorMessage(q.error)}</p>}
      </>
    );
  const p = q.data;
  return (
    <>
      <DrawerHeader kicker={`PRIVACY REQUEST · ${p.reference}`} title={`${p.kindLabel} request`} onClose={c.closeDrawer} />
      <dl className="kv mt">
        <dt>From</dt>
        <dd>{p.from}</dd>
        <dt>Received</dt>
        <dd>{fDT(new Date(p.receivedAt))}</dd>
        <dt>Internal target</dt>
        <dd>{p.scheduledFor ? fD(new Date(p.scheduledFor)) : '–'}</dd>
        <dt>Concerns</dt>
        <dd>{p.internalTarget}</dd>
        {p.details ? (
          <>
            <dt>Details</dt>
            <dd>{p.details}</dd>
          </>
        ) : null}
        {p.completedAt ? (
          <>
            <dt>Completed</dt>
            <dd>{fDT(new Date(p.completedAt))}</dd>
          </>
        ) : null}
      </dl>
      {c.can('privacy') ? <Work key={p.version} p={p} /> : <p className="sm mut mt">Your role can view only.</p>}
    </>
  );
}

function Work({ p }: { p: AdminPrivacyRequest }) {
  const c = useConsole();
  const staff = useApi(keys.of('listStaff'), () => client.listStaff({}), { staleTime: 60_000, retry: false });
  const [idCheck, setIdCheck] = useState<IdCheck>(p.idCheck);
  const [owner, setOwner] = useState(p.owner?.id ?? '');
  const [status, setStatus] = useState<Status>(p.status);
  const [hold, setHold] = useState(p.holdReason ?? '');
  const [res, setRes] = useState(p.resolution ?? '');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const people: { id: string; name: string }[] = (staff.data?.items ?? []).filter((s) => s.status === 'ACTIVE').map((s) => ({ id: s.id, name: s.name }));
  if (p.owner && !people.some((x) => x.id === p.owner!.id)) people.push(p.owner);

  const save = async () => {
    if (status === 'COMPLETED' && idCheck === 'PENDING') return setErr("Confirm the requester's identity before completing.");
    if (status === 'COMPLETED' && !res.trim()) return setErr('Record what was done.');
    if (status === 'ON_HOLD' && !hold.trim()) return setErr('Say why it is on hold.');
    const body: AdminPrivacyPatchRequest = { version: p.version };
    if (idCheck !== p.idCheck) body.idCheck = idCheck;
    if (owner !== (p.owner?.id ?? '')) body.ownerId = owner || null;
    if (status !== p.status) body.status = status;
    if (hold.trim() !== (p.holdReason ?? '')) body.holdReason = hold.trim();
    if (res.trim() !== (p.resolution ?? '')) body.resolution = res.trim();
    if (Object.keys(body).length === 1) return setErr('Nothing to save.');
    setBusy(true);
    setErr('');
    try {
      await c.run(() => client.updatePrivacyRequest({ id: p.id, body }));
      c.toast('Request saved.');
    } catch (e) {
      setErr(errorMessage(e));
      setBusy(false);
    }
  };

  return (
    <>
      <div className="g2-form">
        <div>
          <label className="lbl" htmlFor="pv1">
            Identity check
          </label>
          <select className="in" id="pv1" value={idCheck} onChange={(e) => setIdCheck(e.target.value as IdCheck)}>
            {ID_CHECKS.map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="lbl" htmlFor="pv2">
            Owner
          </label>
          <select className="in" id="pv2" value={owner} onChange={(e) => setOwner(e.target.value)}>
            <option value="">No owner</option>
            {people.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="lbl" htmlFor="pv3">
            Status
          </label>
          <select className="in" id="pv3" value={status} onChange={(e) => setStatus(e.target.value as Status)}>
            {STATUSES.map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
        </div>
      </div>
      <label className="lbl" htmlFor="pv4">
        Retention exception or hold reason (if any data must be kept)
      </label>
      <input className="in" id="pv4" value={hold} onChange={(e) => setHold(e.target.value)} />
      <label className="lbl" htmlFor="pv5">
        What was done
      </label>
      <textarea className="in" id="pv5" style={{ minHeight: 60 }} value={res} onChange={(e) => setRes(e.target.value)} />
      <p className="err">{err}</p>
      <div className="row">
        <button className="btn pri" type="button" disabled={busy} onClick={() => void save()}>
          {busy ? 'Saving…' : 'Save'}
        </button>
      </div>
      <p className="xs mut mt">Completing a request sends the requester a confirmation email and writes an audit entry.</p>
    </>
  );
}
