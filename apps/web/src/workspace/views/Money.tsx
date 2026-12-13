import { fmtDay, inr, invoiceBalance, invoicePaid, invoiceTds, invoiceTone, invoiceTotal } from '@grovyn/contracts';
import { Icon } from '@grovyn/ui';
import { useWs, type WorkspaceUi } from '../context';
import { Badge, Empty, Head, Kpi, Seg } from '../ui';
import { ExpenseModal, InvoiceNewModal, InvoiceViewModal, PaymentModal, ReminderModal } from '../modals/money';

export function MoneyView() {
  const ws = useWs();
  const { S, M, ui } = ws;
  const m = M.moneyNow();
  const t = ui.mt;
  const newInvoice = () => ws.openModal(<InvoiceNewModal collabId={null} />);
  const h = (
    <Head
      title="Money"
      desc="Invoices, payments, barter and expenses. Grovyn keeps your records. It does not move money."
      actions={
        <button className="btn pri" type="button" onClick={newInvoice}>
          <Icon name="plus" size={15} />
          New invoice
        </button>
      }
    />
  );
  if (!S.invoices.length && !S.expenses.length && !M.barterCollabs().length)
    return (
      <>
        {h}
        <section className="card">
          <Empty
            title="No money records yet."
            sub="Create your first invoice when a deal is confirmed, or add an expense. Barter you receive is tracked here too."
            action={
              <button className="btn pri" type="button" onClick={newInvoice}>
                Create an invoice
              </button>
            }
          />
        </section>
      </>
    );
  const noPay = !S.set.pay.upi && !S.set.pay.acct;
  const top = (
    <>
      {noPay ? (
        <div className="phase">
          <Icon name="info" />
          <span className="grow">
            Add your UPI ID or bank details so every invoice shows how to pay you, with a UPI QR code.
          </span>
          <button
            className="btn sm"
            type="button"
            onClick={() => {
              ws.setUi({ st: 'inv' });
              ws.go('settings');
            }}
          >
            Add payment details
          </button>
        </div>
      ) : null}
      <div className="kpis" style={{ marginBottom: 16 }}>
        <Kpi label="Received this month" value={inr(m.received)} sub="Payments you recorded" />
        <Kpi label="Outstanding" value={inr(m.outstanding)} sub="Invoiced, not yet due" />
        <Kpi
          label="Overdue"
          value={<span style={{ color: m.overdue ? 'var(--bd)' : 'inherit' }}>{inr(m.overdue)}</span>}
          sub="Past the due date"
        />
        <Kpi label="Won, not invoiced" value={inr(m.expected)} sub="From collaborations" />
        <Kpi label="Barter received" value={inr(M.barterReceived())} sub="Value of products and stays" />
      </div>
      <div style={{ marginBottom: 14 }}>
        <Seg<WorkspaceUi['mt']>
          value={t}
          options={[
            ['inv', 'Invoices'],
            ['barter', 'Barter'],
            ['exp', 'Expenses'],
          ]}
          onChange={(v) => ws.setUi({ mt: v })}
        />
      </div>
    </>
  );
  if (t === 'exp')
    return (
      <>
        {h}
        {top}
        <section className="card flush">
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              padding: '14px 18px',
              borderBottom: '1px solid var(--ln)',
            }}
          >
            <h2 style={{ margin: 0 }}>Expenses</h2>
            <button className="btn sm" type="button" onClick={() => ws.openModal(<ExpenseModal />)}>
              <Icon name="plus" size={13} />
              Add
            </button>
          </div>
          <div className="tw">
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>What for</th>
                  <th>Collaboration</th>
                  <th className="n">Amount</th>
                </tr>
              </thead>
              <tbody>
                {S.expenses
                  .slice()
                  .sort((a, b) => b.d.getTime() - a.d.getTime())
                  .map((e) => (
                    <tr key={e.id}>
                      <td>{fmtDay(e.d)}</td>
                      <td>{e.t}</td>
                      <td className="sm">{e.c && M.collab(e.c) ? M.collab(e.c)!.title : '–'}</td>
                      <td className="n">{inr(e.a)}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
            {S.expenses.length ? null : <Empty title="No expenses yet." sub="" />}
          </div>
        </section>
      </>
    );
  if (t === 'barter') {
    const bl = M.barterCollabs();
    return (
      <>
        {h}
        {top}
        <section className="card flush tw">
          <table>
            <thead>
              <tr>
                <th>From</th>
                <th>What you received</th>
                <th className="n">Approx. value</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {bl.map((c) => (
                <tr key={c.id}>
                  <td>
                    <b>{M.collabName(c)}</b>
                    <div className="xs mut">{c.title}</div>
                  </td>
                  <td>{c.barter!.item}</td>
                  <td className="n">{inr(c.barter!.value)}</td>
                  <td>
                    {c.barter!.received ? (
                      <Badge text={'Received ' + fmtDay(c.barter!.at)} tone="ok" />
                    ) : (
                      <Badge text="Not received yet" tone="wn" />
                    )}
                  </td>
                  <td>
                    <div className="row" style={{ flexWrap: 'nowrap' }}>
                      <button
                        className="btn sm"
                        type="button"
                        onClick={async () => {
                          const r = await ws.act({ type: 'collab.toggleBarterReceived', id: c.id });
                          ws.toast(r.saved ? 'Marked as received.' : 'Marked as not received.');
                        }}
                      >
                        {c.barter!.received ? 'Mark not received' : 'Mark received'}
                      </button>
                      <button
                        className="btn sm gh"
                        type="button"
                        onClick={() => ws.openDrawer({ kind: 'collab', id: c.id }, 'money')}
                      >
                        Open
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {bl.length ? null : (
            <Empty
              title="No barter recorded."
              sub="When a brand pays with products, stays or meals, record it in the collaboration under Money and barter."
            />
          )}
        </section>
        <p className="xs mut mt">Barter can count as income for tax. Check with your CA.</p>
      </>
    );
  }
  return (
    <>
      {h}
      {top}
      <section className="card flush tw">
        <table>
          <thead>
            <tr>
              <th>Invoice</th>
              <th>Client</th>
              <th className="n">Total</th>
              <th className="n">TDS</th>
              <th className="n">Received</th>
              <th className="n">Balance</th>
              <th>Due</th>
              <th>Status</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {S.invoices
              .slice()
              .sort((a, b) => b.issued.getTime() - a.issued.getTime())
              .map((i) => {
                const s = M.status(i);
                return (
                  <tr key={i.id}>
                    <td>
                      <b>{i.no}</b>
                      <div className="xs mut">{i.desc}</div>
                    </td>
                    <td>{M.invoiceClient(i)}</td>
                    <td className="n">{inr(invoiceTotal(i))}</td>
                    <td className="n">{i.tds ? '−' + inr(invoiceTds(i)) : '–'}</td>
                    <td className="n">{inr(invoicePaid(i))}</td>
                    <td className="n">
                      <b>{inr(invoiceBalance(i))}</b>
                    </td>
                    <td>{fmtDay(i.due)}</td>
                    <td>
                      <Badge text={s} tone={invoiceTone(s)} />
                    </td>
                    <td>
                      <div className="row" style={{ flexWrap: 'nowrap' }}>
                        {invoiceBalance(i) > 0 ? (
                          <>
                            <button
                              className="btn sm"
                              type="button"
                              onClick={() => ws.openModal(<PaymentModal id={i.id} />)}
                            >
                              Record payment
                            </button>
                            <button
                              className="btn sm gh"
                              type="button"
                              onClick={() => ws.openModal(<ReminderModal id={i.id} />)}
                            >
                              Reminder
                            </button>
                          </>
                        ) : null}
                        <button
                          className="btn sm gh"
                          type="button"
                          aria-label={'View invoice ' + i.no}
                          onClick={() => ws.openModal(<InvoiceViewModal id={i.id} />)}
                        >
                          <Icon name="eye" size={14} />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
          </tbody>
        </table>
        {S.invoices.length ? null : (
          <Empty
            title="No invoices yet."
            sub=""
            action={
              <button className="btn" type="button" onClick={newInvoice}>
                Create an invoice
              </button>
            }
          />
        )}
      </section>
      <p className="xs mut mt">Balance is what you should receive after any TDS. Check GST and TDS with your CA.</p>
    </>
  );
}
