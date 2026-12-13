import { useState } from 'react';
import { useNavigate } from 'react-router';
import { CONTACT_EMAIL, fmtDayLong, gateResubmitSchema, type GateInfo } from '@grovyn/contracts';
import { Badge, Icon } from '@grovyn/ui';
import { useWs } from '../context';
import { useLegacyForm } from '../Modal';

/** Applicant status screens (legacy vGate, WS L657–680). Shown in the demo when the account switch is not Live. */
export function Gate() {
  const ws = useWs();
  const navigate = useNavigate();
  const acct = ws.S.acct;
  if (acct === 'waiting' || acct === 'onboarding' || acct === 'review') return <SetupGate state={acct} />;
  return (
    <ApplicationStatus
      state={acct === 'live' ? 'pending' : acct}
      email={ws.S.me.email}
      displayName={ws.S.me.display}
      city={ws.S.me.city}
      gate={ws.S.gate}
      onSignOut={() => navigate('/login?signedOut=1')}
      onResubmit={async (v) => {
        await ws.act({ type: 'gate.resubmit', ...v });
        ws.toast("Sent for review again. We'll email you with an update.");
        window.scrollTo(0, 0);
      }}
      onError={(m) => ws.toast(m, true)}
    />
  );
}

export function ApplicationStatus({
  state,
  email,
  displayName,
  city,
  gate,
  onSignOut,
  onResubmit,
  onError,
}: {
  state: 'pending' | 'changes' | 'rejected';
  email: string;
  displayName: string;
  city: string;
  gate: GateInfo;
  onSignOut: () => void;
  onResubmit: (v: { name: string; city: string; link: string; note: string }) => Promise<void>;
  onError: (msg: string) => void;
}) {
  const top = (
    <div className="row btw">
      <span className="logo" style={{ paddingLeft: 0 }}>
        GROVYN<span>✱</span>
      </span>
      <span className="row xs mut">
        {email}
        <button className="btn sm gh" type="button" onClick={onSignOut}>
          Sign out
        </button>
      </span>
    </div>
  );
  const refBox = (
    <section className="card mt">
      <div className="row btw">
        <div>
          <div className="xs mut" style={{ fontWeight: 700, letterSpacing: '.08em' }}>
            YOUR REFERENCE
          </div>
          <b style={{ font: '700 1.15rem var(--fm)' }}>{gate.ref}</b>
        </div>
        <span className="xs mut">Applied {fmtDayLong(gate.applied)}</span>
      </div>
    </section>
  );
  const contact = (
    <p className="sm mut mt">
      Questions? Email <a href={'mailto:' + CONTACT_EMAIL}>{CONTACT_EMAIL}</a> and mention your reference.
    </p>
  );
  if (state === 'pending') {
    const steps: [string, string, string][] = [
      ['Application sent', fmtDayLong(gate.applied), 'on'],
      ['Email confirmed', fmtDayLong(gate.applied), 'on'],
      ['Reviewed by the Grovyn team', 'In progress', 'now'],
      ['Profile goes live', 'Next', ''],
    ];
    return (
      <>
        {top}
        <h1>Your application is under review.</h1>
        <p className="lead2">
          A person from the Grovyn team reviews every application before a profile goes public. We&apos;ll email you at{' '}
          <b>{email}</b> as soon as there&apos;s an update.
        </p>
        {refBox}
        <section className="card mt">
          <h2>Where you are</h2>
          <ul className="tl">
            {steps.map((s, i) => (
              <li key={s[0]}>
                <span className={'dot2 ' + s[2]} aria-hidden="true">
                  {s[2] === 'on' ? '✓' : i + 1}
                </span>
                <div>
                  <b className="sm">{s[0]}</b>
                  <div className="xs mut">{s[1]}</div>
                </div>
              </li>
            ))}
          </ul>
        </section>
        <section className="card mt">
          <h2>Get ready while you wait</h2>
          <ul className="list">
            {[
              'Pick 3 pieces of your best work to feature first',
              'Write one line about what you create and who it is for',
              'List what brands can book you for, like Reels, photos or events',
              'Make sure the links you shared are public',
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
  }
  if (state === 'changes') {
    return (
      <>
        {top}
        <h1>Almost there. A few changes needed.</h1>
        <p className="lead2">Our team looked at your application. Make these changes and send it back for review.</p>
        {refBox}
        <section className="card mt" style={{ borderColor: 'var(--wn)' }}>
          <h2>What to change</h2>
          <ol className="sm" style={{ margin: 0, paddingLeft: 20 }}>
            {gate.changes.map((c) => (
              <li key={c} style={{ margin: '6px 0' }}>
                {c}
              </li>
            ))}
          </ol>
        </section>
        <section className="card mt">
          <h2>Update your application</h2>
          <ResubmitForm displayName={displayName} city={city} onResubmit={onResubmit} onError={onError} />
        </section>
        {contact}
      </>
    );
  }
  return (
    <>
      {top}
      <h1>We couldn&apos;t approve your profile this time.</h1>
      <p className="lead2">
        This isn&apos;t a judgement of your talent. Most of the time it means we couldn&apos;t see enough of your work.
      </p>
      {refBox}
      <section className="card mt">
        <h2>Why</h2>
        <p className="sm" style={{ margin: 0 }}>
          {gate.reason}
        </p>
      </section>
      <section className="card mt">
        <h2>What you can do</h2>
        <ul className="list">
          {[
            'Make sure your Instagram account or portfolio link is public',
            'Feature work you made yourself',
            'Add a short line about what you create',
          ].map((t) => (
            <li key={t} className="sm">
              <Icon name="check" size={15} />
              {t}
            </li>
          ))}
          <li className="sm">
            <Icon name="cal" size={15} />
            <span>
              You can apply again from <b>{fmtDayLong(gate.reapply)}</b>.
            </span>
          </li>
        </ul>
      </section>
      {contact}
    </>
  );
}

function ResubmitForm({
  displayName,
  city,
  onResubmit,
  onError,
}: {
  displayName: string;
  city: string;
  onResubmit: (v: { name: string; city: string; link: string; note: string }) => Promise<void>;
  onError: (msg: string) => void;
}) {
  const f = useLegacyForm(gateResubmitSchema, { name: displayName, city, link: '', note: '' });
  return (
    <form
      noValidate
      onSubmit={f.handleSubmit(
        (v) => onResubmit({ name: v.name, city: v.city, link: v.link, note: v.note }),
        (errs) => {
          const first = Object.values(errs)[0];
          if (first?.message) onError(String(first.message));
        }
      )}
    >
      <div className="f2">
        <div>
          <label className="lbl" htmlFor="rs1">
            Creator name
          </label>
          <input className="in" id="rs1" {...f.register('name')} />
        </div>
        <div>
          <label className="lbl" htmlFor="rs2">
            City or town
          </label>
          <input className="in" id="rs2" {...f.register('city')} />
        </div>
      </div>
      <label className="lbl" htmlFor="rs3">
        Public link to your work
      </label>
      <input className="in" id="rs3" placeholder="https://" {...f.register('link')} />
      <label className="lbl" htmlFor="rs4">
        Note for the team (optional)
      </label>
      <textarea className="in" id="rs4" style={{ minHeight: 64 }} {...f.register('note')} />
      <div className="row mt">
        <button className="btn pri" type="submit">
          Send for review again
        </button>
      </div>
    </form>
  );
}

/**
 * Screens after approval (Q20): waiting room, profile setup with publication consent, first review.
 * They show only real state: no queue position and no estimated wait (product principles).
 */
function SetupGate({ state }: { state: 'waiting' | 'onboarding' | 'review' }) {
  const ws = useWs();
  const navigate = useNavigate();
  const [consent, setConsent] = useState(false);
  const [err, setErr] = useState('');
  const strength = ws.M.strength();
  const top = (
    <div className="row btw">
      <span className="logo" style={{ paddingLeft: 0 }}>
        GROVYN<span>✱</span>
      </span>
      <span className="row xs mut">
        {ws.S.me.email}
        <button className="btn sm gh" type="button" onClick={() => navigate('/login?signedOut=1')}>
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
  if (state === 'waiting')
    return (
      <>
        {top}
        <h1>You&apos;re approved. Profile setup opens soon.</h1>
        <p className="lead2">
          We open profile setup in small batches so every new creator gets help from the team. We&apos;ll email you at{' '}
          <b>{ws.S.me.email}</b> as soon as it&apos;s your turn. Your place is kept.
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
  if (state === 'review')
    return (
      <>
        {top}
        <h1>Your profile is with the Grovyn team.</h1>
        <p className="lead2">
          A person checks every new profile before it goes public. We&apos;ll email you at <b>{ws.S.me.email}</b> when
          it is live or if anything needs a change.
        </p>
        {contact}
      </>
    );
  return (
    <>
      {top}
      <h1>Set up your profile, then publish it.</h1>
      <p className="lead2">
        Nothing about you is public until you publish and a person from the Grovyn team has checked your profile.
      </p>
      <section className="card mt">
        <h2>Profile strength · {strength.p}%</h2>
        <ul className="list">
          {strength.c.map((x) => (
            <li className="sm" key={x[0]}>
              {x[1] ? <Badge text="Done" tone="ok" /> : <Badge text="To do" tone="dash" />}
              {x[0]}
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
            onClick={async () => {
              if (!consent) return setErr('Agree to publication to continue.');
              setErr('');
              await ws.act({ type: 'profile.publish', consent });
            }}
          >
            Publish my profile
          </button>
        </div>
      </section>
      {contact}
    </>
  );
}
