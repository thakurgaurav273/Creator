// Account screens that no legacy UI had (OPEN_QUESTIONS Q18, Q20). They use the workspace gate layout and CSS,
// and talk to the auth endpoints of BUILD_SPEC §8. Until the API exists they say so and never pretend to succeed.
import { useEffect, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import type { z } from 'zod';
import { NotConnectedError, isApiError } from '@grovyn/api-client';
import { claimSchema, CONTACT_EMAIL, forgotPasswordSchema, loginSchema, statusLinkSchema } from '@grovyn/contracts';
import { useStyleSheet } from '@grovyn/ui';
import css from '../styles/workspace.css?inline';
import { api } from '../config';

function Page({ title, lead, children }: { title: string; lead?: ReactNode; children: ReactNode }) {
  useStyleSheet('workspace', css);
  useEffect(() => {
    document.title = title + ' · Grovyn';
  }, [title]);
  return (
    <div className="gate" id="gate">
      <div className="row btw">
        <Link className="logo" to="/" style={{ paddingLeft: 0 }}>
          GROVYN<span>✱</span>
        </Link>
      </div>
      <h1>{title}</h1>
      {lead ? <p className="lead2">{lead}</p> : null}
      {children}
      <p className="sm mut mt">
        Questions? Email <a href={'mailto:' + CONTACT_EMAIL}>{CONTACT_EMAIL}</a>.
      </p>
    </div>
  );
}

const NOT_CONNECTED = "Sign-in isn't connected yet, so nothing was sent. The Grovyn API goes live in a later release.";

/** Posts to an auth endpoint and turns every outcome into one honest message. */
async function post(path: string, body: unknown, ok: string): Promise<{ ok: boolean; msg: string }> {
  try {
    const { status, data } = await api.request('POST', path, body);
    if (status >= 200 && status < 300) return { ok: true, msg: ok };
    if (status === 410) return { ok: false, msg: 'This link has expired or was already used. Ask for a new one.' };
    if (status === 429) return { ok: false, msg: 'Too many attempts. Please wait a few minutes and try again.' };
    if (isApiError(data)) return { ok: false, msg: data.error.message };
    return { ok: false, msg: 'Something went wrong on our side. Please try again.' };
  } catch (e) {
    return {
      ok: false,
      msg:
        e instanceof NotConnectedError
          ? NOT_CONNECTED
          : "We couldn't reach Grovyn. Check your connection and try again.",
    };
  }
}

function useAuthForm<S extends z.ZodType<Record<string, unknown>, Record<string, unknown>>>(
  schema: S,
  defaults: z.input<S>
) {
  const f = useForm<z.input<S>>({ resolver: zodResolver(schema as never) as never, defaultValues: defaults as never });
  const [result, setResult] = useState<{ ok: boolean; msg: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const first = (Object.values(f.formState.errors)[0] as { message?: string } | undefined)?.message;
  return { f, result, setResult, busy, setBusy, first };
}

function Msg({ result, first }: { result: { ok: boolean; msg: string } | null; first?: string }) {
  if (first)
    return (
      <p className="err" id="merr" role="alert">
        {first}
      </p>
    );
  if (!result)
    return (
      <p className="err" id="merr" role="alert">
        {''}
      </p>
    );
  return result.ok ? (
    <div className="phase mt" role="status">
      <span>{result.msg}</span>
    </div>
  ) : (
    <p className="err" id="merr" role="alert">
      {result.msg}
    </p>
  );
}

export function LoginPage() {
  const [sp] = useSearchParams();
  const a = useAuthForm(loginSchema, { email: '', password: '' });
  return (
    <Page
      title="Sign in"
      lead={
        sp.get('signedOut')
          ? 'You are signed out. Sign in again to open your workspace.'
          : 'Sign in to your Grovyn workspace.'
      }
    >
      <section className="card mt">
        <form
          noValidate
          onSubmit={a.f.handleSubmit(async (v) => {
            a.setBusy(true);
            a.setResult(await post('/auth/login', v, 'Signed in.'));
            a.setBusy(false);
          })}
        >
          <label className="lbl" htmlFor="lg1">
            Email
          </label>
          <input className="in" id="lg1" type="email" autoComplete="email" {...a.f.register('email')} />
          <label className="lbl" htmlFor="lg2">
            Password
          </label>
          <input
            className="in"
            id="lg2"
            type="password"
            autoComplete="current-password"
            {...a.f.register('password')}
          />
          <Msg result={a.result} first={a.first} />
          <div className="row mt">
            <button className="btn pri" type="submit" disabled={a.busy}>
              {a.busy ? 'Signing in…' : 'Sign in'}
            </button>
            <Link className="btn gh" to="/forgot-password">
              Forgot your password?
            </Link>
          </div>
        </form>
      </section>
      <p className="sm mt">
        New to Grovyn? <Link to="/?apply=1">Apply for your free creator profile</Link>. Already applied?{' '}
        <Link to="/apply/status">Check your application</Link>.
      </p>
    </Page>
  );
}

export function ForgotPasswordPage() {
  const a = useAuthForm(forgotPasswordSchema, { email: '' });
  return (
    <Page title="Reset your password" lead="We'll email you a link that works for 30 minutes.">
      <section className="card mt">
        <form
          noValidate
          onSubmit={a.f.handleSubmit(async (v) => {
            a.setBusy(true);
            a.setResult(
              await post('/auth/password/forgot', v, 'If that email has a Grovyn account, a reset link is on its way.')
            );
            a.setBusy(false);
          })}
        >
          <label className="lbl" htmlFor="fp1">
            Email
          </label>
          <input className="in" id="fp1" type="email" autoComplete="email" {...a.f.register('email')} />
          <Msg result={a.result} first={a.first} />
          <div className="row mt">
            <button className="btn pri" type="submit" disabled={a.busy}>
              Send reset link
            </button>
            <Link className="btn gh" to="/login">
              Back to sign in
            </Link>
          </div>
        </form>
      </section>
    </Page>
  );
}

function PasswordPage({
  title,
  lead,
  path,
  okMsg,
  button,
}: {
  title: string;
  lead: string;
  path: string;
  okMsg: string;
  button: string;
}) {
  const [sp] = useSearchParams();
  const token = sp.get('token') ?? '';
  const a = useAuthForm(claimSchema, { password: '', confirm: '' });
  return (
    <Page title={title} lead={lead}>
      <section className="card mt">
        {token ? (
          <form
            noValidate
            onSubmit={a.f.handleSubmit(async (v) => {
              a.setBusy(true);
              a.setResult(await post(path, { token, password: v.password }, okMsg));
              a.setBusy(false);
            })}
          >
            <label className="lbl" htmlFor="pw1">
              New password (at least 10 characters)
            </label>
            <input className="in" id="pw1" type="password" autoComplete="new-password" {...a.f.register('password')} />
            <label className="lbl" htmlFor="pw2">
              Repeat the password
            </label>
            <input className="in" id="pw2" type="password" autoComplete="new-password" {...a.f.register('confirm')} />
            <Msg result={a.result} first={a.first} />
            <div className="row mt">
              <button className="btn pri" type="submit" disabled={a.busy}>
                {button}
              </button>
            </div>
          </form>
        ) : (
          <p className="sm">This page needs the link from your email. Open the link again, or ask for a new one.</p>
        )}
      </section>
    </Page>
  );
}

export function ClaimPage() {
  return (
    <PasswordPage
      title="Set up your account"
      lead="Your application was approved. Choose a password to open your workspace. The link in your email works for 72 hours and only once."
      path="/auth/claim"
      okMsg="Your account is ready. Sign in to continue."
      button="Create my account"
    />
  );
}

export function ResetPasswordPage() {
  return (
    <PasswordPage
      title="Choose a new password"
      lead="The link in your email works for 30 minutes and only once."
      path="/auth/password/reset"
      okMsg="Your password was changed. Sign in with the new one."
      button="Save new password"
    />
  );
}

/** Q18 default: applicants see their status through a link sent to their email, without an account. */
export function ApplicationStatusPage() {
  const a = useAuthForm(statusLinkSchema, { email: '' });
  return (
    <Page
      title="Check your application"
      lead="Enter the email you applied with. We'll send a link that shows where your application is and lets you answer any questions from our team."
    >
      <section className="card mt">
        <form
          noValidate
          onSubmit={a.f.handleSubmit(async (v) => {
            a.setBusy(true);
            a.setResult(
              await post(
                '/public/applications/status-link',
                v,
                'If we have an application for that email, a link is on its way.'
              )
            );
            a.setBusy(false);
          })}
        >
          <label className="lbl" htmlFor="as1">
            Email
          </label>
          <input className="in" id="as1" type="email" autoComplete="email" {...a.f.register('email')} />
          <Msg result={a.result} first={a.first} />
          <div className="row mt">
            <button className="btn pri" type="submit" disabled={a.busy}>
              Email me my status link
            </button>
          </div>
        </form>
      </section>
    </Page>
  );
}

/** Application email confirmation (ADR-009 item 7). Confirms only when the API says so. */
export function ApplicationConfirmPage() {
  const [sp] = useSearchParams();
  const token = sp.get('token') ?? '';
  const [result, setResult] = useState<{ ok: boolean; msg: string } | null>(null);
  useEffect(() => {
    if (!token) return;
    let alive = true;
    void post(
      '/public/applications/confirm-email',
      { token },
      'Your email is confirmed. A person from our team will review your application.'
    ).then((r) => {
      if (alive) setResult(r);
    });
    return () => {
      alive = false;
    };
  }, [token]);
  return (
    <Page title="Confirm your email">
      <section className="card mt">
        {!token ? (
          <p className="sm">
            This page needs the link from your email. Open the link again, or apply again if it has expired.
          </p>
        ) : result ? (
          <Msg result={result} />
        ) : (
          <p className="sm mut">Checking your link…</p>
        )}
      </section>
    </Page>
  );
}
