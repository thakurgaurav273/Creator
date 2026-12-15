// Landing dialogs: creator application and brand requirement (legacy/landing.html L584–647, L825–1077).
import { useEffect, useImperativeHandle, useRef, useState, type ReactNode, type Ref } from 'react';
import { useForm, type FieldErrors, type FieldValues, type Path, type UseFormRegister } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  applyStep1Schema,
  applyStep2Schema,
  BUDGET_RANGES,
  CATEGORIES,
  CG_DISTRICTS_UI,
  CONSENT_VERSION,
  CREATOR_CATEGORY_NOT_SURE,
  brandRequirementSchema,
  INDUSTRIES,
  LOCATION_OTHER,
  normaliseInstagram,
  stripPhone,
  TIMELINES,
} from '@grovyn/contracts';
import type { BrandEnquirySubmitRequest } from '@grovyn/api-client';
import { ApiError, client } from '../api';
import { Turnstile, turnstileEnabled } from '../shared/Turnstile';

export interface DialogHandle {
  open: () => void;
}
const newId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : 'id-' + Date.now() + '-' + Math.random().toString(16).slice(2);

function Alert({ type, children }: { type: 'good' | 'bad'; children: ReactNode }) {
  return <div className={'alert ' + type}>{children}</div>;
}

/** Native <dialog> with the legacy behaviour: showModal, backdrop click closes, focus returns to the opener. */
function useDialog(ref: Ref<DialogHandle> | undefined, onOpen: () => void, onClosed: () => void) {
  const dlg = useRef<HTMLDialogElement>(null);
  const last = useRef<Element | null>(null);
  useImperativeHandle(ref, () => ({
    open() {
      const d = dlg.current;
      if (!d) return;
      last.current = document.activeElement;
      if (typeof d.showModal === 'function') d.showModal();
      else d.setAttribute('open', '');
      onOpen();
      const first = d.querySelector<HTMLElement>('input:not([tabindex="-1"]), select, textarea');
      if (first) setTimeout(() => first.focus(), 30);
    },
  }));
  const props = {
    ref: dlg,
    onClose: () => {
      (last.current as HTMLElement | null)?.focus?.();
      onClosed();
    },
    onClick: (e: React.MouseEvent) => {
      if (e.target === dlg.current) dlg.current?.close();
    },
  };
  return { dlg, props, close: () => dlg.current?.close() };
}

function Field<T extends FieldValues>({
  id,
  name,
  label,
  errors,
  children,
  hint,
}: {
  id: string;
  name: Path<T>;
  label: ReactNode;
  errors: FieldErrors<T>;
  children: ReactNode;
  hint?: ReactNode;
  register?: UseFormRegister<T>;
}) {
  const msg = (errors[name] as { message?: string } | undefined)?.message;
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children}
      {hint}
      <div className="err" id={id + '_e'}>
        {msg || ''}
      </div>
    </div>
  );
}
const invalid = (errors: FieldErrors, name: string, id: string) =>
  errors[name] ? { 'aria-invalid': true as const, 'aria-describedby': id + '_e' } : { 'aria-invalid': false as const };

type Step1 = { fullName: string; email: string; category: string };
type Step2 = {
  location: string;
  city: string;
  instagram: string;
  otherLink: string;
  intro: string;
  phone: string;
  ageConfirmed: boolean;
  consent: boolean;
  inviteCode: string;
  website_hp: string;
};

export function ApplyDialog({ ref }: { ref?: Ref<DialogHandle> }) {
  const [step, setStep] = useState<1 | 2>(1);
  const [alert, setAlert] = useState<ReactNode>(null);
  const [done, setDone] = useState<{ ref: string; email: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const submissionId = useRef(newId());
  const [token, setToken] = useState<string | null>(null);
  const [tsReset, setTsReset] = useState(0);
  const s1 = useForm<Step1>({
    resolver: zodResolver(applyStep1Schema),
    defaultValues: { fullName: '', email: '', category: '' },
  });
  const s2 = useForm<Step2>({
    resolver: zodResolver(applyStep2Schema) as never,
    defaultValues: {
      location: '',
      city: '',
      instagram: '',
      otherLink: '',
      intro: '',
      phone: '',
      ageConfirmed: false,
      consent: false,
      // A link from an invitation message (/?apply=1&invite=GRV-…) fills the code in.
      inviteCode: new URLSearchParams(window.location.search).get('invite')?.slice(0, 40) ?? '',
      website_hp: '',
    },
  });
  const introLen = (s2.watch('intro') || '').length;
  const reset = () => {
    s1.reset();
    s2.reset();
    setDone(null);
    setAlert(null);
    setStep(1);
  };
  const { props, close } = useDialog(
    ref,
    () => undefined,
    () => {
      if (done) reset();
    }
  );
  useEffect(() => {
    setTimeout(() => document.getElementById(step === 1 ? 'a_name' : 'a_loc')?.focus(), 30);
  }, [step]);

  const next = s1.handleSubmit(
    () => {
      setAlert(null);
      setStep(2);
    },
    () => document.querySelector<HTMLElement>('#stepA [aria-invalid=true]')?.focus()
  );
  const submit = s2.handleSubmit(
    async (v) => {
      if (busy) return;
      setAlert(null);
      if (v.website_hp) return;
      if (turnstileEnabled && !token) {
        setAlert(<Alert type="bad">Please complete the check below, then submit again.</Alert>);
        return;
      }
      const a = s1.getValues();
      const payload = {
        submissionId: submissionId.current,
        fullName: a.fullName.trim(),
        email: a.email.trim().toLowerCase(),
        category: a.category,
        location: v.location,
        city: v.city.trim() || null,
        instagram: normaliseInstagram(v.instagram) || null,
        otherLink: v.otherLink.trim() || null,
        intro: v.intro.trim() || null,
        phone: stripPhone(v.phone) || null,
        ageConfirmed: true as const,
        consentVersion: CONSENT_VERSION,
        website_hp: '',
        // The form resolver drops fields the shared schema does not know, so this is read from the form directly.
        inviteCode: s2.getValues('inviteCode').trim() || null,
        turnstileToken: token,
        source: 'landing' as const,
      };
      setBusy(true);
      try {
        const r = await client.submitApplication({ body: payload, idempotencyKey: submissionId.current });
        setDone({ ref: r.reference, email: payload.email });
        submissionId.current = newId();
      } catch (e) {
        if (!(e instanceof ApiError)) {
          setAlert(
            <Alert type="bad">
              We couldn&apos;t reach Grovyn. Check your connection and try again. Your details are still here.
            </Alert>
          );
        } else if (e.code === 'APPLICATION_EXISTS') {
          setAlert(
            <Alert type="bad">
              You already have an application with this email. Check your inbox for the reference, or open{' '}
              <a href="/apply/status">your application status</a>.
            </Alert>
          );
        } else if (e.code === 'ACCOUNT_EXISTS') {
          setAlert(
            <Alert type="bad">
              {e.message} <a href="/login">Sign in</a>
            </Alert>
          );
        } else if (e.code === 'VALIDATION_FAILED') {
          let toStep1 = false;
          Object.entries(e.fields).forEach(([k, m]) => {
            if (k in s1.getValues()) {
              s1.setError(k as keyof Step1, { message: m });
              toStep1 = true;
            } else if (k in s2.getValues()) s2.setError(k as keyof Step2, { message: m });
          });
          if (toStep1) setStep(1);
          setAlert(<Alert type="bad">Please check the highlighted fields.</Alert>);
        } else if (e.code === 'RATE_LIMITED') {
          setAlert(
            <Alert type="bad">
              Too many attempts. Please wait a few minutes and try again. Your details are still here.
            </Alert>
          );
        } else if (e.code === 'APPLICATIONS_PAUSED') {
          setAlert(
            <Alert type="bad">
              Applications are paused for a short while. Your details are still here, so please try again later. If you were
              given an invite code, add it in the last step.
            </Alert>
          );
        } else if (e.status === 422) {
          setAlert(<Alert type="bad">{e.message}</Alert>);
        } else {
          setAlert(
            <Alert type="bad">Something went wrong on our side. Your details are still here. Please try again.</Alert>
          );
        }
      } finally {
        setBusy(false);
        setTsReset((n) => n + 1);
      }
    },
    () => document.querySelector<HTMLElement>('#stepB [aria-invalid=true]')?.focus()
  );
  const e1 = s1.formState.errors;
  const e2 = s2.formState.errors;
  return (
    <dialog id="applyDlg" aria-labelledby="applyTitle" {...props}>
      <form
        id="applyForm"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (step === 1) void next();
          else void submit();
        }}
      >
        <div className="mh">
          <h2 id="applyTitle">Apply for your free creator profile</h2>
          <button className="x" type="button" aria-label="Close" onClick={close}>
            ×
          </button>
        </div>
        <div className="mb">
          <div className="prog" aria-hidden="true" hidden={!!done}>
            <span className="on" id="p1" />
            <span id="p2" className={step === 2 ? 'on' : undefined} />
          </div>
          <p className="mono" id="stepLabel" style={{ marginBottom: 14 }} hidden={!!done}>
            {step === 1 ? 'Step 01 of 02 · About you' : 'Step 02 of 02 · Your work'}
          </p>
          <div id="applyAlert" role="alert">
            {alert}
          </div>
          <div id="stepA" hidden={step !== 1 || !!done}>
            <Field<Step1> id="a_name" name="fullName" label="Full name" errors={e1}>
              <input
                className="in"
                id="a_name"
                autoComplete="name"
                required
                {...invalid(e1, 'fullName', 'a_name')}
                {...s1.register('fullName')}
              />
            </Field>
            <Field<Step1>
              id="a_email"
              name="email"
              label="Email"
              errors={e1}
              hint={
                <div className="hint">
                  We&apos;ll send your reference number and next steps here. Never shown publicly.
                </div>
              }
            >
              <input
                className="in"
                id="a_email"
                type="email"
                autoComplete="email"
                required
                {...invalid(e1, 'email', 'a_email')}
                {...s1.register('email')}
              />
            </Field>
            <Field<Step1> id="a_cat" name="category" label="What do you mainly create?" errors={e1}>
              <select
                className="in"
                id="a_cat"
                required
                {...invalid(e1, 'category', 'a_cat')}
                {...s1.register('category')}
              >
                <option value="">Choose a category</option>
                {CATEGORIES.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </Field>
          </div>
          <div id="stepB" hidden={step !== 2 || !!done}>
            <div className="two">
              <Field<Step2> id="a_loc" name="location" label="Where are you based?" errors={e2}>
                <select
                  className="in"
                  id="a_loc"
                  required
                  {...invalid(e2, 'location', 'a_loc')}
                  {...s2.register('location')}
                >
                  <option value="">Choose</option>
                  {[...CG_DISTRICTS_UI.map((d) => d + ', Chhattisgarh'), ...LOCATION_OTHER].map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </Field>
              <Field<Step2>
                id="a_city"
                name="city"
                label={
                  <>
                    City or town <small>(optional)</small>
                  </>
                }
                errors={e2}
              >
                <input className="in" id="a_city" autoComplete="address-level2" {...s2.register('city')} />
              </Field>
            </div>
            <Field<Step2>
              id="a_ig"
              name="instagram"
              label={
                <>
                  Instagram handle <small>(or add another link below)</small>
                </>
              }
              errors={e2}
            >
              <input
                className="in"
                id="a_ig"
                placeholder="@yourhandle"
                autoComplete="off"
                {...invalid(e2, 'instagram', 'a_ig')}
                {...s2.register('instagram')}
              />
            </Field>
            <Field<Step2>
              id="a_link"
              name="otherLink"
              label={
                <>
                  Another link to your work <small>(YouTube, portfolio, website)</small>
                </>
              }
              errors={e2}
              hint={
                <div className="hint">
                  We review your work, so please add at least one link. No password needed, ever.
                </div>
              }
            >
              <input
                className="in"
                id="a_link"
                type="url"
                placeholder="https://"
                {...invalid(e2, 'otherLink', 'a_link')}
                {...s2.register('otherLink')}
              />
            </Field>
            <Field<Step2>
              id="a_intro"
              name="intro"
              label={
                <>
                  A line about what you make <small>(optional)</small>
                </>
              }
              errors={e2}
              hint={
                <div className="hint">
                  <span id="introCount">{introLen}</span>/300
                </div>
              }
            >
              <textarea className="in" id="a_intro" maxLength={300} {...s2.register('intro')} />
            </Field>
            <Field<Step2>
              id="a_phone"
              name="phone"
              label={
                <>
                  Phone <small>(optional, never public)</small>
                </>
              }
              errors={e2}
            >
              <input
                className="in"
                id="a_phone"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                placeholder="10-digit mobile number"
                {...invalid(e2, 'phone', 'a_phone')}
                {...s2.register('phone')}
              />
            </Field>
            <Field<Step2>
              id="a_invite"
              name="inviteCode"
              label={
                <>
                  Invite code <small>(optional)</small>
                </>
              }
              errors={e2}
            >
              <input
                className="in"
                id="a_invite"
                autoComplete="off"
                autoCapitalize="characters"
                placeholder="GRV-XXXXX-XXXXX"
                maxLength={40}
                {...invalid(e2, 'inviteCode', 'a_invite')}
                {...s2.register('inviteCode')}
              />
            </Field>
            <label className="check">
              <input type="checkbox" id="a_age" {...s2.register('ageConfirmed')} /> I am 18 or older.
            </label>
            <div className="err" id="a_age_e">
              {e2.ageConfirmed?.message || ''}
            </div>
            <label className="check">
              <input type="checkbox" id="a_consent" {...s2.register('consent')} /> I agree that Grovyn may store and
              review my application as described in the{' '}
              <a href="/privacy" className="privacyInline" target="_blank" rel="noopener">
                privacy policy
              </a>
              .
            </label>
            <div className="err" id="a_consent_e">
              {e2.consent?.message || ''}
            </div>
            <Turnstile onToken={setToken} resetKey={tsReset} />
            <div className="hp" aria-hidden="true">
              <label htmlFor="a_hp">Website</label>
              <input id="a_hp" tabIndex={-1} autoComplete="off" {...s2.register('website_hp')} />
            </div>
          </div>
          <div id="applyDone" hidden={!done}>
            {done ? (
              <>
                <div className="alert good">
                  <b>Application received. Thank you!</b>
                </div>
                {done.ref ? (
                  <>
                    <p>Your reference:</p>
                    <div className="ref">{done.ref}</div>
                  </>
                ) : null}
                <p>
                  We&apos;ve sent next steps to <b>{done.email}</b>. Confirm your email, and a person from our team will
                  review your application.
                </p>
                <button className="btn pri" type="button" onClick={close}>
                  Done
                </button>
              </>
            ) : null}
          </div>
        </div>
        <div className="mf" id="applyFoot" hidden={!!done}>
          <button className="btn sm" type="button" id="applyBack" hidden={step !== 2} onClick={() => setStep(1)}>
            Back
          </button>
          <span />
          <button className="btn pri" type="submit" id="applyNext" hidden={step !== 1}>
            Continue
          </button>
          <button className="btn pri" type="submit" id="applySubmit" hidden={step !== 2} disabled={busy}>
            {busy ? 'Submitting…' : 'Submit application'}
          </button>
        </div>
      </form>
    </dialog>
  );
}

type Brand = {
  name: string;
  company: string;
  email: string;
  phone: string;
  website: string;
  city: string;
  industry: string;
  creatorCategory: string;
  budget: string;
  timeline: string;
  message: string;
  consent: boolean;
  website_hp: string;
};

export function BrandDialog({ ref }: { ref?: Ref<DialogHandle> }) {
  const [alert, setAlert] = useState<ReactNode>(null);
  const [done, setDone] = useState<{ ref: string; email: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const submissionId = useRef(newId());
  const [token, setToken] = useState<string | null>(null);
  const [tsReset, setTsReset] = useState(0);
  const f = useForm<Brand>({
    resolver: zodResolver(brandRequirementSchema) as never,
    defaultValues: {
      name: '',
      company: '',
      email: '',
      phone: '',
      website: '',
      city: '',
      industry: '',
      creatorCategory: '',
      budget: '',
      timeline: '',
      message: '',
      consent: false,
      website_hp: '',
    },
  });
  const { props, close } = useDialog(
    ref,
    () => undefined,
    () => {
      if (done) {
        f.reset();
        setDone(null);
        setAlert(null);
      }
    }
  );
  const e = f.formState.errors;
  const submit = f.handleSubmit(
    async (v) => {
      if (busy) return;
      setAlert(null);
      if (v.website_hp) return;
      if (turnstileEnabled && !token) {
        setAlert(<Alert type="bad">Please complete the check below, then send again.</Alert>);
        return;
      }
      const payload = {
        submissionId: submissionId.current,
        name: v.name.trim(),
        company: v.company.trim(),
        email: v.email.trim().toLowerCase(),
        phone: stripPhone(v.phone) || null,
        website: v.website.trim() || null,
        city: v.city.trim(),
        industry: v.industry as BrandEnquirySubmitRequest['industry'],
        creatorCategory: v.creatorCategory as BrandEnquirySubmitRequest['creatorCategory'],
        budget: v.budget as BrandEnquirySubmitRequest['budget'],
        timeline: v.timeline as BrandEnquirySubmitRequest['timeline'],
        message: v.message.trim(),
        consentVersion: CONSENT_VERSION,
        website_hp: '',
        turnstileToken: token,
        source: 'landing' as const,
      };
      setBusy(true);
      try {
        const r = await client.submitBrandEnquiry({ body: payload, idempotencyKey: submissionId.current });
        setDone({ ref: r.reference, email: payload.email });
        submissionId.current = newId();
      } catch (err) {
        if (!(err instanceof ApiError)) {
          setAlert(
            <Alert type="bad">
              We couldn&apos;t reach Grovyn. Check your connection and try again. Your details are still here.
            </Alert>
          );
        } else if (err.code === 'DUPLICATE_ENQUIRY') {
          setAlert(
            <Alert type="bad">
              We already received a similar requirement from this email in the last day. We&apos;ll be in touch soon.
            </Alert>
          );
        } else if (err.code === 'VALIDATION_FAILED') {
          Object.entries(err.fields).forEach(([k, m]) => {
            if (k in f.getValues()) f.setError(k as keyof Brand, { message: m });
          });
          setAlert(<Alert type="bad">Please check the highlighted fields.</Alert>);
        } else if (err.code === 'RATE_LIMITED') {
          setAlert(<Alert type="bad">Too many attempts. Please wait a few minutes and try again.</Alert>);
        } else if (err.code === 'FEATURE_PAUSED' || err.status === 422) {
          setAlert(<Alert type="bad">{err.message} Your details are still here.</Alert>);
        } else {
          setAlert(
            <Alert type="bad">Something went wrong on our side. Your details are still here. Please try again.</Alert>
          );
        }
      } finally {
        setBusy(false);
        setTsReset((n) => n + 1);
      }
    },
    () => document.querySelector<HTMLElement>('#brandFields [aria-invalid=true]')?.focus()
  );
  const sel = (id: string, name: keyof Brand, label: string, list: readonly string[]) => (
    <Field<Brand> id={id} name={name} label={label} errors={e}>
      <select className="in" id={id} required {...invalid(e, name, id)} {...f.register(name)}>
        <option value="">Choose</option>
        {list.map((c) => (
          <option key={c}>{c}</option>
        ))}
      </select>
    </Field>
  );
  return (
    <dialog id="brandDlg" aria-labelledby="brandTitle" {...props}>
      <form
        id="brandForm"
        noValidate
        onSubmit={(ev) => {
          ev.preventDefault();
          void submit();
        }}
      >
        <div className="mh">
          <h2 id="brandTitle">Post your requirement</h2>
          <button className="x" type="button" aria-label="Close" onClick={close}>
            ×
          </button>
        </div>
        <div className="mb">
          <p style={{ color: 'var(--ink2)' }}>
            Free at launch. Tell us what you need. Our team reviews it and shares it with creators who match. They
            choose whether to accept.
          </p>
          <div id="brandAlert" role="alert">
            {alert}
          </div>
          <div id="brandFields" hidden={!!done}>
            <div className="two">
              <Field<Brand> id="b_name" name="name" label="Your name" errors={e}>
                <input
                  className="in"
                  id="b_name"
                  autoComplete="name"
                  required
                  {...invalid(e, 'name', 'b_name')}
                  {...f.register('name')}
                />
              </Field>
              <Field<Brand> id="b_company" name="company" label="Business or brand" errors={e}>
                <input
                  className="in"
                  id="b_company"
                  autoComplete="organization"
                  required
                  {...invalid(e, 'company', 'b_company')}
                  {...f.register('company')}
                />
              </Field>
              <Field<Brand> id="b_email" name="email" label="Work email" errors={e}>
                <input
                  className="in"
                  id="b_email"
                  type="email"
                  autoComplete="email"
                  required
                  {...invalid(e, 'email', 'b_email')}
                  {...f.register('email')}
                />
              </Field>
              <Field<Brand>
                id="b_phone"
                name="phone"
                label={
                  <>
                    Phone <small>(optional)</small>
                  </>
                }
                errors={e}
              >
                <input
                  className="in"
                  id="b_phone"
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  {...invalid(e, 'phone', 'b_phone')}
                  {...f.register('phone')}
                />
              </Field>
              <div className="field">
                <label htmlFor="b_web">
                  Website or Instagram <small>(optional)</small>
                </label>
                <input className="in" id="b_web" placeholder="https:// or @handle" {...f.register('website')} />
              </div>
              <Field<Brand> id="b_city" name="city" label="City" errors={e}>
                <input
                  className="in"
                  id="b_city"
                  autoComplete="address-level2"
                  required
                  {...invalid(e, 'city', 'b_city')}
                  {...f.register('city')}
                />
              </Field>
              {sel('b_ind', 'industry', 'Your industry', INDUSTRIES)}
              {sel('b_cat', 'creatorCategory', 'Creators you need', [...CATEGORIES, CREATOR_CATEGORY_NOT_SURE])}
              {sel('b_budget', 'budget', 'Budget', BUDGET_RANGES)}
              {sel('b_time', 'timeline', 'When', TIMELINES)}
            </div>
            <Field<Brand> id="b_msg" name="message" label="What do you need?" errors={e}>
              <textarea
                className="in"
                id="b_msg"
                maxLength={1500}
                placeholder="e.g. 2 Reels showing our new menu, shot at our Raipur outlet."
                required
                {...invalid(e, 'message', 'b_msg')}
                {...f.register('message')}
              />
            </Field>
            <label className="check">
              <input type="checkbox" id="b_consent" {...f.register('consent')} /> I agree that Grovyn may contact me
              about this requirement and share it with suitable creators.
            </label>
            <div className="err" id="b_consent_e">
              {e.consent?.message || ''}
            </div>
            <Turnstile onToken={setToken} resetKey={tsReset} />
            <div className="hp" aria-hidden="true">
              <label htmlFor="b_hp">Website URL</label>
              <input id="b_hp" tabIndex={-1} autoComplete="off" {...f.register('website_hp')} />
            </div>
          </div>
          <div id="brandDone" hidden={!done}>
            {done ? (
              <>
                <div className="alert good">
                  <b>Requirement received.</b>
                </div>
                {done.ref ? (
                  <>
                    <p>Your reference:</p>
                    <div className="ref">{done.ref}</div>
                  </>
                ) : null}
                <p>
                  Our team will review it and reply to <b>{done.email}</b>. Creators who match decide whether to accept,
                  and contact details are shared once they do.
                </p>
                <button className="btn pri" type="button" onClick={close}>
                  Done
                </button>
              </>
            ) : null}
          </div>
        </div>
        <div className="mf" id="brandFoot" hidden={!!done}>
          <span className="fine" style={{ margin: 0 }}>
            No account needed.
          </span>
          <button className="btn pri" type="submit" id="brandSubmit" disabled={busy}>
            {busy ? 'Sending…' : 'Send requirement'}
          </button>
        </div>
      </form>
    </dialog>
  );
}
