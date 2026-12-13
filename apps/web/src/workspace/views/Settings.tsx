import { useState } from 'react';
import { Link } from 'react-router';
import { CONTACT_EMAIL, fmtDayLong, invoicingSettingsSchema, NOTIFICATION_TYPES } from '@grovyn/contracts';
import { Icon } from '@grovyn/ui';
import { useWs, type WorkspaceUi } from '../context';
import { CancelButton, ConfirmModal, FormError, Modal, useLegacyForm } from '../Modal';
import { Badge, FoundingBadge, Head, Seg } from '../ui';
import { FeedbackModal, SetupCallModal } from '../modals/common';
import { downloadText } from '../clipboard';
import { z } from 'zod';
import { passwordSchema } from '@grovyn/contracts';

/** Change password needs the auth API (P2). The form never pretends to succeed. */
function ChangePasswordModal() {
  const ws = useWs();
  const [msg, setMsg] = useState('');
  const f = useLegacyForm(
    z
      .object({ current: z.string().min(1, 'Enter your current password.'), next: passwordSchema, confirm: z.string() })
      .refine((v) => v.next === v.confirm, { path: ['confirm'], message: 'The two passwords do not match.' }),
    { current: '', next: '', confirm: '' }
  );
  return (
    <Modal
      title="Change password"
      onSubmit={f.handleSubmit(() => {
        setMsg("Changing your password needs the Grovyn API, which isn't connected yet. Nothing was changed.");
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
      <FormError msg={f.error || msg} />
      <span hidden>{ws.S.me.email}</span>
    </Modal>
  );
}

function AccountTab() {
  const ws = useWs();
  const { S } = ws;
  const [name, setName] = useState(S.me.name);
  const [phone, setPhone] = useState('');
  const [slug, setSlug] = useState(S.me.slug);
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
            <input className="in" id="s2" value={S.me.email} disabled />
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
            <input className="in" id="s4" value={slug} onChange={(e) => setSlug(e.target.value)} />
          </div>
        </div>
        <div className="row mt">
          <button
            className="btn pri"
            type="button"
            onClick={async () => {
              await ws.act({ type: 'settings.account', name, phone, slug });
              ws.toast('Saved.');
            }}
          >
            Save
          </button>
          <button className="btn" type="button" onClick={() => ws.openModal(<ChangePasswordModal />)}>
            Change password
          </button>
        </div>
      </section>
      <section className="card">
        <div className="row btw">
          <h2 style={{ margin: 0 }}>Founding Creator</h2>
          <FoundingBadge show={S.me.founding} />
        </div>
        <p className="sm mt">
          You joined in the founding batch on {fmtDayLong(S.me.foundedAt)}. New features reach you first.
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
      <section className="card">
        <h2>Sign out</h2>
        <p className="sm mut">Sign out of Grovyn on this device.</p>
        <div className="row">
          <Link className="btn" to="/login?signedOut=1">
            Sign out
          </Link>
        </div>
      </section>
    </>
  );
}

function InvoicingTab() {
  const ws = useWs();
  const { S } = ws;
  const p = S.set.pay;
  const f = useLegacyForm(invoicingSettingsSchema, {
    prefix: S.set.prefix,
    payDays: String(S.set.payDays),
    upi: p.upi,
    holder: p.holder,
    bank: p.bank,
    acct: p.acct,
    ifsc: p.ifsc,
    pan: p.pan,
    gstin: p.gstin,
    gstReg: S.set.gstReg,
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
            await ws.act({ type: 'settings.invoicing', ...v });
            ws.toast(v.upi ? 'Saved. Your invoices now show a UPI QR code.' : 'Saved.');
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
            <input className="in" id="iv8" inputMode="numeric" autoComplete="off" {...f.register('acct')} />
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
        <p className="xs mut mt">In the live product these are stored encrypted. Check GST and TDS with your CA.</p>
        <div className="row mt">
          <button className="btn pri" type="submit">
            Save
          </button>
        </div>
      </form>
    </section>
  );
}

function NotifyTab() {
  const ws = useWs();
  const { S } = ws;
  const [days, setDays] = useState(String(S.set.followDays));
  return (
    <section className="card">
      <h2>Notifications</h2>
      <form
        noValidate
        onSubmit={async (e) => {
          e.preventDefault();
          await ws.act({ type: 'settings.followDays', value: days });
          ws.toast('Saved.');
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
          {NOTIFICATION_TYPES.map((k) => (
            <tr key={k}>
              <td className="sm">{k}</td>
              {([0, 1] as const).map((c) => (
                <td key={c}>
                  <input
                    type="checkbox"
                    style={{ width: 18, height: 18, accentColor: 'var(--ink)' }}
                    aria-label={k + (c ? ' in app' : ' by email')}
                    checked={S.notify[k][c]}
                    onChange={async (e) => {
                      await ws.act({ type: 'notificationPref.set', key: k, channel: c, value: e.target.checked });
                      ws.toast('Saved.');
                    }}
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

function DataTab() {
  const ws = useWs();
  return (
    <section className="card">
      <h2>Your data</h2>
      <p className="sm">Your business records belong to you. Export them any time.</p>
      <div className="row">
        <button
          className="btn"
          type="button"
          onClick={async () => {
            const csv = await ws.source.exportCsv();
            downloadText('grovyn-export.csv', csv);
            ws.toast('Exported.');
          }}
        >
          Export everything (CSV)
        </button>
        <button
          className="btn"
          type="button"
          onClick={async () => {
            await ws.act({ type: 'privacy.request', kind: 'correct' });
            ws.toast('Request sent.');
          }}
        >
          Request a correction
        </button>
        <button
          className="btn dng"
          type="button"
          onClick={() =>
            ws.openModal(
              <ConfirmModal
                message="Request deletion of your account and data?"
                onConfirm={async () => {
                  await ws.act({ type: 'privacy.request', kind: 'delete' });
                  ws.toast('Request sent.');
                }}
              />
            )
          }
        >
          Delete my account
        </button>
      </div>
      <p className="xs mut mt">
        Questions? <a href={'mailto:' + CONTACT_EMAIL}>{CONTACT_EMAIL}</a>
      </p>
    </section>
  );
}

function LaterTab() {
  const ws = useWs();
  const n = ws.S.feedback.length;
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
          {n ? (
            <span className="xs mut">
              You have sent {n} message{n > 1 ? 's' : ''}. Thank you.
            </span>
          ) : null}
        </div>
      </section>
    </>
  );
}

export function SettingsView() {
  const ws = useWs();
  const t = ws.ui.st;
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
        {t === 'account' ? <AccountTab /> : null}
        {t === 'inv' ? <InvoicingTab /> : null}
        {t === 'notify' ? <NotifyTab /> : null}
        {t === 'data' ? <DataTab /> : null}
        {t === 'later' ? <LaterTab /> : null}
      </div>
    </>
  );
}
