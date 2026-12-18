// The creator drawer on GET /admin/creators/{id}: overview and admin actions, ownership checks, the application link,
// history and team notes. Every write goes through the console's run() so step-up and refetching work the same everywhere.
import { useState } from 'react';
import type { AdminCreatorDetail } from '@grovyn/api-client';
import { Icon } from './Icon';
import { Badge, DrawerHeader, ModalShell, StatusBadge, SubTabs } from './Primitives';
import { Foot, ReasonModal, useSubmit } from './Shared';
import { client, errorMessage, keys, useApi } from '../api';
import { useConsole } from '../console';
import { fD, fDT } from '../utils/helpers';

type Tab = 'overview' | 'verification' | 'application' | 'history' | 'notes';
const d = (v: string | null) => (v ? fD(new Date(v)) : '–');
const dt = (v: string) => fDT(new Date(v));

export function CreatorDrawerContent({ id }: { id: string }) {
  const c = useConsole();
  const [tab, setTab] = useState<Tab>('overview');
  const q = useApi(keys.of('getCreatorAdmin', id), () => client.getCreatorAdmin({ id }));
  const x: AdminCreatorDetail | undefined = q.data;
  if (!x)
    return (
      <>
        <DrawerHeader kicker="CREATOR" title={q.isPending ? 'Loading…' : 'Not available'} onClose={c.closeDrawer} />
        {q.isPending ? null : <p className="sm mut mt">{errorMessage(q.error)}</p>}
      </>
    );
  const canAdmin = c.can('admin');
  return (
    <>
      <DrawerHeader
        kicker={`CREATOR · ${x.id.slice(0, 8)}`}
        title={x.displayName}
        extra={
          <a className="btn sm" href={x.publicUrl} target="_blank" rel="noopener noreferrer">
            <Icon name="ext" size={13} />
            Public page
          </a>
        }
        onClose={c.closeDrawer}
      />
      <SubTabs<Tab>
        value={tab}
        options={[
          ['overview', 'Overview'],
          ['verification', 'Verification'],
          ['application', 'Application'],
          ['history', 'History'],
          ['notes', 'Notes'],
        ]}
        onChange={setTab}
      />
      <div className="mt">
        {tab === 'overview' && (
          <>
            <dl className="kv">
              <dt>Category</dt>
              <dd>{x.category ?? '–'}</dd>
              <dt>City</dt>
              <dd>{x.city ?? '–'}</dd>
              <dt>Email</dt>
              <dd>
                {x.email} {x.emailConfirmedAt ? <Badge text="Confirmed" cls="ok" /> : <Badge text="Not confirmed" cls="wn" />}
              </dd>
              <dt>Profile</dt>
              <dd>
                <StatusBadge status={x.profileStatus} /> {x.edited ? <Badge text="Edited" cls="wn" /> : null}
              </dd>
              <dt>Account</dt>
              <dd>
                <StatusBadge status={x.accountStatus} />
              </dd>
              <dt>Published</dt>
              <dd>{d(x.publishedAt)}</dd>
              <dt>Last checked</dt>
              <dd>{d(x.reviewedAt)}</dd>
              <dt>Joined</dt>
              <dd>{d(x.joinedAt)}</dd>
              {x.hiddenReason ? (
                <>
                  <dt>Hidden because</dt>
                  <dd>{x.hiddenReason}</dd>
                </>
              ) : null}
              {x.suspension ? (
                <>
                  <dt>Suspended</dt>
                  <dd>
                    {d(x.suspension.at)} by {x.suspension.by?.name ?? 'staff'}
                    {x.suspension.reason ? ` · ${x.suspension.reason}` : ''}
                  </dd>
                </>
              ) : null}
            </dl>
            {canAdmin ? (
              <>
                <h4>Admin</h4>
                <div className="sw">
                  <span className="sm">Feature on Grovyn</span>
                  <input
                    type="checkbox"
                    className="toggle"
                    aria-label="Feature this creator"
                    checked={x.featured}
                    onChange={() => c.openModal(x.featured ? <UnfeatureModal x={x} /> : <FeatureModal x={x} />)}
                  />
                </div>
                <div className="sw">
                  <span className="sm">Founding creator badge</span>
                  <input
                    type="checkbox"
                    className="toggle"
                    aria-label="Founding creator badge"
                    checked={x.foundingBadge}
                    onChange={() => c.openModal(<FoundingModal x={x} />)}
                  />
                </div>
                <div className="row mt">
                  {x.profileStatus === 'HIDDEN_BY_ADMIN' ? (
                    <button className="btn" type="button" onClick={() => c.openModal(<RestoreModal x={x} />)}>
                      Restore profile
                    </button>
                  ) : x.profileStatus === 'PUBLISHED' ? (
                    <button className="btn dng" type="button" onClick={() => c.openModal(<TakeDownModal x={x} />)}>
                      Take profile down
                    </button>
                  ) : null}
                  {x.accountStatus === 'SUSPENDED' ? (
                    <button className="btn" type="button" onClick={() => c.openModal(<ReinstateModal x={x} />)}>
                      Reinstate account
                    </button>
                  ) : (
                    <button className="btn dng" type="button" onClick={() => c.openModal(<SuspendModal x={x} />)}>
                      Suspend account
                    </button>
                  )}
                </div>
              </>
            ) : null}
          </>
        )}

        {tab === 'verification' && (
          <>
            <p className="sm">
              {x.ownershipChecked.checked} of {x.ownershipChecked.total} social accounts have an ownership check.
            </p>
            {x.socials.map((s) => (
              <div className="sw" key={s.id}>
                <span className="sm">
                  <b>{s.platform}</b> {s.handle ?? s.url}
                  {s.ownershipStatus === 'OWNERSHIP_CHECKED' ? (
                    <>
                      <br />
                      <span className="xs mut">
                        Checked {d(s.checkedAt)} by {s.checkedBy?.name ?? 'staff'} · {s.ownershipMethod?.replace(/_/g, ' ').toLowerCase()}
                        {s.ownershipNote ? ` · ${s.ownershipNote}` : ''}
                      </span>
                    </>
                  ) : null}
                </span>
                {canAdmin ? (
                  s.ownershipStatus === 'OWNERSHIP_CHECKED' ? (
                    <button className="btn sm" type="button" onClick={() => c.openModal(<RemoveCheckModal id={s.id} label={s.handle ?? s.platform} />)}>
                      Remove check
                    </button>
                  ) : (
                    <button className="btn sm" type="button" onClick={() => c.openModal(<CheckModal id={s.id} label={s.handle ?? s.platform} />)}>
                      Record ownership check
                    </button>
                  )
                ) : null}
              </div>
            ))}
            <p className="xs mut">
              Only record a check after real proof, such as a code the creator placed in their bio. This never verifies follower
              counts.
            </p>
          </>
        )}

        {tab === 'application' &&
          (x.application ? (
            <>
              <dl className="kv">
                <dt>Reference</dt>
                <dd>{x.application.reference}</dd>
                <dt>Submitted</dt>
                <dd>{dt(x.application.submittedAt)}</dd>
                <dt>Decision</dt>
                <dd>
                  <StatusBadge status={x.application.state} /> {d(x.application.decidedAt)}
                </dd>
                <dt>Decided by</dt>
                <dd>{x.application.decidedBy?.name ?? '–'}</dd>
              </dl>
              <div className="mt">
                <button
                  className="btn sm"
                  type="button"
                  onClick={() => {
                    c.closeDrawer();
                    c.go('review', { sel: x.application!.id });
                  }}
                >
                  Open in review queue
                </button>
              </div>
            </>
          ) : (
            <p className="sm mut">This creator has no application on record.</p>
          ))}

        {tab === 'history' &&
          (x.history.length ? (
            <ul className="list">
              {x.history.map((h, i) => (
                <li className="sm" key={i}>
                  <span className="grow">
                    {h.action}
                    {h.detail ? <span className="mut"> · {h.detail}</span> : null}
                  </span>
                  <span className="xs mut">
                    {h.by ?? 'system'} · {dt(h.at)}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="sm mut">No history yet.</p>
          ))}

        {tab === 'notes' && <Notes x={x} />}
      </div>
    </>
  );
}

function Notes({ x }: { x: AdminCreatorDetail }) {
  const c = useConsole();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const add = async () => {
    if (!note.trim()) return;
    setBusy(true);
    try {
      await c.run(() => client.addCreatorNote({ id: x.id, body: { body: note.trim() } }));
      setNote('');
    } catch {
      /* the console already told the staff member */
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      {x.notes.length ? (
        <ul className="list">
          {x.notes.map((n) => (
            <li className="sm" key={n.id}>
              <span className="grow">
                {n.body}
                <br />
                <span className="xs mut">
                  {n.author?.name ?? 'staff'} · {dt(n.at)}
                </span>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="sm mut">No notes yet.</p>
      )}
      <div className="row mt">
        <input className="in grow" placeholder="Note only the team can see" aria-label="Note" value={note} onChange={(e) => setNote(e.target.value)} />
        <button className="btn sm" type="button" disabled={busy} onClick={() => void add()}>
          Add
        </button>
      </div>
    </>
  );
}

function TakeDownModal({ x }: { x: AdminCreatorDetail }) {
  return (
    <ReasonModal
      title={`Take down ${x.displayName}'s profile`}
      intro="The public page disappears and the creator is emailed this reason."
      label="Reason"
      cls="dng"
      action="Take down"
      ok="Profile taken down."
      write={(reason) => client.hideProfile({ id: x.id, body: { version: x.version, reason } })}
    />
  );
}

function RestoreModal({ x }: { x: AdminCreatorDetail }) {
  return (
    <ReasonModal
      title={`Restore ${x.displayName}'s profile`}
      intro="It goes back to Published if it was ever approved, otherwise to Draft."
      label="Reason"
      action="Restore"
      ok="Profile restored."
      write={(reason) => client.restoreProfile({ id: x.id, body: { version: x.version, reason } })}
    />
  );
}

function SuspendModal({ x }: { x: AdminCreatorDetail }) {
  return (
    <ReasonModal
      title={`Suspend ${x.displayName}`}
      intro="They cannot sign in and their profile leaves the directory. The reason is recorded in the audit log."
      label="Reason"
      action="Suspend"
      cls="dng"
      ok="Account suspended."
      write={(reason) => client.suspendCreator({ id: x.id, body: { reason } })}
    />
  );
}

function ReinstateModal({ x }: { x: AdminCreatorDetail }) {
  return (
    <ReasonModal
      title={`Reinstate ${x.displayName}`}
      label="Reason"
      action="Reinstate"
      ok="Account reinstated."
      write={(reason) => client.reinstateCreator({ id: x.id, body: { reason } })}
    />
  );
}

function FoundingModal({ x }: { x: AdminCreatorDetail }) {
  return (
    <ReasonModal
      title={x.foundingBadge ? 'Remove the founding badge' : 'Give the founding badge'}
      label="Reason"
      action={x.foundingBadge ? 'Remove' : 'Give badge'}
      ok="Founding badge updated."
      write={(reason) => client.setFoundingBadge({ id: x.id, body: { granted: !x.foundingBadge, reason } })}
    />
  );
}

function FeatureModal({ x }: { x: AdminCreatorDetail }) {
  return (
    <ReasonModal
      title={`Feature ${x.displayName}`}
      intro="Shown as “Featured by the Grovyn team” in the directory. Only published profiles can be featured, and there is a limit of six."
      label="Why this creator"
      action="Feature"
      ok="Featured in the directory."
      write={(reason) => client.featureCreator({ id: x.id, body: { reason } })}
    />
  );
}

function UnfeatureModal({ x }: { x: AdminCreatorDetail }) {
  return (
    <ReasonModal
      title={`Stop featuring ${x.displayName}`}
      label="Reason"
      action="Stop featuring"
      ok="No longer featured."
      write={(reason) => client.endFeaturedPlacement({ id: x.id, body: { reason } })}
    />
  );
}

function CheckModal({ id, label }: { id: string; label: string }) {
  const c = useConsole();
  const [method, setMethod] = useState<'BIO_CODE' | 'DM_FROM_ACCOUNT' | 'OTHER'>('BIO_CODE');
  const [note, setNote] = useState('');
  const s = useSubmit(() => client.recordOwnershipCheck({ id, body: { method, note: note.trim() } }), 'Ownership check recorded.');
  return (
    <ModalShell
      title={`Record an ownership check · ${label}`}
      onClose={c.closeModal}
      onSubmit={() => {
        if (note.trim().length < 5) return c.toast('Say what proof you saw (at least 5 characters).');
        void s.submit();
      }}
      body={
        <>
          <label className="lbl" htmlFor="oc1">
            How was it checked
          </label>
          <select className="in" id="oc1" value={method} onChange={(e) => setMethod(e.target.value as typeof method)}>
            <option value="BIO_CODE">A code the creator placed in their bio</option>
            <option value="DM_FROM_ACCOUNT">A message sent from the account</option>
            <option value="OTHER">Something else</option>
          </select>
          <label className="lbl" htmlFor="oc2">
            What you saw
          </label>
          <textarea className="in" id="oc2" value={note} onChange={(e) => setNote(e.target.value)} />
        </>
      }
      footer={<Foot busy={s.busy} label="Record check" />}
    />
  );
}

function RemoveCheckModal({ id, label }: { id: string; label: string }) {
  const c = useConsole();
  const s = useSubmit(() => client.removeOwnershipCheck({ id }), 'Ownership check removed.');
  return (
    <ModalShell
      title={`Remove the ownership check · ${label}`}
      onClose={c.closeModal}
      onSubmit={() => void s.submit()}
      body={<p className="sm">The account goes back to “added by the creator”. This is recorded in the audit log.</p>}
      footer={<Foot busy={s.busy} label="Remove check" cls="dng" />}
    />
  );
}
