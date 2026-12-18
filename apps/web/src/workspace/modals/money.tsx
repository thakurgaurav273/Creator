// Money modals (legacy invoiceModal, paymentModal, reminderModal, expenseModal; WS L1490–1600) on the API. The
// server numbers invoices, computes GST, TDS and balances, and writes the reminder text. Grovyn never moves money.
import { useState } from 'react';
import type {
  CollaborationDetail,
  Expense,
  InvoiceCreateRequest,
  InvoiceDetail,
  PaymentDetails,
} from '@grovyn/api-client';
import {
  addDays,
  expenseSchema,
  invoiceSchema,
  isoDate,
  PAYMENT_MODES,
  paymentSchema,
  relDay,
} from '@grovyn/contracts';
import { Icon } from '@grovyn/ui';
import { SetReminder } from '../Extras';
import { client, keys, newKey, useApi } from '../../api';
import { useWs } from '../context';
import { CancelButton, FormError, Modal, useLegacyForm } from '../Modal';
import { confetti, Options } from '../ui';
import { copyText } from '../clipboard';
import { PAYMENT_METHOD } from '../data/labels';
import { allPages, at, money, orNull, paiseOf, rupeesOf } from '../data/server';

export function usePaymentDetails() {
  return useApi(keys.of('getPaymentDetails'), () => client.getPaymentDetails({}));
}

/**
 * Issues a draft invoice: the server gives it its number and from then on it counts as due. Drafts (for example
 * the advance invoice created when a deal is won) can be checked before they are issued.
 */
export function IssueButton({ id, version, small = true }: { id: string; version: number; small?: boolean }) {
  const ws = useWs();
  const [busy, setBusy] = useState(false);
  return (
    <button
      className={'btn pri' + (small ? ' sm' : '')}
      type="button"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          const r = await ws.run(() => client.issueInvoice({ id, idempotencyKey: newKey(), body: { version } }));
          ws.toast('Invoice ' + (r.number ?? '') + ' issued.');
        } catch {
          /* the toast says why */
        } finally {
          setBusy(false);
        }
      }}
    >
      {busy ? 'Issuing…' : 'Issue'}
    </button>
  );
}

/** Print view of an invoice, rendered by the server (GET /me/invoices/{id}/print): opens in a new tab. */
export const invoicePrintUrl = (id: string) => '/api/v1/me/invoices/' + encodeURIComponent(id) + '/print';

function useAllCollabs() {
  return useApi(keys.of('listCollaborations', 'all'), () =>
    allPages((cursor) =>
      client.listCollaborations({ query: { filter: 'all', limit: 100, ...(cursor ? { cursor } : {}) } })
    )
  );
}

export function InvoiceNewModal({ collabId, kind }: { collabId: string | null; kind?: InvoiceCreateRequest['kind'] }) {
  const pay = usePaymentDetails();
  const collab = useApi(keys.of('getCollaboration', collabId), () => client.getCollaboration({ id: collabId! }), {
    enabled: !!collabId,
  });
  const brands = useApi(keys.of('listBrands', 'all'), () =>
    allPages((cursor) => client.listBrands({ query: { limit: 100, ...(cursor ? { cursor } : {}) } }))
  );
  const collabs = useAllCollabs();
  if (!pay.data || !brands.data || !collabs.data || (collabId && !collab.data)) return null;
  return (
    <InvoiceForm
      pay={pay.data}
      c={collab.data ?? null}
      kind={kind}
      brands={brands.data.map((b) => ({ id: b.id, name: b.name }))}
      collabs={collabs.data.filter((x) => x.status !== 'CANCELLED').map((x) => ({ id: x.id, title: x.title }))}
    />
  );
}

function InvoiceForm({
  pay,
  c,
  kind,
  brands,
  collabs,
}: {
  pay: PaymentDetails;
  c: CollaborationDetail | null;
  kind?: InvoiceCreateRequest['kind'];
  brands: { id: string; name: string }[];
  collabs: { id: string; title: string }[];
}) {
  const ws = useWs();
  const key = useState(newKey)[0];
  const advance = kind === 'ADVANCE';
  const f = useLegacyForm(invoiceSchema, {
    b: c?.with.brandId ?? '',
    client: c && !c.with.brandId ? c.with.name : '',
    c: c?.id ?? '',
    desc: c ? (advance ? 'Advance: ' + c.title : c.title) : '',
    // The amount still to invoice is the server's figure; for an advance the creator types the amount agreed.
    amt: c && !advance ? rupeesOf(c.money.uninvoicedPaise || null) : '',
    due: isoDate(addDays(ws.now, c ? c.payWithinDays : pay.payWithinDays)),
    gst: pay.gstRegistered ? '18' : '0',
    tds: '0',
  });
  return (
    <Modal
      title={advance ? 'Advance invoice' : 'New invoice'}
      onSubmit={f.handleSubmit(async (v) => {
        const gst = Number(v.gst);
        try {
          const r = await ws.run(() =>
            client.createInvoice({
              idempotencyKey: key,
              body: {
                ...(v.b ? { brandId: v.b } : { clientName: v.client.trim() }),
                collaborationId: v.c || null,
                ...(advance ? { kind: 'ADVANCE' as const } : {}),
                lines: [{ description: v.desc.trim(), unitPricePaise: paiseOf(v.amt) ?? 0 }],
                gstRateBp: Math.round(gst * 100),
                gstType: gst > 0 ? 'CGST_SGST' : 'NONE',
                tdsRateBp: Math.round(Number(v.tds || 0) * 100),
                dueDate: v.due,
                issueNow: true,
              },
            })
          );
          ws.toast('Invoice ' + (r.number ?? '') + ' created.');
          ws.closeModal();
        } catch {
          /* the toast says why */
        }
      })}
      footer={
        <>
          <CancelButton />
          <button className="btn pri" type="submit">
            Create invoice
          </button>
        </>
      }
    >
      {advance && c ? (
        <p className="sm mut">
          Agreed advance: {c.advancePct}% of {money(c.agreedFeePaise)}. Enter the amount you agreed with the brand.
        </p>
      ) : null}
      <div className="f2">
        <div>
          <label className="lbl" htmlFor="in1">
            Client
          </label>
          <select className="in" id="in1" {...f.register('b')}>
            <option value="">Other client</option>
            {brands.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="lbl" htmlFor="in2">
            Other client name
          </label>
          <input className="in" id="in2" {...f.register('client')} />
        </div>
      </div>
      <label className="lbl" htmlFor="in3">
        Collaboration (optional)
      </label>
      <select className="in" id="in3" {...f.register('c')}>
        <option value="">None</option>
        {collabs.map((x) => (
          <option key={x.id} value={x.id}>
            {x.title}
          </option>
        ))}
      </select>
      <label className="lbl" htmlFor="in4">
        Description
      </label>
      <input className="in" id="in4" {...f.register('desc')} />
      <div className="f2">
        <div>
          <label className="lbl" htmlFor="in5">
            Amount before GST (₹)
          </label>
          <input className="in" id="in5" type="number" min={1} {...f.register('amt')} />
        </div>
        <div>
          <label className="lbl" htmlFor="in6">
            Due date
          </label>
          <input className="in" id="in6" type="date" {...f.register('due')} />
        </div>
        <div>
          <label className="lbl" htmlFor="in7">
            GST
          </label>
          <select className="in" id="in7" {...f.register('gst')}>
            <option value="0">{pay.gstRegistered ? 'No GST on this one' : 'Not registered'}</option>
            <option value="18">18%</option>
          </select>
        </div>
        <div>
          <label className="lbl" htmlFor="in8">
            TDS the client deducts (%)
          </label>
          <input className="in" id="in8" type="number" min={0} max={30} step={0.1} {...f.register('tds')} />
        </div>
      </div>
      <p className="xs mut mt">GST and TDS rules depend on your situation. Check with your CA.</p>
      {pay.hasPaymentMethod ? null : (
        <p className="xs mut">Tip: add your UPI ID in Settings and this invoice will show a QR code to pay you.</p>
      )}
      <FormError msg={f.error} />
    </Modal>
  );
}

export function PaymentModal({ id }: { id: string }) {
  const q = useApi(keys.of('getInvoice', id), () => client.getInvoice({ id }));
  if (!q.data) return null;
  return <PaymentForm i={q.data} />;
}

function PaymentForm({ i }: { i: InvoiceDetail }) {
  const ws = useWs();
  const key = useState(newKey)[0];
  const bal = i.balancePaise / 100;
  const f = useLegacyForm(paymentSchema(bal, money(i.balancePaise)), {
    a: String(bal),
    at: isoDate(ws.now),
    mode: 'UPI',
  });
  return (
    <Modal
      title={'Record a payment: ' + (i.number ?? 'Draft')}
      onSubmit={f.handleSubmit(async (v) => {
        try {
          const r = await ws.run(() =>
            client.recordPayment({
              id: i.id,
              idempotencyKey: key,
              body: { amountPaise: paiseOf(v.a) ?? 0, receivedOn: v.at, method: PAYMENT_METHOD.code(v.mode) },
            })
          );
          if (r.invoice.status === 'PAID') {
            confetti();
            ws.toast('Fully paid. Nicely done!');
          } else ws.toast('Recorded. ' + money(r.invoice.balancePaise) + ' still to come.');
          ws.closeModal();
        } catch {
          /* the toast says why */
        }
      })}
      footer={
        <>
          <CancelButton />
          <button className="btn pri" type="submit">
            Record payment
          </button>
        </>
      }
    >
      <p className="sm">
        {i.client.name} · balance <b>{money(i.balancePaise)}</b>
      </p>
      <div className="f2">
        <div>
          <label className="lbl" htmlFor="rp-a">
            Amount received (₹)
          </label>
          <input className="in" id="rp-a" type="number" min={1} {...f.register('a')} />
        </div>
        <div>
          <label className="lbl" htmlFor="rp-d">
            Received on
          </label>
          <input className="in" id="rp-d" type="date" {...f.register('at')} />
        </div>
      </div>
      <label className="lbl" htmlFor="rp-m">
        How
      </label>
      <select className="in" id="rp-m" {...f.register('mode')}>
        <Options list={PAYMENT_MODES} />
      </select>
      <p className="xs mut mt">Check the money has reached your bank before recording it. Part payments are fine.</p>
      <FormError msg={f.error} />
    </Modal>
  );
}

export function ReminderModal({ id }: { id: string }) {
  const ws = useWs();
  const q = useApi(keys.of('getInvoiceReminderText', id), () => client.getInvoiceReminderText({ id }));
  const r = q.data;
  return (
    <Modal
      title="Payment reminder"
      footer={
        <button className="btn" type="button" onClick={ws.closeModal}>
          Done
        </button>
      }
    >
      {!r ? (
        <p className="sm mut">{q.isError ? 'We could not prepare the reminder. Try again.' : 'Loading…'}</p>
      ) : (
        <>
          {r.lastRemindedAt ? (
            <p className="xs mut">Last reminded {relDay(at(r.lastRemindedAt), ws.now).toLowerCase()}.</p>
          ) : null}
          <div className="dl">
            <div className="row btw">
              <b className="sm">Message</b>
              <button
                className="btn sm"
                type="button"
                onClick={async () => {
                  if (await copyText(r.text)) {
                    await ws
                      .run(() => client.logInvoiceReminder({ id, body: { channel: 'COPIED' } }))
                      .then(() => ws.toast('Copied. Reminder logged.'))
                      .catch(() => undefined);
                  } else ws.toast('Copy is not available here. Select the text and copy it.', true);
                }}
              >
                <Icon name="copy" size={13} />
                Copy
              </button>
            </div>
            <p className="sm" id="rem-txt" style={{ margin: '6px 0 0', whiteSpace: 'pre-line' }}>
              {r.text}
            </p>
          </div>
          <p className="xs mut">{r.note}</p>
          <SetReminder invoiceId={id} />
        </>
      )}
    </Modal>
  );
}

export function ExpenseModal({ x }: { x?: Expense }) {
  const ws = useWs();
  const collabs = useAllCollabs();
  const f = useLegacyForm(expenseSchema, {
    t: x?.description ?? '',
    a: x ? rupeesOf(x.amountPaise) : '',
    c: x?.collaboration?.id ?? '',
  });
  return (
    <Modal
      title={x ? 'Edit expense' : 'Add expense'}
      onSubmit={f.handleSubmit(async (v) => {
        try {
          const body = { description: v.t.trim(), amountPaise: paiseOf(v.a) ?? 0, collaborationId: orNull(v.c) };
          await ws.run(() =>
            x
              ? client.updateExpense({ id: x.id, body })
              : client.createExpense({ body: { ...body, spentOn: isoDate(ws.now) } })
          );
          ws.toast(x ? 'Expense saved.' : 'Expense added.');
          ws.closeModal();
        } catch {
          /* the toast says why */
        }
      })}
      footer={
        <>
          <CancelButton />
          <button className="btn pri" type="submit">
            {x ? 'Save' : 'Add'}
          </button>
        </>
      }
    >
      <label className="lbl" htmlFor="ex1">
        What for
      </label>
      <input className="in" id="ex1" {...f.register('t')} />
      <div className="f2">
        <div>
          <label className="lbl" htmlFor="ex2">
            Amount (₹)
          </label>
          <input className="in" id="ex2" type="number" min={1} {...f.register('a')} />
        </div>
        <div>
          <label className="lbl" htmlFor="ex3">
            Collaboration
          </label>
          <select className="in" id="ex3" {...f.register('c')}>
            <option value="">None</option>
            {(collabs.data ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </select>
        </div>
      </div>
      <FormError msg={f.error} />
    </Modal>
  );
}
