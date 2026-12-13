import type { ConsoleState, PermKey, RoleKey, StaffMember } from '../types';
import { age, fDT, PERM, ROLES } from '../utils/helpers';
import { Icon } from '../components/Icon';
import { Badge, DataTable, StatusBadge } from '../components/Primitives';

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

export function TeamView({
  state,
  now,
  onInvite,
  onOpenSessions,
}: {
  state: ConsoleState;
  now: Date;
  onInvite: () => void;
  onOpenSessions: (member: StaffMember) => void;
}) {
  return (
    <div className="stack">
      <section className="card flush">
        <div className="ch">
          <h2>Team</h2>
          <button className="btn pri sm" type="button" onClick={onInvite}>
            <Icon name="plus" size={13} />
            Invite
          </button>
        </div>
        <DataTable
          headers={['Name', 'Roles', 'Authenticator', 'Last sign-in', 'Status', '']}
          rows={state.staff.map((s) => ({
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
              s.mfa ? (
                <Badge text="On" cls="ok" key="mfa" />
              ) : (
                <Badge text="Setup pending" cls="wn" key="mfa" />
              ),
              s.last ? `${age(s.last, now)} ago` : 'Never',
              <StatusBadge status={s.status} key="st" />,
              <button
                className="btn sm"
                type="button"
                key="ses"
                onClick={() => onOpenSessions(s)}
              >
                Sessions
              </button>,
            ],
          }))}
        />
      </section>

      <div className="g2">
        <section className="card flush">
          <div className="ch">
            <h2>Recent sign-ins</h2>
          </div>
          <DataTable
            headers={['Who', 'When', 'Device', '']}
            rows={state.logins.map((l, idx) => ({
              key: idx,
              cells: [
                l.who,
                fDT(l.at),
                <span className="sm" key="dev">
                  {l.dev}
                </span>,
                l.ok ? (
                  <Badge text="Success" cls="ok" key="ok" />
                ) : (
                  <Badge text="Failed" cls="bd" key="ok" />
                ),
              ],
            }))}
          />
        </section>

        <section className="card flush">
          <div className="ch">
            <h2>Permissions</h2>
          </div>
          <div className="tw">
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
        Permissions are enforced on the server for every request. This preview only hides screens.
        Everyone uses an authenticator app; role changes need a fresh confirmation; at least one
        super admin must remain.
      </p>
    </div>
  );
}
