// Team and roles on GET /admin/staff, /admin/login-events and /admin/staff/{id}/sessions: invite, change roles or
// suspend (each with a reason and a fresh confirmation), and end sessions. The permission grid shows the same rules
// the server enforces; hiding a screen here is only a convenience.
import { useState } from 'react';
import type { AdminStaffMember, StaffInviteRequest } from '@grovyn/api-client';
import { Icon } from '../components/Icon';
import { Badge, DataTable, EmptyState, ModalShell, StatusBadge } from '../components/Primitives';
import { Foot, useSubmit } from '../components/Shared';
import { client, errorMessage, keys, useApi } from '../api';
import { useConsole } from '../console';
import type { PermKey, RoleKey } from '../types';
import { age, fDT, PERM, ROLES } from '../utils/helpers';

const CAPS: [string, PermKey][] = [
  ['View applications and creators', 'review'],
  ['Approve, reject, request info', 'decide'],
  ['View brand enquiries', 'leads'],
  ['Manage brand enquiries', 'leadsW'],
  ['Trust and safety cases', 'safety'],
  ['Privacy requests', 'privacy'],
  ['Export data', 'export'],
  ['Settings and waiting room', 'admin'],
  ['Team, roles and sessions', 'super'],
];
const ROLE_KEYS = Object.keys(ROLES) as RoleKey[];

export function TeamView() {
  const c = useConsole();
  const staff = useApi(keys.of('listStaff'), () => client.listStaff({}));
  const logins = useApi(keys.of('listStaffLoginEvents'), () => client.listStaffLoginEvents({}));
  if (staff.isPending) return <p className="sm mut">Loading…</p>;
  if (!staff.data) return <EmptyState title="We couldn't load the team." sub={errorMessage(staff.error)} />;
  return (
    <div className="stack">
      <section className="card flush">
        <div className="ch">
          <h2>Team</h2>
          <button className="btn pri sm" type="button" onClick={() => c.openModal(<InviteModal />)}>
            <Icon name="plus" size={13} />
            Invite
          </button>
        </div>
        <DataTable
          headers={['Name', 'Roles', 'Authenticator', 'Last sign-in', 'Status', '']}
          rows={staff.data.items.map((s) => ({
            key: s.id,
            cells: [
              <span key="n">
                <b>{s.name}</b>
                <br />
                <span className="xs mut">{s.email}</span>
              </span>,
              <span key="r" className="row" style={{ gap: 4 }}>
                {s.roles.map((r) => (
                  <Badge key={r} text={ROLES[r]} cls="nd" />
                ))}
              </span>,
              s.mfaEnabled ? <Badge text="On" cls="ok" key="mfa" /> : <Badge text="Setup pending" cls="wn" key="mfa" />,
              s.lastSignInAt ? `${age(new Date(s.lastSignInAt), c.now)} ago` : 'Never',
              <StatusBadge status={s.status} key="st" />,
              <span className="row" key="act" style={{ flexWrap: 'nowrap' }}>
                <button className="btn sm" type="button" onClick={() => c.openModal(<SessionsModal m={s} />)}>
                  Sessions ({s.activeSessions})
                </button>
                {s.id !== c.me.id ? (
                  <button className="btn sm" type="button" onClick={() => c.openModal(<EditModal m={s} />)}>
                    Edit
                  </button>
                ) : null}
              </span>,
            ],
          }))}
        />
      </section>

      <div className="g2">
        <section className="card flush">
          <div className="ch">
            <h2>Recent sign-ins</h2>
          </div>
          {logins.data ? (
            <DataTable
              headers={['Who', 'When', 'Device', '']}
              rows={logins.data.items.map((l, i) => ({
                key: i,
                cells: [
                  l.who,
                  fDT(new Date(l.at)),
                  <span className="sm" key="dev">
                    {l.device ?? '–'}
                  </span>,
                  l.success ? <Badge text="Success" cls="ok" key="ok" /> : <Badge text={l.reason ?? 'Failed'} cls="bd" key="ok" />,
                ],
              }))}
            />
          ) : (
            <p className="sm mut" style={{ padding: 16 }}>
              {logins.isPending ? 'Loading…' : errorMessage(logins.error)}
            </p>
          )}
        </section>

        <section className="card flush">
          <div className="ch">
            <h2>Permissions</h2>
          </div>
          <div className="tw" role="region" aria-label="Permissions by role" tabIndex={0}>
            <table>
              <thead>
                <tr>
                  <th>Capability</th>
                  {ROLE_KEYS.map((r) => (
                    <th key={r}>{ROLES[r]}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {CAPS.map(([label, perm]) => (
                  <tr key={perm}>
                    <td className="sm">{label}</td>
                    {ROLE_KEYS.map((r) => (
                      <td key={r}>
                        {PERM[perm].includes(r) ? (
                          <span style={{ color: 'var(--ok)' }}>
                            <Icon name="check" size={15} />
                          </span>
                        ) : (
                          <span className="mut">–</span>
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      <p className="xs mut">
        Permissions are enforced on the server for every request. This grid only shows them. Everyone uses an authenticator app;
        role changes need a fresh confirmation; at least one super admin must remain.
      </p>
    </div>
  );
}

function RolePicker({ value, onChange }: { value: RoleKey[]; onChange: (r: RoleKey[]) => void }) {
  return (
    <div className="stack">
      {ROLE_KEYS.map((r) => (
        <label className="row sm" key={r}>
          <input type="checkbox" checked={value.includes(r)} onChange={() => onChange(value.includes(r) ? value.filter((x) => x !== r) : [...value, r])} /> {ROLES[r]}
        </label>
      ))}
    </div>
  );
}

function InviteModal() {
  const c = useConsole();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [roles, setRoles] = useState<RoleKey[]>(['REVIEWER']);
  const s = useSubmit(() => client.inviteStaff({ body: { name: name.trim(), email: email.trim(), roles } as StaffInviteRequest }), 'Invitation sent.');
  return (
    <ModalShell
      title="Invite a team member"
      onClose={c.closeModal}
      onSubmit={() => {
        if (name.trim().length < 2 || !/^\S+@\S+\.\S+$/.test(email.trim())) return c.toast('Enter a name and a valid email.');
        if (!roles.length) return c.toast('Choose at least one role.');
        void s.submit();
      }}
      body={
        <>
          <label className="lbl" htmlFor="iv1">
            Name
          </label>
          <input className="in" id="iv1" value={name} onChange={(e) => setName(e.target.value)} />
          <label className="lbl" htmlFor="iv2">
            Email
          </label>
          <input className="in" id="iv2" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          <label className="lbl">Roles</label>
          <RolePicker value={roles} onChange={setRoles} />
          <p className="xs mut">They get an email to set a password and an authenticator app.</p>
        </>
      }
      footer={<Foot busy={s.busy} label="Send invitation" />}
    />
  );
}

function EditModal({ m }: { m: AdminStaffMember }) {
  const c = useConsole();
  const [roles, setRoles] = useState<RoleKey[]>(m.roles);
  const [status, setStatus] = useState<'ACTIVE' | 'SUSPENDED'>(m.status === 'SUSPENDED' ? 'SUSPENDED' : 'ACTIVE');
  const [reason, setReason] = useState('');
  const s = useSubmit(
    () =>
      client.updateStaff({
        id: m.id,
        body: {
          reason: reason.trim(),
          roles: [...roles].sort().join() !== [...m.roles].sort().join() ? roles : undefined,
          status: status !== m.status && m.status !== 'INVITED' ? status : undefined,
        },
      }),
    'Team member updated.'
  );
  return (
    <ModalShell
      title={`Edit ${m.name}`}
      onClose={c.closeModal}
      onSubmit={() => {
        if (!roles.length) return c.toast('Choose at least one role.');
        if (reason.trim().length < 5) return c.toast('Give a reason for the change.');
        void s.submit();
      }}
      body={
        <>
          <label className="lbl">Roles</label>
          <RolePicker value={roles} onChange={setRoles} />
          {m.status !== 'INVITED' ? (
            <>
              <label className="lbl" htmlFor="ed1">
                Account
              </label>
              <select className="in" id="ed1" value={status} onChange={(e) => setStatus(e.target.value as typeof status)}>
                <option value="ACTIVE">Active</option>
                <option value="SUSPENDED">Suspended (signed out everywhere)</option>
              </select>
            </>
          ) : null}
          <label className="lbl" htmlFor="ed2">
            Reason (recorded in the audit log)
          </label>
          <input className="in" id="ed2" value={reason} onChange={(e) => setReason(e.target.value)} />
        </>
      }
      footer={<Foot busy={s.busy} label="Save" />}
    />
  );
}

function SessionsModal({ m }: { m: AdminStaffMember }) {
  const c = useConsole();
  const q = useApi(keys.of('listStaffSessions', m.id), () => client.listStaffSessions({ id: m.id }));
  const end = async (sid: string) => {
    try {
      await c.run(() => client.revokeStaffSession({ id: m.id, sid }));
      c.toast('Session ended.');
    } catch {
      /* the console already told the staff member */
    }
  };
  const endAll = async () => {
    try {
      const r = await c.run(() => client.revokeAllStaffSessions({ id: m.id }));
      c.toast(`Ended ${r.revoked} session(s).`);
    } catch {
      /* the console already told the staff member */
    }
  };
  return (
    <ModalShell
      title={`Sessions · ${m.name}`}
      onClose={c.closeModal}
      body={
        q.data ? (
          q.data.items.length ? (
            <DataTable
              headers={['Started', 'Last seen', 'Device', '']}
              rows={q.data.items.map((x) => ({
                key: x.id,
                cells: [
                  fDT(new Date(x.createdAt)),
                  fDT(new Date(x.lastSeenAt)),
                  <span className="sm" key="d">
                    {x.userAgent ?? '–'} {x.current ? <Badge text="This session" cls="ok" /> : null}
                  </span>,
                  <button key="e" className="btn sm" type="button" onClick={() => void end(x.id)}>
                    End
                  </button>,
                ],
              }))}
            />
          ) : (
            <p className="sm mut">No active sessions.</p>
          )
        ) : (
          <p className="sm mut">{q.isPending ? 'Loading…' : errorMessage(q.error)}</p>
        )
      }
      footer={
        <>
          <button className="btn dng" type="button" onClick={() => void endAll()}>
            End all sessions
          </button>
          <button className="btn" type="button" onClick={c.closeModal}>
            Close
          </button>
        </>
      }
    />
  );
}
