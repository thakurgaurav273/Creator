// The brand enquiry drawer on GET /admin/brand-enquiries/{id}: contact and brief, manage (status, owner, follow-up,
// close reason, note) in one PATCH, route to matching creators, and the history. The server decides which moves are allowed.
import { useState } from 'react';
import type { AdminLeadDetail, AdminLeadPatchRequest } from '@grovyn/api-client';
import { Icon } from './Icon';
import { Badge, DrawerHeader, StatusBadge } from './Primitives';
import { client, errorMessage, keys, useApi } from '../api';
import { useConsole } from '../console';
import { FollowUpBadge } from '../views/LeadsView';
import { fD, fDT, W } from '../utils/helpers';

const CLOSE_REASONS: [NonNullable<AdminLeadPatchRequest['closeReason']>, string][] = [
  ['NO_RESPONSE', 'No response'],
  ['NOT_A_FIT', 'Not a fit'],
  ['BUDGET', 'Budget'],
  ['DUPLICATE', 'Duplicate'],
  ['SPAM', 'Spam'],
];
type Status = AdminLeadDetail['status'];
const dt = (v: string) => fDT(new Date(v));

export function LeadDrawerContent({ id }: { id: string }) {
  const c = useConsole();
  const q = useApi(keys.of('getBrandEnquiry', id), () => client.getBrandEnquiry({ id }));
  const l = q.data;
  if (!l)
    return (
      <>
        <DrawerHeader kicker="BRAND ENQUIRY" title={q.isPending ? 'Loading…' : 'Not available'} onClose={c.closeDrawer} />
        {q.isPending ? null : <p className="sm mut mt">{errorMessage(q.error)}</p>}
      </>
    );
  const done = l.status === 'CONVERTED' || l.status === 'CLOSED' || l.status === 'NOT_QUALIFIED';
  const history = [
    ...l.history.map((h) => ({ t: h.action + (h.to ? ` → ${W(h.to)}` : '') + (h.note ? ` · ${h.note}` : ''), at: h.at, by: h.by?.name ?? 'system' })),
    ...l.notes.map((n) => ({ t: `Note: ${n.body}`, at: n.at, by: n.author?.name ?? 'staff' })),
  ].sort((a, b) => b.at.localeCompare(a.at));
  return (
    <>
      <DrawerHeader kicker={`BRAND ENQUIRY · ${l.reference}`} title={l.organisation} onClose={c.closeDrawer} />
      <div className="row mt">
        <StatusBadge status={l.status} />
        <FollowUpBadge on={l.followUpOn} overdue={l.overdue} done={done} />
        <Badge text={`Source: ${l.source}`} cls="nd" />
      </div>

      {l.sameOrganisation.length > 0 ? (
        <div className="flag n mt">
          <Icon name="info" />
          <span>
            Same organisation ({l.domain}) has {l.sameOrganisation.length} other {l.sameOrganisation.length > 1 ? 'enquiries' : 'enquiry'}:{' '}
            {l.sameOrganisation.map((o) => `${o.reference} (${W(o.status)})`).join(', ')}. Keep one owner for the relationship.
          </span>
        </div>
      ) : null}

      <h4>Contact and request</h4>
      <dl className="kv">
        <dt>Contact</dt>
        <dd>{l.contact.name}</dd>
        <dt>Email</dt>
        <dd>
          <a href={`mailto:${l.contact.email}`}>{l.contact.email}</a>
        </dd>
        {l.contact.phone ? (
          <>
            <dt>Phone</dt>
            <dd>{l.contact.phone}</dd>
          </>
        ) : null}
        {l.contact.website ? (
          <>
            <dt>Website</dt>
            <dd>
              <a href={l.contact.website} target="_blank" rel="noopener noreferrer">
                {l.domain}
              </a>
            </dd>
          </>
        ) : null}
        <dt>Industry</dt>
        <dd>{l.industry ?? '–'}</dd>
        <dt>Looking for</dt>
        <dd>{l.lookingFor}</dd>
        <dt>Where</dt>
        <dd>{l.city ?? '–'}</dd>
        <dt>Budget</dt>
        <dd>{l.budget ?? '–'}</dd>
        <dt>Timeline</dt>
        <dd>{l.timeline ?? '–'}</dd>
        <dt>Brief</dt>
        <dd>{l.brief}</dd>
        <dt>Received</dt>
        <dd>{dt(l.receivedAt)}</dd>
      </dl>
      {l.blocked ? (
        <div className="flag w">
          <Icon name="flag" />
          <span>This brand is blocked by a creator or the team. Routing is disabled.</span>
        </div>
      ) : null}

      {c.can('leadsW') ? <Manage key={l.version} l={l} done={done} /> : <p className="sm mut mt">Your role can view only.</p>}
      <Route l={l} canWrite={c.can('leadsW')} />

      <h4>History</h4>
      <ul className="list">
        {history.map((h, i) => (
          <li className="sm" key={i}>
            <span className="grow">{h.t}</span>
            <span className="xs mut">
              {h.by} · {dt(h.at)}
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}

function Manage({ l, done }: { l: AdminLeadDetail; done: boolean }) {
  const c = useConsole();
  const staff = useApi(keys.of('listStaff'), () => client.listStaff({}), { staleTime: 60_000, retry: false });
  const [to, setTo] = useState<Status | ''>('');
  const [owner, setOwner] = useState(l.owner?.id ?? '');
  const [follow, setFollow] = useState(l.followUpOn?.slice(0, 10) ?? '');
  const [reason, setReason] = useState<NonNullable<AdminLeadPatchRequest['closeReason']> | ''>('');
  const [contacted, setContacted] = useState(false);
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const people: { id: string; name: string }[] = (staff.data?.items ?? []).filter((s) => s.status === 'ACTIVE').map((s) => ({ id: s.id, name: s.name }));
  if (l.owner && !people.some((p) => p.id === l.owner!.id)) people.push(l.owner);

  const save = async () => {
    if ((to === 'CLOSED' || to === 'NOT_QUALIFIED') && !reason) return setErr('Choose a reason to close.');
    if (done && to && !c.can('admin')) return setErr('Only admins can reopen a closed enquiry.');
    const body: AdminLeadPatchRequest = { version: l.version };
    if (to) body.status = to;
    if ((to === 'CLOSED' || to === 'NOT_QUALIFIED') && reason) body.closeReason = reason;
    if (owner !== (l.owner?.id ?? '')) body.ownerId = owner || null;
    if (follow !== (l.followUpOn?.slice(0, 10) ?? '')) body.followUpOn = follow || null;
    if (contacted) body.contacted = true;
    if (note.trim()) body.note = note.trim();
    if (Object.keys(body).length === 1) return setErr('Nothing to save.');
    setBusy(true);
    setErr('');
    try {
      await c.run(() => client.updateBrandEnquiry({ id: l.id, body }));
      c.toast('Enquiry saved.');
    } catch (e) {
      setErr(errorMessage(e));
      setBusy(false);
    }
  };

  return (
    <>
      <h4>Manage</h4>
      <div className="g2-form">
        <div>
          <label className="lbl" htmlFor="l1">
            Move to
          </label>
          <select className="in" id="l1" value={to} onChange={(e) => setTo(e.target.value as Status | '')}>
            <option value="">Keep as {W(l.status)}</option>
            {l.allowedNext.map((s) => (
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
          <select className="in" id="l2" value={owner} onChange={(e) => setOwner(e.target.value)}>
            <option value="">No owner</option>
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="lbl" htmlFor="l3">
            Next follow-up
          </label>
          <input className="in" id="l3" type="date" value={follow} onChange={(e) => setFollow(e.target.value)} />
        </div>
        <div>
          <label className="lbl" htmlFor="l4">
            Reason if closing
          </label>
          <select className="in" id="l4" value={reason} onChange={(e) => setReason(e.target.value as typeof reason)}>
            <option value="">–</option>
            {CLOSE_REASONS.map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
        </div>
      </div>
      <label className="row sm mt">
        <input type="checkbox" checked={contacted} onChange={(e) => setContacted(e.target.checked)} /> I contacted them just now
      </label>
      <label className="lbl" htmlFor="l6">
        Note
      </label>
      <textarea className="in" id="l6" style={{ minHeight: 56 }} value={note} onChange={(e) => setNote(e.target.value)} />
      <p className="err">{err}</p>
      <button className="btn pri" type="button" disabled={busy} onClick={() => void save()}>
        {busy ? 'Saving…' : 'Save'}
      </button>
    </>
  );
}

function Route({ l, canWrite }: { l: AdminLeadDetail; canWrite: boolean }) {
  const c = useConsole();
  const m = useApi(keys.of('listEnquiryMatches', l.id, l.routedCount), () => client.listEnquiryMatches({ id: l.id }));
  const [picked, setPicked] = useState<string[]>([]);
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const route = async () => {
    if (!picked.length) return c.toast('Choose at least one creator.');
    try {
      await c.run(() => client.routeBrandEnquiry({ id: l.id, body: { creatorIds: picked } }));
      c.toast(`Routed to ${picked.length} creator${picked.length > 1 ? 's' : ''}.`);
      setPicked([]);
    } catch {
      /* the console already told the staff member */
    }
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(m.data?.shortlistText ?? '');
      c.toast('Shortlist copied.');
    } catch {
      c.toast("Couldn't copy. Select the text and copy it yourself.");
    }
  };
  const items = m.data?.items ?? [];
  return (
    <>
      <h4>Route to creators</h4>
      <p className="xs mut">
        Published creators in the same category or city. Routed enquiries appear in each creator&apos;s brand pipeline as
        &quot;Grovyn enquiry&quot;.
      </p>
      {l.routed.length > 0 ? (
        <div className="flag o">
          <Icon name="check" />
          <span>
            Routed to {l.routed.map((r) => `${r.displayName} (${W(r.creatorStatus)})`).join(', ')} on {fD(new Date(l.routed[0]!.routedAt))}.
          </span>
        </div>
      ) : null}
      {m.isPending ? (
        <p className="sm mut">Loading matches…</p>
      ) : items.length ? (
        <>
          {items.map((x) => (
            <label className="sw" style={{ justifyContent: 'flex-start', gap: 10 }} key={x.id}>
              <input
                type="checkbox"
                checked={picked.includes(x.id)}
                disabled={x.alreadyRouted}
                onChange={() => toggle(x.id)}
                style={{ width: 16, height: 16, accentColor: 'var(--ink)' }}
              />
              <span className="grow sm">
                <b>{x.displayName}</b>{' '}
                <span className="xs mut">
                  {[x.category, x.city].filter(Boolean).join(' · ')}
                  {x.requested ? ' · asked for by the brand' : ''}
                  {x.alreadyRouted ? ' · already routed' : ''}
                </span>
              </span>
            </label>
          ))}
          <div className="row mt">
            <button className="btn" type="button" disabled={!canWrite || l.blocked} onClick={() => void route()}>
              Route to selected
            </button>
            <button className="btn gh" type="button" onClick={() => void copy()}>
              <Icon name="copy" size={13} />
              Copy shortlist
            </button>
          </div>
        </>
      ) : (
        <p className="sm mut">No published creators match yet. This is a supply gap worth noting.</p>
      )}
    </>
  );
}
