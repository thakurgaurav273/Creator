import { useState } from 'react';
import { Link } from 'react-router';
import type { MeResponse, MyProfile } from '@grovyn/api-client';
import { CONTACT_EMAIL } from '@grovyn/contracts';
import { Badge, Icon } from '@grovyn/ui';
import { client, keys, useApi } from '../../api';
import { useWs } from '../context';
import { useSignOut } from '../Shell';

/**
 * Screens before a creator's profile is public (Q20, FRONTEND_CONTRACT §2.1). Applicants who are not yet approved
 * follow their application through the emailed status link (/apply/status, Q18), so a signed-in creator is always
 * past approval: what is left is the waiting room, profile setup with publication consent, and the first review.
 * They show only real state: no queue position and no estimated wait (product principles).
 */
export type GateState = 'waiting' | 'onboarding' | 'review';
export function gateState(me: MeResponse, p: MyProfile): GateState | null {
  if (p.status === 'PUBLISHED' || p.status === 'HIDDEN_BY_CREATOR' || p.status === 'HIDDEN_BY_ADMIN') return null;
  if (me.onboarding.status === 'WAITING') return 'waiting';
  if (p.status === 'IN_REVIEW') return 'review';
  return 'onboarding';
}
/** Screens a creator can open before going public: setup needs the profile editor; settings are always open. */
export function routeOpenWhileGated(g: GateState, route: string): boolean {
  if (route === 'settings') return true;
  return g === 'onboarding' && (route === 'profile' || route === 'portfolio');
}

export function Gate() {
  const ws = useWs();
  const signOut = useSignOut();
  const g = gateState(ws.me, ws.profile) ?? 'onboarding';
  const email = ws.me.user.email;
  const top = (
    <div className="row btw">
      <span className="logo" style={{ paddingLeft: 0 }}>
        GROVYN<span>✱</span>
      </span>
      <span className="row xs mut">
        {email}
        <button className="btn sm gh" type="button" onClick={() => void signOut()}>
          Sign out
        </button>
      </span>
    </div>
  );
  const contact = (
    <p className="sm mut mt">
      Questions? Email <a href={'mailto:' + CONTACT_EMAIL}>{CONTACT_EMAIL}</a>.
    </p>
  );
  if (g === 'waiting')
    return (
      <>
        {top}
        <h1>You&apos;re approved. Profile setup opens soon.</h1>
        <p className="lead2">
          We open profile setup in small batches so every new creator gets help from the team. We&apos;ll email you at{' '}
          <b>{email}</b> as soon as it&apos;s your turn. Your place is kept.
        </p>
        <section className="card mt">
          <h2>Get ready while you wait</h2>
          <ul className="list">
            {[
              'Pick 3 pieces of your best work to feature first',
              'Write one line about what you create and who it is for',
              'List what brands can book you for, like Reels, photos or events',
            ].map((t) => (
              <li key={t} className="sm">
                <Icon name="check" size={15} />
                {t}
              </li>
            ))}
          </ul>
        </section>
        {contact}
      </>
    );
  if (g === 'review')
    return (
      <>
        {top}
        <h1>Your profile is with the Grovyn team.</h1>
        <p className="lead2">
          A person checks every new profile before it goes public. We&apos;ll email you at <b>{email}</b> when it is
          live or if anything needs a change.
        </p>
        {contact}
      </>
    );
  return (
    <>
      {top}
      <Setup />
      {contact}
    </>
  );
}

function Setup() {
  const ws = useWs();
  const p = ws.profile;
  const ob = useApi(keys.of('getOnboarding'), () => client.getOnboarding({}));
  const [consent, setConsent] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const changes = p.status === 'CHANGES_REQUESTED';
  const checklist = ob.data?.checklist ?? p.publishChecklist;
  const canPublish = ob.data ? ob.data.canPublish : checklist.every((c) => c.done);
  const reviewMessage = ob.data?.reviewMessage ?? p.reviewMessage;
  return (
    <>
      <h1>{changes ? 'Almost there. A few changes needed.' : 'Set up your profile, then publish it.'}</h1>
      <p className="lead2">
        {changes
          ? 'The Grovyn team looked at your profile. Make these changes, then publish it again for review.'
          : 'Nothing about you is public until you publish and a person from the Grovyn team has checked your profile.'}
      </p>
      {changes && reviewMessage ? (
        <section className="card mt" style={{ borderColor: 'var(--wn)' }}>
          <h2>What to change</h2>
          <p className="sm" style={{ margin: 0, whiteSpace: 'pre-line' }}>
            {reviewMessage}
          </p>
        </section>
      ) : null}
      <section className="card mt">
        <h2>Needed to publish</h2>
        <ul className="list">
          {checklist.map((x) => (
            <li className="sm" key={x.key}>
              {x.done ? <Badge text="Done" tone="ok" /> : <Badge text="To do" tone="dash" />}
              {x.label}
            </li>
          ))}
        </ul>
        <div className="row mt">
          <Link className="btn" to="/app/profile">
            Edit my profile
          </Link>
          <Link className="btn gh" to="/app/portfolio">
            Add work
          </Link>
        </div>
      </section>
      <section className="card mt">
        <h2>Profile strength · {p.strength.percent}%</h2>
        <ul className="list">
          {p.strength.checks.map((x) => (
            <li className="sm" key={x.key}>
              {x.done ? <Badge text="Done" tone="ok" /> : <Badge text="To do" tone="dash" />}
              {x.label}
            </li>
          ))}
        </ul>
      </section>
      <section className="card mt">
        <h2>Publish</h2>
        <label className="row sm">
          <input
            type="checkbox"
            checked={consent}
            onChange={(e) => setConsent(e.target.checked)}
            style={{ accentColor: 'var(--ink)' }}
          />{' '}
          I agree that my profile, the work I add and the links I choose are shown publicly on Grovyn. My email, phone,
          payment details and business records stay private.
        </label>
        <p className="err" role="alert">
          {err}
        </p>
        <div className="row mt">
          <button
            className="btn pri"
            type="button"
            disabled={busy || !ob.data}
            onClick={async () => {
              if (!canPublish) return setErr('Finish the items marked "To do" above first.');
              if (!consent) return setErr('Agree to publication to continue.');
              setErr('');
              setBusy(true);
              try {
                await ws.run(() =>
                  client.publishMyProfile({
                    body: { publicationConsent: true, consentVersion: ob.data!.consentVersion },
                  })
                );
                ws.toast('Sent to the Grovyn team for review.');
              } catch {
                /* the toast already says why */
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? 'Publishing…' : 'Publish my profile'}
          </button>
        </div>
      </section>
    </>
  );
}
