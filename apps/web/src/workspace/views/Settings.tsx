// Settings (legacy vSettings, WS L1700–1800) on /me/settings, /me/profile, /me/payment-details,
// /me/notification-preferences, /me/privacy and the auth endpoints. Every save waits for the server.
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import type { NotificationPreference, PaymentDetails, Settings } from '@grovyn/api-client';
import { CONTACT_EMAIL, fmtDayLong, invoicingSettingsSchema, passwordSchema } from '@grovyn/contracts';
import { z } from 'zod';
import { Icon } from '@grovyn/ui';
import { SessionsCard } from '../Extras';
import { client, keys, useApi } from '../../api';
import { useWs, type WorkspaceUi } from '../context';
import { CancelButton, FormError, Modal, useLegacyForm } from '../Modal';
import { Badge, FoundingBadge, Head, Seg } from '../ui';
import { FeedbackModal, SetupCallModal } from '../modals/common';
import { useSignOut } from '../Shell';
import { at, orNull } from '../data/server';

const quiet = () => undefined;

function ChangePasswordModal() {
  const ws = useWs();
  const f = useLegacyForm(
    z
      .object({ current: z.string().min(1, 'Enter your current password.'), next: passwordSchema, confirm: z.string() })
      .refine((v) => v.next === v.confirm, { path: ['confirm'], message: 'The two passwords do not match.' }),
    { current: '', next: '', confirm: '' }
  );
  return (
    <Modal
      title="Change password"
      onSubmit={f.handleSubmit(async (v) => {
        try {
          await ws.run(() => client.changePassword({ body: { currentPassword: v.current, newPassword: v.next } }));
          ws.toast('Password changed. Other devices were signed out.');
          ws.closeModal();
        } catch {
          /* the toast says why */
        }
      })}
      footer={
        <>
          <CancelButton />
          <button className="btn pri" type="submit">
            Change password
          </button>
        </>
      }
    >
      <label className="lbl" htmlFor="cp1">
        Current password
      </label>
      <input className="in" id="cp1" type="password" autoComplete="current-password" {...f.register('current')} />
      <label className="lbl" htmlFor="cp2">
        New password (at least 10 characters)
      </label>
      <input className="in" id="cp2" type="password" autoComplete="new-password" {...f.register('next')} />
      <label className="lbl" htmlFor="cp3">
        Repeat the new password
      </label>
      <input className="in" id="cp3" type="password" autoComplete="new-password" {...f.register('confirm')} />
      <FormError msg={f.error} />
    </Modal>
  );
}

function ChangeEmailModal() {
  const ws = useWs();
  const f = useLegacyForm(
    z.object({
      email: z.string().trim().email('Enter a valid email address.'),
      password: z.string().min(1, 'Enter your password.'),
    }),
    { email: '', password: '' }
  );
  return (
    <Modal
      title="Change email"
      onSubmit={f.handleSubmit(async (v) => {
        try {
          await ws.run(() =>
            client.requestEmailChange({ body: { newEmail: v.email.trim().toLowerCase(), password: v.password } })
          );
          ws.toast('Check ' + v.email.trim() + ' for a link to confirm the change.');
          ws.closeModal();
        } catch {
          /* the toast says why */
        }
      })}
      footer={
        <>
          <CancelButton />
          <button className="btn pri" type="submit">
            Send confirmation link
          </button>
        </>
      }
    >
      <p className="sm mut">Your email changes only after you open the link we send to the new address.</p>
      <label className="lbl" htmlFor="ce1">
        New email
      </label>
      <input className="in" id="ce1" type="email" autoComplete="email" {...f.register('email')} />
      <label className="lbl" htmlFor="ce2">
        Your password
      </label>
      <input className="in" id="ce2" type="password" autoComplete="current-password" {...f.register('password')} />
      <FormError msg={f.error} />
    </Modal>
  );
}

function AccountTab({ s }: { s: Settings }) {
  const ws = useWs();
  const signOut = useSignOut();
  const p = ws.profile;
  const [name, setName] = useState(s.fullName ?? '');
  const [phone, setPhone] = useState(s.phone ?? '');
  const [slug, setSlug] = useState(p.slug);
  const [busy, setBusy] = useState(false);
  return (
    <>
      <section className="card">
        <h2>Account</h2>
        <div className="f2">
          <div>
            <label className="lbl" htmlFor="s1">
              Full name
            </label>
            <input className="in" id="s1" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div>
            <label className="lbl" htmlFor="s2">
              Email
            </label>
            <input className="in" id="s2" value={s.email} disabled />
          </div>
          <div>
            <label className="lbl" htmlFor="s3">
              Phone (private)
            </label>
            <input
              className="in"
              id="s3"
              inputMode="tel"
              placeholder="+91"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
          </div>
          <div>
            <label className="lbl" htmlFor="s4">
              Profile link
            </label>
            <input className="in" id="s4" value={slug} onChange={(e) => setSlug(e.target.value.toLowerCase())} />
          </div>
        </div>
        <div className="row mt">
          <button
            className="btn pri"
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await ws.run(async () => {
                  if (orNull(phone) !== s.phone) await client.updateSettings({ body: { phone: orNull(phone) } });
                  if (orNull(name) !== p.fullName || slug.trim() !== p.slug)
                    await client.updateMyProfile({
                      body: {
                        version: p.version,
                        fullName: orNull(name),
                        ...(slug.trim() !== p.slug ? { slug: slug.trim() } : {}),
                      },
                    });
                });
                ws.toast('Saved.');
              } catch {
                /* the toast says why */
              } finally {
                setBusy(false);
              }
            }}
          >
            Save
          </button>
          <button className="btn" type="button" onClick={() => ws.openModal(<ChangePasswordModal />)}>
            Change password
          </button>
          <button className="btn" type="button" onClick={() => ws.openModal(<ChangeEmailModal />)}>
            Change email
          </button>
        </div>
      </section>
      <SessionsCard />
      {p.foundingBadgeAt ? (
        <section className="card">
          <div className="row btw">
            <h2 style={{ margin: 0 }}>Founding Creator</h2>
            <FoundingBadge show />
          </div>
          <p className="sm mt">
            You joined in the founding batch on {fmtDayLong(at(p.foundingBadgeAt))}. New features reach you first.
          </p>
          <div className="row">
            <button className="btn" type="button" onClick={() => ws.openModal(<SetupCallModal />)}>
              <Icon name="phone" size={15} />
              Book your free setup call
            </button>
            <button className="btn" type="button" onClick={() => ws.openModal(<FeedbackModal />)}>
              <Icon name="msg" size={15} />
              Send feedback
            </button>
          </div>
        </section>
      ) : null}
      <section className="card">
        <h2>Sign out</h2>
        <p className="sm mut">Sign out of Grovyn on this device, or everywhere you are signed in.</p>
        <div className="row">
          <button className="btn" type="button" onClick={() => void signOut()}>
            Sign out
          </button>
          <button
            className="btn gh"
            type="button"
            onClick={async () => {
              try {
                await client.logoutAll({});
              } finally {
                void signOut();
              }
            }}
          >
            Sign out everywhere
          </button>
        </div>
      </section>
    </>
  );
}

function InvoicingTab({ pd }: { pd: PaymentDetails }) {
  const ws = useWs();
  const f = useLegacyForm(invoicingSettingsSchema, {
    prefix: pd.invoicePrefix,
    payDays: String(pd.payWithinDays),
    upi: pd.upiId ?? '',
    holder: pd.accountHolder ?? '',
    bank: pd.bankName ?? '',
    acct: '',
    ifsc: pd.ifsc ?? '',
    pan: pd.pan ?? '',
    gstin: pd.gstin ?? '',
    gstReg: pd.gstRegistered,
  });
  return (
    <section className="card">
      <h2>Invoicing and payment details</h2>
      <p className="sm mut">
        These appear on your invoices so brands know exactly how to pay you. Never shown on your public profile.
      </p>
      <form
        noValidate
        onSubmit={f.handleSubmit(
          async (v) => {
            try {
              await ws.run(() =>
                client.putPaymentDetails({
                  body: {
                    invoicePrefix: v.prefix.trim(),
                    payWithinDays: Number(v.payDays),
                    upiId: orNull(v.upi),
                    accountHolder: orNull(v.holder),
                    bankName: orNull(v.bank),
                    // The stored number is never sent back to the browser; it changes only when a new one is typed.
                    ...(v.acct ? { accountNumber: v.acct } : {}),
                    ifsc: orNull(v.ifsc),
                    pan: orNull(v.pan),
                    gstin: orNull(v.gstin),
                    gstRegistered: v.gstReg,
                  },
                })
              );
              ws.toast(v.upi ? 'Saved. Your invoices now show a UPI QR code.' : 'Saved.');
            } catch {
              /* the toast says why */
            }
          },
          (e) => ws.toast(String(Object.values(e)[0]?.message ?? ''), true)
        )}
      >
        <div className="f2">
          <div>
            <label className="lbl" htmlFor="iv1">
              Invoice prefix
            </label>
            <input className="in" id="iv1" {...f.register('prefix')} />
          </div>
          <div>
            <label className="lbl" htmlFor="iv2">
              Payment terms (days)
            </label>
            <input className="in" id="iv2" type="number" min={0} {...f.register('payDays')} />
          </div>
        </div>
        <h4>UPI</h4>
        <div className="f2">
          <div>
            <label className="lbl" htmlFor="iv5">
              UPI ID
            </label>
            <input className="in" id="iv5" placeholder="yourname@bank" autoComplete="off" {...f.register('upi')} />
          </div>
          <div>
            <label className="lbl" htmlFor="iv6">
              Name on your account
            </label>
            <input className="in" id="iv6" placeholder="As shown in UPI apps" {...f.register('holder')} />
          </div>
        </div>
        <h4>Bank transfer (optional)</h4>
        <div className="f2">
          <div>
            <label className="lbl" htmlFor="iv7">
              Bank name
            </label>
            <input className="in" id="iv7" {...f.register('bank')} />
          </div>
          <div>
            <label className="lbl" htmlFor="iv8">
              Account number
            </label>
            <input
              className="in"
              id="iv8"
              inputMode="numeric"
              autoComplete="off"
              placeholder={pd.accountNumberMasked ? 'Saved: ' + pd.accountNumberMasked : ''}
              {...f.register('acct')}
            />
          </div>
          <div>
            <label className="lbl" htmlFor="iv9">
              IFSC
            </label>
            <input className="in" id="iv9" maxLength={11} autoComplete="off" {...f.register('ifsc')} />
          </div>
        </div>
        <h4>Tax details</h4>
        <div className="f2">
          <div>
            <label className="lbl" htmlFor="iv3">
              PAN
            </label>
            <input className="in" id="iv3" maxLength={10} autoComplete="off" {...f.register('pan')} />
          </div>
          <div>
            <label className="lbl" htmlFor="iv4">
              GSTIN, if registered
            </label>
            <input className="in" id="iv4" maxLength={15} autoComplete="off" {...f.register('gstin')} />
          </div>
        </div>
        <label className="row sm mt">
          <input type="checkbox" style={{ accentColor: 'var(--ink)' }} {...f.register('gstReg')} /> I am GST-registered
        </label>
        <p className="xs mut mt">{pd.helperText}</p>
        <div className="row mt">
          <button className="btn pri" type="submit">
            Save
          </button>
        </div>
      </form>
    </section>
  );
}

function NotifyTab({ s, prefs }: { s: Settings; prefs: NotificationPreference[] }) {
  const ws = useWs();
  const [days, setDays] = useState(String(s.followUpDays));
  const put = (type: NotificationPreference['type'], key: 'inApp' | 'email', value: boolean) =>
    ws
      .run(() =>
        client.putNotificationPreferences({
          body: {
            items: prefs.map((p) => ({
              type: p.type,
              inApp: p.type === type && key === 'inApp' ? value : p.inApp,
              email: p.type === type && key === 'email' ? value : p.email,
            })),
          },
        })
      )
      .then(() => ws.toast('Saved.'))
      .catch(quiet);
  return (
    <section className="card">
      <h2>Notifications</h2>
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void ws
            .run(() => client.updateSettings({ body: { followUpDays: Number(days) } }))
            .then(() => ws.toast('Saved.'))
            .catch(quiet);
        }}
      >
        <label className="lbl" htmlFor="rm1">
          Default follow-up after (days)
        </label>
        <input
          className="in"
          id="rm1"
          type="number"
          min={1}
          max={30}
          value={days}
          onChange={(e) => setDays(e.target.value)}
          style={{ maxWidth: 160 }}
        />
        <div className="row mt">
          <button className="btn" type="submit">
            Save
          </button>
        </div>
      </form>
      <table className="mt">
        <thead>
          <tr>
            <th>Event</th>
            <th>Email</th>
            <th>In the app</th>
          </tr>
        </thead>
        <tbody>
          {prefs.map((p) => (
            <tr key={p.type}>
              <td className="sm">{p.label}</td>
              {(['email', 'inApp'] as const).map((c) => (
                <td key={c}>
                  <input
                    type="checkbox"
                    style={{ width: 18, height: 18, accentColor: 'var(--ink)' }}
                    aria-label={p.label + (c === 'inApp' ? ' in app' : ' by email')}
                    checked={p[c]}
                    onChange={(e) => void put(p.type, c, e.target.checked)}
                  />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function CorrectionModal() {
  const ws = useWs();
  const [details, setDetails] = useState('');
  return (
    <Modal
      title="Request a correction"
      onSubmit={async () => {
        if (details.trim().length < 10) return ws.toast('Tell us what is wrong and what it should say.', true);
        try {
          await ws.run(() => client.requestDataCorrection({ body: { details: details.trim() } }));
          ws.toast('Request sent. The Grovyn team will reply by email.');
          ws.closeModal();
        } catch {
          /* the toast says why */
        }
      }}
      footer={
        <>
          <CancelButton />
          <button className="btn pri" type="submit">
            Send request
          </button>
        </>
      }
    >
      <label className="lbl" htmlFor="pc1">
        What should we correct?
      </label>
      <textarea className="in" id="pc1" maxLength={2000} value={details} onChange={(e) => setDetails(e.target.value)} />
    </Modal>
  );
}

function DeleteAccountModal() {
  const ws = useWs();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState(false);
  return (
    <Modal
      title="Delete my account"
      onSubmit={async () => {
        if (!confirm) return ws.toast('Tick the box to confirm.', true);
        if (!password) return ws.toast('Enter your password.', true);
        try {
          const r = await ws.run(() => client.requestAccountDeletion({ body: { password, confirm: true } }));
          ws.toast(
            r.scheduledFor
              ? 'Deletion scheduled for ' + fmtDayLong(at(r.scheduledFor)) + '. You can cancel until then.'
              : 'Deletion requested.'
          );
          ws.closeModal();
        } catch {
          /* the toast says why */
        }
      }}
      footer={
        <>
          <CancelButton />
          <button className="btn dng" type="submit">
            Request deletion
          </button>
        </>
      }
    >
      <p className="sm">
        Your profile goes offline and your records are deleted after a short waiting period, during which you can
        cancel. Download your data first if you want a copy.
      </p>
      <label className="lbl" htmlFor="da1">
        Your password
      </label>
      <input
        className="in"
        id="da1"
        type="password"
        autoComplete="current-password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
      />
      <label className="row sm mt">
        <input type="checkbox" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} /> I understand my
        account and records will be deleted.
      </label>
    </Modal>
  );
}

function DataTab() {
  const ws = useWs();
  const q = useApi(keys.of('listPrivacyRequests'), () => client.listPrivacyRequests({}));
  const reqs = q.data?.items ?? [];
  return (
    <section className="card">
      <h2>Your data</h2>
      <p className="sm">Your business records belong to you. Export them any time.</p>
      <div className="row">
        <button
          className="btn"
          type="button"
          onClick={() =>
            void ws
              .run(() => client.requestDataExport({}))
              .then(() => ws.toast('Export requested. We will email you when it is ready to download.'))
              .catch(quiet)
          }
        >
          Export everything
        </button>
        <button className="btn" type="button" onClick={() => ws.openModal(<CorrectionModal />)}>
          Request a correction
        </button>
        <button className="btn dng" type="button" onClick={() => ws.openModal(<DeleteAccountModal />)}>
          Delete my account
        </button>
      </div>
      {reqs.length ? (
        <>
          <h4>Your requests</h4>
          <ul className="list">
            {reqs.map((r) => (
              <li className="sm" key={r.id}>
                <span className="grow">
                  <b>{r.kindLabel}</b> · {r.reference}
                  <br />
                  <span className="xs mut">
                    Requested {fmtDayLong(at(r.createdAt))}
                    {r.scheduledFor ? ' · scheduled for ' + fmtDayLong(at(r.scheduledFor)) : ''}
                    {r.download ? ' · link works until ' + fmtDayLong(at(r.download.expiresAt)) : ''}
                  </span>
                </span>
                <Badge
                  text={r.statusLabel}
                  tone={r.status === 'COMPLETED' ? 'ok' : r.status === 'CANCELLED' ? 'dash' : 'if'}
                />
                {r.download ? (
                  <a className="btn sm" href={'/api/v1/me/privacy/requests/' + encodeURIComponent(r.id) + '/download'}>
                    Download
                  </a>
                ) : null}
                {r.kind === 'DELETE' && (r.status === 'OPEN' || r.status === 'ON_HOLD') ? (
                  <button
                    className="btn sm"
                    type="button"
                    onClick={() =>
                      void ws
                        .run(() => client.cancelAccountDeletion({ id: r.id }))
                        .then(() => ws.toast('Deletion cancelled.'))
                        .catch(quiet)
                    }
                  >
                    Cancel deletion
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        </>
      ) : null}
      <p className="xs mut mt">
        Questions? <a href={'mailto:' + CONTACT_EMAIL}>{CONTACT_EMAIL}</a>
      </p>
    </section>
  );
}

function LaterTab() {
  const ws = useWs();
  const items: [string, string, string][] = [
    ['Instagram Automations', 'Coming soon', 'automations'],
    ['Opportunities from brands', 'Coming soon', 'opps'],
    ['Connected Instagram and YouTube figures', 'Later, needs platform approval', ''],
    ['Reminders sent from Grovyn by WhatsApp', 'Later', ''],
  ];
  return (
    <>
      <section className="card">
        <h2>Coming next</h2>
        <ul className="list">
          {items.map((x) => (
            <li className="sm" key={x[0]}>
              <span className="grow">{x[0]}</span>
              <Badge text={x[1]} tone={x[1] === 'Coming soon' ? 'wn' : 'dash'} />
              {x[2] ? (
                <Link className="btn sm gh" to={'/app/' + x[2]}>
                  View
                </Link>
              ) : null}
            </li>
          ))}
        </ul>
      </section>
      <section className="card">
        <h2>Help decide what comes next</h2>
        <p className="sm">Founding creators shape what we build. Tell us what you need.</p>
        <div className="row">
          <button className="btn pri" type="button" onClick={() => ws.openModal(<FeedbackModal />)}>
            <Icon name="msg" size={15} />
            Send feedback
          </button>
        </div>
      </section>
    </>
  );
}

const TAB_FROM_URL: Record<string, WorkspaceUi['st']> = { data: 'data', notify: 'notify', inv: 'inv' };

export function SettingsView() {
  const ws = useWs();
  const t = ws.ui.st;
  const settings = useApi(keys.of('getSettings'), () => client.getSettings({}));
  const pay = useApi(keys.of('getPaymentDetails'), () => client.getPaymentDetails({}));
  const prefs = useApi(keys.of('getNotificationPreferences'), () => client.getNotificationPreferences({}));
  // Email links point at /app/settings?tab=data or ?tab=notify.
  useEffect(() => {
    const tab = new URLSearchParams(window.location.search).get('tab');
    if (tab && TAB_FROM_URL[tab]) ws.setUi({ st: TAB_FROM_URL[tab] });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <>
      <Head title="Settings" />
      <div style={{ marginBottom: 14 }}>
        <Seg<WorkspaceUi['st']>
          value={t}
          options={[
            ['account', 'Account'],
            ['inv', 'Invoicing and payments'],
            ['notify', 'Notifications'],
            ['data', 'Your data'],
            ['later', 'Coming next'],
          ]}
          onChange={(v) => ws.setUi({ st: v })}
        />
      </div>
      <div className="stack">
        {t === 'account' ? settings.data ? <AccountTab s={settings.data} /> : <p className="sm mut">Loading…</p> : null}
        {t === 'inv' ? (
          pay.data ? (
            <InvoicingTab key={pay.data.upiId ?? ''} pd={pay.data} />
          ) : (
            <p className="sm mut">Loading…</p>
          )
        ) : null}
        {t === 'notify' ? (
          settings.data && prefs.data ? (
            <NotifyTab s={settings.data} prefs={prefs.data.items} />
          ) : (
            <p className="sm mut">Loading…</p>
          )
        ) : null}
        {t === 'data' ? <DataTab /> : null}
        {t === 'later' ? <LaterTab /> : null}
      </div>
    </>
  );
}
