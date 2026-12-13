import {
  expenseSchema,
  fmtDay,
  fmtDayLong,
  inr,
  invoiceBalance,
  invoiceSchema,
  invoiceTds,
  invoiceTotal,
  isoDate,
  PAYMENT_MODES,
  paymentSchema,
  relDay,
  type Id,
  type Invoice,
} from '@grovyn/contracts';
import { Icon } from '@grovyn/ui';
import { useWs } from '../context';
import { CancelButton, FormError, Modal, useLegacyForm } from '../Modal';
import { confetti, Options } from '../ui';
import { copyText } from '../clipboard';
import { qrDataUrl } from '../qr';

export function InvoiceNewModal({ collabId }: { collabId: Id | null }) {
  const ws = useWs();
  const { S, M } = ws;
  const c = collabId ? M.collab(collabId) : undefined;
  const noPay = !S.set.pay.upi && !S.set.pay.acct;
  const f = useLegacyForm(invoiceSchema, {
    b: c && c.b ? String(c.b) : '',
    client: c && !c.b ? M.collabName(c) : '',
    c: c ? String(c.id) : '',
    desc: c ? c.title : '',
    amt: c ? String(M.collabUninvoiced(c) || '') : '',
    due: isoDate(M.addDays(c ? c.terms.days : S.set.payDays)),
    gst: S.set.gstReg ? '18' : '0',
    tds: '0',
  });
  return (
    <Modal
      title="New invoice"
      onSubmit={f.handleSubmit(async (v) => {
        const r = await ws.act({ type: 'invoice.create', ...v });
        ws.toast('Invoice ' + r.invoiceNo + ' created.');
        ws.closeModal();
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
      <div className="f2">
        <div>
          <label className="lbl" htmlFor="in1">
            Client
          </label>
          <select className="in" id="in1" {...f.register('b')}>
            <option value="">Other client</option>
            {S.brands.map((b) => (
              <option key={b.id} value={String(b.id)}>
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
        {S.collabs.map((x) => (
          <option key={x.id} value={String(x.id)}>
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
            <option value="0">{S.set.gstReg ? 'No GST on this one' : 'Not registered'}</option>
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
      {noPay ? (
        <p className="xs mut mt">Tip: add your UPI ID in Settings and this invoice will show a QR code to pay you.</p>
      ) : null}
      <FormError msg={f.error} />
    </Modal>
  );
}

export function PaymentModal({ id }: { id: Id }) {
  const ws = useWs();
  const i = ws.M.invoice(id)!;
  const bal = invoiceBalance(i);
  const f = useLegacyForm(paymentSchema(bal, inr(bal)), { a: String(bal), at: isoDate(ws.now), mode: 'UPI' });
  return (
    <Modal
      title={'Record a payment: ' + i.no}
      onSubmit={f.handleSubmit(async (v) => {
        const r = await ws.act({ type: 'payment.record', invoice: id, ...v });
        if (r.fullyPaid) {
          confetti();
          ws.toast('Fully paid. Nicely done!');
        } else ws.toast('Recorded. ' + inr(r.balance) + ' still to come.');
        ws.closeModal();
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
        {ws.M.invoiceClient(i)} · balance <b>{inr(bal)}</b>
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

export function ReminderModal({ id }: { id: Id }) {
  const ws = useWs();
  const { S, M } = ws;
  const i = M.invoice(id)!;
  const od = M.status(i) === 'Overdue';
  const upi = S.set.pay.upi;
  const bal = invoiceBalance(i);
  const text =
    'Hi ' +
    M.invoiceClient(i) +
    ' team, ' +
    (od
      ? 'a gentle reminder that invoice ' + i.no + ' for ' + inr(bal) + ' was due on ' + fmtDay(i.due) + '.'
      : 'a reminder that invoice ' + i.no + ' for ' + inr(bal) + ' is due on ' + fmtDay(i.due) + '.') +
    (upi ? ' You can pay by UPI to ' + upi + '.' : '') +
    ' Please let me know if you need anything. Thank you!';
  const last = i.rem[i.rem.length - 1];
  return (
    <Modal
      title="Payment reminder"
      footer={
        <button className="btn" type="button" onClick={ws.closeModal}>
          Done
        </button>
      }
    >
      {last ? <p className="xs mut">Last reminded {relDay(last.at, ws.now).toLowerCase()}.</p> : null}
      <div className="dl">
        <div className="row btw">
          <b className="sm">Message</b>
          <button
            className="btn sm"
            type="button"
            onClick={async () => {
              if (await copyText(text)) {
                await ws.act({ type: 'reminder.logCopy', invoice: id });
                ws.toast('Copied. Reminder logged.');
              } else ws.toast('Copy is not available here. Select the text and copy it.', true);
            }}
          >
            <Icon name="copy" size={13} />
            Copy
          </button>
        </div>
        <p className="sm" id="rem-txt" style={{ margin: '6px 0 0' }}>
          {text}
        </p>
      </div>
      <p className="xs mut">
        Grovyn does not send messages yet. Copy it, send it yourself, and the reminder is logged.
      </p>
    </Modal>
  );
}

function upiLink(ws: ReturnType<typeof useWs>, i: Invoice): string {
  const p = ws.S.set.pay;
  return (
    'upi://pay?pa=' +
    encodeURIComponent(p.upi) +
    '&pn=' +
    encodeURIComponent(p.holder || ws.S.me.name) +
    '&am=' +
    invoiceBalance(i).toFixed(2) +
    '&cu=INR&tn=' +
    encodeURIComponent('Invoice ' + i.no)
  );
}

function PayBlock({ i }: { i: Invoice }) {
  const ws = useWs();
  const p = ws.S.set.pay;
  const bal = invoiceBalance(i);
  if (bal === 0)
    return (
      <p className="sm mt">
        <b>Paid in full.</b> Thank you!
      </p>
    );
  const goSettings = () => {
    ws.closeModal();
    ws.setUi({ st: 'inv' });
    ws.go('settings');
  };
  if (!p.upi && !p.acct)
    return (
      <div className="phase mt np" style={{ marginBottom: 0 }}>
        <Icon name="info" />
        <span className="grow">Add your UPI ID or bank details so brands can pay you straight from this invoice.</span>
        <button className="btn sm" type="button" onClick={goSettings}>
          Add payment details
        </button>
      </div>
    );
  const bank = p.acct ? (
    <div className="sm mt">
      <b>Bank transfer</b>
      <br />
      {p.holder || ws.S.me.name}
      {p.bank ? ' · ' + p.bank : ''}
      <br />
      Account {p.acct} · IFSC {p.ifsc}
    </div>
  ) : null;
  let inner;
  if (p.upi) {
    const link = upiLink(ws, i);
    const qr = qrDataUrl(link);
    inner = (
      <>
        {qr ? (
          <div className="qr">
            <img src={qr} alt="UPI QR code" />
          </div>
        ) : null}
        <div className="grow">
          <b className="sm">Pay {inr(bal)} by UPI</b>
          <div className="sm">
            UPI ID: <b>{p.upi}</b>
          </div>
          <div className="xs mut">
            {qr ? 'Scan with any UPI app.' : 'The QR code needs an internet connection to load.'}
          </div>
          <a className="btn sm mt np" href={link}>
            Pay on this phone
          </a>
          {bank}
        </div>
      </>
    );
  } else inner = <div className="grow">{bank}</div>;
  return (
    <>
      <div
        className="row mt"
        style={{
          alignItems: 'flex-start',
          gap: 16,
          borderTop: '1px solid var(--ln)',
          paddingTop: 14,
          flexWrap: 'nowrap',
        }}
      >
        {inner}
      </div>
      <p className="xs mut" style={{ marginTop: 10 }}>
        Payment goes directly to {p.holder || ws.S.me.name}. Grovyn does not process payments.
      </p>
    </>
  );
}

export function InvoiceViewModal({ id }: { id: Id }) {
  const ws = useWs();
  const { S, M } = ws;
  const i = M.invoice(id)!;
  const p = S.set.pay;
  return (
    <Modal
      title={'Invoice ' + i.no}
      footer={
        <>
          <button className="btn" type="button" onClick={ws.closeModal}>
            Close
          </button>
          <button
            className="btn pri"
            type="button"
            onClick={() => {
              document.body.classList.add('pi');
              window.print();
            }}
          >
            <Icon name="print" size={15} />
            Download PDF
          </button>
        </>
      }
    >
      <div style={{ background: '#fff', border: '1px solid var(--ln2)', borderRadius: 12, padding: 20 }}>
        <div className="row btw" style={{ alignItems: 'flex-start' }}>
          <div>
            <b style={{ font: '800 1.25rem var(--fd)' }}>{S.me.name}</b>
            <div className="sm mut">
              {S.me.display} · {S.me.city}
            </div>
            {p.pan ? <div className="xs mut">PAN {p.pan}</div> : null}
            {p.gstin ? <div className="xs mut">GSTIN {p.gstin}</div> : null}
          </div>
          <div className="sm" style={{ textAlign: 'right' }}>
            <b>INVOICE</b>
            <br />
            {i.no}
            <br />
            Issued {fmtDayLong(i.issued)}
            <br />
            Due {fmtDayLong(i.due)}
          </div>
        </div>
        <p className="mt sm">
          <b>Bill to:</b> {M.invoiceClient(i)}
        </p>
        <table>
          <tbody>
            <tr>
              <td>{i.desc}</td>
              <td className="n">{inr(i.amt)}</td>
            </tr>
            {i.gst ? (
              <tr>
                <td>GST {i.gst}%</td>
                <td className="n">{inr(invoiceTotal(i) - i.amt)}</td>
              </tr>
            ) : null}
            <tr>
              <td>
                <b>Invoice total</b>
              </td>
              <td className="n">
                <b>{inr(invoiceTotal(i))}</b>
              </td>
            </tr>
            {i.tds ? (
              <tr>
                <td className="mut">Less TDS {i.tds}%</td>
                <td className="n mut">−{inr(invoiceTds(i))}</td>
              </tr>
            ) : null}
            {i.pays.map((q, k) => (
              <tr key={k}>
                <td className="mut">
                  Received {fmtDay(q.at)} · {q.mode}
                </td>
                <td className="n mut">−{inr(q.a)}</td>
              </tr>
            ))}
            <tr>
              <td>
                <b>Balance due</b>
              </td>
              <td className="n">
                <b>{inr(invoiceBalance(i))}</b>
              </td>
            </tr>
          </tbody>
        </table>
        <PayBlock i={i} />
      </div>
    </Modal>
  );
}

export function ExpenseModal() {
  const ws = useWs();
  const f = useLegacyForm(expenseSchema, { t: '', a: '', c: '' });
  return (
    <Modal
      title="Add expense"
      onSubmit={f.handleSubmit(async (v) => {
        await ws.act({ type: 'expense.create', t: v.t, a: v.a, c: v.c });
        ws.closeModal();
      })}
      footer={
        <>
          <CancelButton />
          <button className="btn pri" type="submit">
            Add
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
            {ws.S.collabs.map((c) => (
              <option key={c.id} value={String(c.id)}>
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
