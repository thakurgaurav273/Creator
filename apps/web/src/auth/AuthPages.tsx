// Account screens that no legacy UI had (OPEN_QUESTIONS Q18, Q20). They use the workspace gate layout and CSS and
// call the auth and applicant endpoints through the generated client. They report success only after a 2xx.
import { useEffect, useState, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import type { ApplicantStatus } from '@grovyn/api-client';
import { claimSchema, CONTACT_EMAIL, forgotPasswordSchema, loginSchema, statusLinkSchema } from '@grovyn/contracts';
import { useStyleSheet } from '@grovyn/ui';
import css from '../styles/workspace.css?inline';
import { ApiError, client, errorMessage } from '../api';

type Result = { ok: boolean; msg: string };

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

/** Runs one API call and turns every outcome into one honest message. */
async function run(fn: () => Promise<unknown>, okMsg: string): Promise<Result> {
  try {
    await fn();
    return { ok: true, msg: okMsg };
  } catch (e) {
    if (e instanceof ApiError && (e.status === 410 || e.code === 'TOKEN_INVALID'))
      return { ok: false, msg: 'This link has expired or was already used. Ask for a new one.' };
    return { ok: false, msg: errorMessage(e) };
  }
}

function useAuthForm<S extends z.ZodType<Record<string, unknown>, Record<string, unknown>>>(
  schema: S,
  defaults: z.input<S>
) {
  const f = useForm<z.input<S>>({ resolver: zodResolver(schema as never) as never, defaultValues: defaults as never });
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const first = (Object.values(f.formState.errors)[0] as { message?: string } | undefined)?.message;
  return { f, result, setResult, busy, setBusy, first };
}

function Msg({ result, first }: { result: Result | null; first?: string }) {
  if (first || !result)
    return (
      <p className="err" id="merr" role="alert">
        {first ?? ''}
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
  const navigate = useNavigate();
  const a = useAuthForm(loginSchema, { email: '', password: '' });
  const next = sp.get('next');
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
            const r = await run(
              () => client.login({ body: { email: v.email.trim().toLowerCase(), password: v.password } }),
              'Signed in.'
            );
            a.setBusy(false);
            if (r.ok) navigate(next?.startsWith('/app') ? next : '/app/today');
            else a.setResult(r);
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
              await run(
                () => client.forgotPassword({ body: { email: v.email.trim().toLowerCase() } }),
                'If that email has a Grovyn account, a reset link is on its way.'
              )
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

function PasswordPage(p: {
  title: string;
  lead: string;
  okMsg: string;
  button: string;
  submit: (token: string, password: string) => Promise<unknown>;
  /** Where to go after success (the claim signs the creator in). */
  then?: string;
}) {
  const [sp] = useSearchParams();
  const navigate = useNavigate();
  const token = sp.get('token') ?? '';
  const a = useAuthForm(claimSchema, { password: '', confirm: '' });
  return (
    <Page title={p.title} lead={p.lead}>
      <section className="card mt">
        {token ? (
          <form
            noValidate
            onSubmit={a.f.handleSubmit(async (v) => {
              a.setBusy(true);
              const r = await run(() => p.submit(token, v.password), p.okMsg);
              a.setBusy(false);
              if (r.ok && p.then) navigate(p.then);
              else a.setResult(r);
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
            {a.result?.ok ? (
              <p className="sm mt">
                <Link to="/login">Sign in</Link>
              </p>
            ) : (
              <div className="row mt">
                <button className="btn pri" type="submit" disabled={a.busy}>
                  {p.button}
                </button>
              </div>
            )}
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
      okMsg="Your account is ready."
      button="Create my account"
      submit={(token, password) => client.claimAccount({ body: { token, password } })}
      then="/app/today"
    />
  );
}

export function ResetPasswordPage() {
  return (
    <PasswordPage
      title="Choose a new password"
      lead="The link in your email works for 30 minutes and only once."
      okMsg="Your password was changed. Sign in with the new one."
      button="Save new password"
      submit={(token, password) => client.resetPassword({ body: { token, password } })}
    />
  );
}

/** What each application state means for the applicant. Real state only: no queue position or wait time. */
function stateText(s: ApplicantStatus): string {
  switch (s.state) {
    case 'APPLICATION_SUBMITTED':
      return s.emailConfirmed
        ? 'We received your application. A person from our team will review it.'
        : 'We received your application. Please confirm your email first: the link is in the email we sent you.';
    case 'UNDER_REVIEW':
      return 'Our team is reviewing your application.';
    case 'ADDITIONAL_INFORMATION_REQUIRED':
      return 'Our team needs a little more information from you.';
    case 'WAITING_FOR_CAPACITY':
      return 'Your application is approved. We are letting creators in a few at a time, and we will email you your setup link when it is your turn.';
    case 'APPROVED':
      return 'Your application is approved. Check your email for the link to set up your account.';
    case 'REJECTED':
      return 'We could not approve your application this time.';
    case 'ACTIVATED':
      return 'Your account is set up. Sign in to open your workspace.';
  }
}

const respondSchema = z.object({
  displayName: z.string().trim().min(2, 'Add your name as it should appear.').max(60),
  city: z.string().trim().min(2, 'Add your city.').max(80),
  link: z
    .string()
    .trim()
    .regex(/^https?:\/\/\S+\.\S+/, 'Add a full link starting with https://'),
  note: z.string().trim().max(500),
});

function StatusWithToken({ token }: { token: string }) {
  const [status, setStatus] = useState<ApplicantStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const a = useAuthForm(respondSchema, { displayName: '', city: '', link: '', note: '' });
  const load = async () => {
    try {
      setStatus(await client.getApplicationStatus({ body: { token } }));
    } catch (e) {
      setError(
        e instanceof ApiError && (e.status === 410 || e.code === 'TOKEN_INVALID')
          ? 'This link has expired. Ask for a new one below.'
          : errorMessage(e)
      );
    }
  };
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);
  if (error)
    return (
      <p className="err" role="alert">
        {error}
      </p>
    );
  if (!status) return <p className="sm mut">Loading your application…</p>;
  const info = status.informationRequest;
  return (
    <>
      <p className="sm mut">Reference {status.reference}</p>
      <div className="phase mt" role="status">
        <span>{stateText(status)}</span>
      </div>
      {status.rejection ? (
        <>
          <p className="mt">{status.rejection.message}</p>
          {status.rejection.reapplyFrom ? (
            <p className="sm mut">You can apply again from {status.rejection.reapplyFrom}.</p>
          ) : null}
        </>
      ) : null}
      {status.state === 'ACTIVATED' ? (
        <p className="mt">
          <Link className="btn pri" to="/login">
            Sign in
          </Link>
        </p>
      ) : null}
      {info ? (
        <section className="card mt">
          <h3>Question from our team</h3>
          <p>{info.message}</p>
          {info.respondedAt ? (
            <p className="sm mut">
              Thank you. You answered on {new Date(info.respondedAt).toLocaleDateString('en-IN')}.
            </p>
          ) : (
            <form
              noValidate
              onSubmit={a.f.handleSubmit(async (v) => {
                a.setBusy(true);
                const r = await run(
                  () => client.respondToInformationRequest({ body: { token, ...v, note: v.note || undefined } }),
                  'Thank you. Our team will look at your answer.'
                );
                a.setBusy(false);
                a.setResult(r);
                if (r.ok) await load();
              })}
            >
              <label className="lbl" htmlFor="ar1">
                Your name as it should appear
              </label>
              <input className="in" id="ar1" {...a.f.register('displayName')} />
              <label className="lbl" htmlFor="ar2">
                City
              </label>
              <input className="in" id="ar2" {...a.f.register('city')} />
              <label className="lbl" htmlFor="ar3">
                A link to your work
              </label>
              <input className="in" id="ar3" placeholder="https://" {...a.f.register('link')} />
              <label className="lbl" htmlFor="ar4">
                Anything else (optional)
              </label>
              <textarea className="in" id="ar4" rows={3} {...a.f.register('note')} />
              <Msg result={a.result} first={a.first} />
              <div className="row mt">
                <button className="btn pri" type="submit" disabled={a.busy}>
                  Send my answer
                </button>
              </div>
            </form>
          )}
        </section>
      ) : null}
    </>
  );
}

/** Q18 default: applicants see their status through a link sent to their email, without an account. */
export function ApplicationStatusPage() {
  const [sp] = useSearchParams();
  const token = sp.get('token') ?? '';
  const a = useAuthForm(statusLinkSchema, { email: '' });
  return (
    <Page
      title="Check your application"
      lead={
        token
          ? undefined
          : "Enter the email you applied with. We'll send a link that shows where your application is and lets you answer any questions from our team."
      }
    >
      {token ? (
        <section className="card mt">
          <StatusWithToken token={token} />
        </section>
      ) : null}
      <section className="card mt">
        <form
          noValidate
          onSubmit={a.f.handleSubmit(async (v) => {
            a.setBusy(true);
            a.setResult(
              await run(
                () => client.requestApplicationStatusLink({ body: { email: v.email.trim().toLowerCase() } }),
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

/** Confirms a token from an email link once, and says what happened. */
function TokenPage({
  title,
  missing,
  confirm,
}: {
  title: string;
  missing: string;
  confirm: (token: string) => Promise<Result>;
}) {
  const [sp] = useSearchParams();
  const token = sp.get('token') ?? '';
  const [result, setResult] = useState<Result | null>(null);
  useEffect(() => {
    if (!token) return;
    let alive = true;
    void confirm(token).then((r) => {
      if (alive) setResult(r);
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);
  return (
    <Page title={title}>
      <section className="card mt">
        {!token ? (
          <p className="sm">{missing}</p>
        ) : result ? (
          <Msg result={result} />
        ) : (
          <p className="sm mut">Checking your link…</p>
        )}
      </section>
    </Page>
  );
}

/** Application email confirmation (ADR-009 item 7). Confirms only when the API says so. */
export function ApplicationConfirmPage() {
  return (
    <TokenPage
      title="Confirm your email"
      missing="This page needs the link from your email. Open the link again, or apply again if it has expired."
      confirm={(token) =>
        run(
          () => client.confirmApplicationEmail({ body: { token } }),
          'Your email is confirmed. A person from our team will review your application.'
        )
      }
    />
  );
}

/** A new email address for an account (ADR-012.15: the link goes to /confirm-email). */
export function ConfirmEmailChangePage() {
  return (
    <TokenPage
      title="Confirm your new email"
      missing="This page needs the link from your email. Open the link again, or ask for a new one in Settings."
      confirm={(token) =>
        run(
          () => client.confirmEmailChange({ body: { token } }),
          'Your new email is confirmed. Use it the next time you sign in.'
        )
      }
    />
  );
}
