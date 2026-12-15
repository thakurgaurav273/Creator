// Staff sign-in (D7, ADR-012): password, then a code from an authenticator app. New staff arrive through an
// emailed invitation (#/accept-invite?token=…), choose a password and set up the app. The gate follows the
// server's answer to GET /admin/me: 401 UNAUTHENTICATED, MFA_REQUIRED or MFA_SETUP_REQUIRED.
import { useEffect, useState, type ReactNode } from 'react';
import qrcode from 'qrcode-generator';
import type { StaffMe } from '@grovyn/api-client';
import { ApiError, client, errorMessage, isCode, keys, useApi, useQueryClient } from './api';

function Shell({ title, lead, children }: { title: string; lead?: string; children: ReactNode }) {
  useEffect(() => {
    document.title = title + ' · Grovyn console';
  }, [title]);
  return (
    <div style={{ minHeight: '100dvh', display: 'grid', placeItems: 'center', padding: 16 }}>
      <section className="card" style={{ width: '100%', maxWidth: 420 }}>
        <div className="logo" style={{ padding: 0, marginBottom: 14 }}>
          GROVYN<span>✱</span>
        </div>
        <h2 style={{ margin: '0 0 4px' }}>{title}</h2>
        {lead ? <p className="sm mut">{lead}</p> : null}
        {children}
      </section>
    </div>
  );
}

function Err({ msg }: { msg: string }) {
  return msg ? (
    <div className="flag r mt" role="alert">
      {msg}
    </div>
  ) : null;
}

/** The invitation token in the address (#/accept-invite?token=…), if any. */
function inviteToken(): string | null {
  const h = window.location.hash;
  if (!h.startsWith('#/accept-invite')) return null;
  return new URLSearchParams(h.split('?')[1] ?? '').get('token');
}

export function AuthGate({ children }: { children: (me: StaffMe) => ReactNode }) {
  const qc = useQueryClient();
  const [invite, setInvite] = useState(inviteToken);
  const me = useApi(keys.me, () => client.getStaffMe({}), { retry: false, staleTime: 30_000, enabled: !invite });
  const refresh = () => qc.invalidateQueries({ queryKey: keys.me });
  if (invite)
    return (
      <AcceptInvite
        token={invite}
        onDone={() => {
          window.history.replaceState(null, '', window.location.pathname + '#overview');
          setInvite(null);
        }}
      />
    );
  if (me.isPending) return null;
  if (me.data) return <>{children(me.data)}</>;
  if (isCode(me.error, 'MFA_REQUIRED')) return <MfaVerify onDone={() => void refresh()} />;
  if (isCode(me.error, 'MFA_SETUP_REQUIRED')) return <MfaSetup onDone={() => void refresh()} />;
  if (!(me.error instanceof ApiError && me.error.status === 401))
    return (
      <Shell title="We couldn't reach the console" lead={errorMessage(me.error)}>
        <button className="btn mt" type="button" onClick={() => void me.refetch()}>
          Try again
        </button>
      </Shell>
    );
  return <SignIn onDone={() => void refresh()} />;
}

function SignIn({ onDone }: { onDone: () => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Shell title="Sign in" lead="Grovyn operations console. Staff only.">
      <form
        noValidate
        onSubmit={async (e) => {
          e.preventDefault();
          if (!email.trim() || !password) return setErr('Enter your email and password.');
          setBusy(true);
          setErr('');
          try {
            await client.staffLogin({ body: { email: email.trim().toLowerCase(), password } });
            onDone();
          } catch (x) {
            setErr(errorMessage(x));
          } finally {
            setBusy(false);
          }
        }}
      >
        <label className="lbl" htmlFor="si1">
          Email
        </label>
        <input
          className="in"
          id="si1"
          type="email"
          autoComplete="username"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <label className="lbl" htmlFor="si2">
          Password
        </label>
        <input
          className="in"
          id="si2"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <Err msg={err} />
        <button className="btn pri mt" type="submit" disabled={busy} style={{ width: '100%' }}>
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
    </Shell>
  );
}

function CodeForm({ submit, button }: { submit: (code: string) => Promise<void>; button: string }) {
  const [code, setCode] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <form
      noValidate
      onSubmit={async (e) => {
        e.preventDefault();
        if (!/^\d{6}$/.test(code.trim())) return setErr('Enter the 6-digit code from your authenticator app.');
        setBusy(true);
        setErr('');
        try {
          await submit(code.trim());
        } catch (x) {
          setErr(errorMessage(x));
          setBusy(false);
        }
      }}
    >
      <label className="lbl" htmlFor="mf1">
        6-digit code
      </label>
      <input
        className="in"
        id="mf1"
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={6}
        value={code}
        onChange={(e) => setCode(e.target.value)}
      />
      <Err msg={err} />
      <button className="btn pri mt" type="submit" disabled={busy} style={{ width: '100%' }}>
        {busy ? 'Checking…' : button}
      </button>
    </form>
  );
}

function MfaVerify({ onDone }: { onDone: () => void }) {
  return (
    <Shell title="Enter your code" lead="Open your authenticator app and enter the current code for Grovyn.">
      <CodeForm
        button="Continue"
        submit={async (code) => {
          await client.verifyMfa({ body: { code } });
          onDone();
        }}
      />
      <SignOutLink />
    </Shell>
  );
}

function MfaSetup({ onDone }: { onDone: () => void }) {
  const setup = useApi(keys.of('startMfaSetup'), () => client.startMfaSetup({}), {
    retry: false,
    staleTime: Infinity,
  });
  const qr = setup.data ? qrImage(setup.data.otpauthUrl) : '';
  return (
    <Shell
      title="Set up your authenticator app"
      lead="Every staff account uses a code from an authenticator app (such as Google Authenticator or 1Password) when signing in."
    >
      {setup.isError ? (
        <Err msg={errorMessage(setup.error)} />
      ) : !setup.data ? (
        <p className="sm mut">Preparing…</p>
      ) : (
        <>
          <ol className="sm" style={{ paddingLeft: 18 }}>
            <li>Scan this code with the app, or type the key below.</li>
            <li>Enter the 6-digit code the app shows.</li>
          </ol>
          {qr ? (
            <img
              src={qr}
              alt="QR code for your authenticator app"
              style={{ display: 'block', margin: '8px auto' }}
            />
          ) : null}
          <p className="xs mut" style={{ wordBreak: 'break-all' }}>
            Key: <code>{setup.data.secret}</code>
          </p>
          <CodeForm
            button="Turn on and continue"
            submit={async (code) => {
              await client.enrollMfa({ body: { code } });
              onDone();
            }}
          />
        </>
      )}
      <SignOutLink />
    </Shell>
  );
}

function AcceptInvite({ token, onDone }: { token: string; onDone: () => void }) {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Shell title="Join the Grovyn console" lead="Choose a password. Next you set up your authenticator app.">
      <form
        noValidate
        onSubmit={async (e) => {
          e.preventDefault();
          if (password.length < 12) return setErr('Use at least 12 characters.');
          if (password !== confirm) return setErr('The two passwords do not match.');
          setBusy(true);
          setErr('');
          try {
            await client.acceptStaffInvite({ body: { token, password } });
            onDone();
          } catch (x) {
            setErr(
              x instanceof ApiError && (x.status === 410 || x.code === 'TOKEN_INVALID')
                ? 'This invitation has expired or was already used. Ask a super admin for a new one.'
                : errorMessage(x)
            );
            setBusy(false);
          }
        }}
      >
        <label className="lbl" htmlFor="ai1">
          Password (at least 12 characters)
        </label>
        <input
          className="in"
          id="ai1"
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <label className="lbl" htmlFor="ai2">
          Repeat the password
        </label>
        <input
          className="in"
          id="ai2"
          type="password"
          autoComplete="new-password"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
        />
        <Err msg={err} />
        <button className="btn pri mt" type="submit" disabled={busy} style={{ width: '100%' }}>
          {busy ? 'Saving…' : 'Continue'}
        </button>
      </form>
    </Shell>
  );
}

/** Ends the half-finished sign-in (password done, code not yet) so someone else can sign in. */
function SignOutLink() {
  const qc = useQueryClient();
  return (
    <p className="xs mut mt" style={{ textAlign: 'center' }}>
      <button
        className="btn sm"
        type="button"
        onClick={async () => {
          try {
            await client.staffLogout({});
          } finally {
            qc.clear();
            window.location.reload();
          }
        }}
      >
        Use a different account
      </button>
    </p>
  );
}

function qrImage(text: string): string {
  try {
    const qr = qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    return qr.createDataURL(4, 2);
  } catch {
    return '';
  }
}
