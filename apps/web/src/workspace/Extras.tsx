// Smaller account and presence features: social accounts, unpublishing, signed-in devices and payment reminders.
import { useState } from 'react';
import { addDays, fmtDay, fmtDayLong, isoDate } from '@grovyn/contracts';
import { client, keys, useApi } from '../api';
import { useWs } from './context';
import { at } from './data/server';
import { ReminderEditModal } from './modals/edit';
import { RemoveButton } from './modals/manage';

export function SocialsCard() {
  const ws = useWs();
  const q = useApi(keys.of('listSocialAccounts'), () => client.listSocialAccounts({}));
  const [platform, setPlatform] = useState('');
  const [url, setUrl] = useState('');
  const items = q.data?.items ?? [];
  return (
    <section className="card">
      <h2>Social accounts</h2>
      {items.length ? (
        <ul className="list">
          {items.map((s) => (
            <li className="sm" key={s.id}>
              <span className="grow" style={{ wordBreak: 'break-all' }}>
                <b>{s.platform}</b> · {s.url}
              </span>
              <label className="xs">
                <input
                  type="checkbox"
                  checked={s.showOnProfile}
                  onChange={(e) => {
                    const showOnProfile = e.target.checked;
                    void ws
                      .run(() => client.updateSocialAccount({ id: s.id, body: { showOnProfile } }))
                      .catch(() => undefined);
                  }}
                />{' '}
                Show
              </label>
              <RemoveButton
                label="Remove"
                ask={`Remove your ${s.platform} account?`}
                done="Account removed."
                write={() => client.deleteSocialAccount({ id: s.id })}
              />
            </li>
          ))}
        </ul>
      ) : (
        <p className="sm mut">No accounts added yet.</p>
      )}
      <form
        className="row"
        noValidate
        onSubmit={async (e) => {
          e.preventDefault();
          if (!platform.trim() || !/^https?:\/\/\S+\.\S+/.test(url.trim()))
            return ws.toast('Name the platform and add a full link starting with https://', true);
          try {
            await ws.run(() => client.createSocialAccount({ body: { platform: platform.trim(), url: url.trim() } }));
            setPlatform('');
            setUrl('');
            ws.toast('Account added.');
          } catch {
            /* the toast says why */
          }
        }}
      >
        <input
          className="in sm"
          aria-label="Platform"
          placeholder="Instagram"
          value={platform}
          onChange={(e) => setPlatform(e.target.value)}
        />
        <input
          className="in grow"
          aria-label="Account link"
          placeholder="https://"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
        />
        <button className="btn sm" type="submit">
          Add account
        </button>
      </form>
    </section>
  );
}

export function UnpublishCard() {
  const ws = useWs();
  if (ws.profile.status !== 'PUBLISHED') return null;
  return (
    <section className="card">
      <h2>Take my profile offline</h2>
      <p className="sm">Your public page and directory card disappear. Your work and records stay.</p>
      <RemoveButton
        label="Unpublish profile"
        ask="Unpublish your profile? Nobody will be able to open your public page."
        done="Your profile is no longer public."
        write={() => client.unpublishMyProfile({})}
      />
    </section>
  );
}

export function SessionsCard() {
  const q = useApi(keys.of('listSessions'), () => client.listSessions({}));
  return (
    <section className="card">
      <h2>Where you are signed in</h2>
      <ul className="list">
        {(q.data?.items ?? []).map((s) => (
          <li className="sm" key={s.id}>
            <span className="grow">
              <b>{s.current ? 'This device' : 'Another device'}</b>
              <div className="xs mut" style={{ wordBreak: 'break-all' }}>
                Last seen {fmtDayLong(at(s.lastSeenAt))} · {s.userAgent ?? 'Unknown browser'}
              </div>
            </span>
            {s.current ? null : (
              <RemoveButton
                label="Sign out"
                ask="Sign that device out?"
                done="Device signed out."
                write={() => client.revokeSession({ id: s.id })}
              />
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Upcoming reminders the creator set for themselves; renders nothing when there are none. */
export function RemindersCard() {
  const ws = useWs();
  const q = useApi(keys.of('listReminders'), () => client.listReminders({ query: {} }));
  const items = q.data?.items ?? [];
  if (!items.length) return null;
  return (
    <section className="card mt">
      <h2>Your reminders</h2>
      <ul className="list">
        {items.map((r) => (
          <li className="sm" key={r.id}>
            <span className="grow">
              <b>{r.invoiceNumber ?? 'Invoice'}</b> · {fmtDay(at(r.remindAt))}
              {r.note ? ' · ' + r.note : ''}
            </span>
            <button className="btn sm gh" type="button" onClick={() => ws.openModal(<ReminderEditModal x={r} />)}>
              Edit
            </button>
            <RemoveButton
              ask="Delete this reminder?"
              done="Reminder deleted."
              write={() => client.deleteReminder({ id: r.id })}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}

export function SetReminder({ invoiceId }: { invoiceId: string }) {
  const ws = useWs();
  const [day, setDay] = useState(isoDate(addDays(ws.now, 3)));
  return (
    <div className="row mt">
      <input
        className="in sm"
        type="date"
        aria-label="Remind me on"
        value={day}
        onChange={(e) => setDay(e.target.value)}
      />
      <button
        className="btn sm"
        type="button"
        onClick={async () => {
          try {
            await ws.run(() =>
              client.createReminder({
                body: { invoiceId, channel: 'IN_APP', remindAt: new Date(day + 'T10:00:00').toISOString() },
              })
            );
            ws.toast('Reminder set.');
          } catch {
            /* the toast says why */
          }
        }}
      >
        Remind me
      </button>
    </div>
  );
}
