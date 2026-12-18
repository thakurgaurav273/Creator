// Money (legacy vMoney, WS L1012–1110) on /me/money/summary, /me/invoices, /me/money/barter and /me/expenses.
// Every total here is the server's. Grovyn keeps records; it does not move money.
import { InvoiceEditModal } from '../modals/edit';
import { fmtDay, INVOICE_DISPLAY_LABELS, isoDate } from '@grovyn/contracts';
import { Icon } from '@grovyn/ui';
import { RemindersCard } from '../Extras';
import { client, errorMessage, keys, useApi } from '../../api';
import { useWs, type WorkspaceUi } from '../context';
import { Badge, Empty, Head, Kpi, Seg } from '../ui';
import {
  ExpenseModal,
  InvoiceNewModal,
  invoicePrintUrl,
  IssueButton,
  PaymentModal,
  ReminderModal,
  usePaymentDetails,
} from '../modals/money';
import { PaymentsModal, RemoveButton, VoidInvoiceModal } from '../modals/manage';
import { INVOICE_TONE } from '../drawers/CollabDrawer';
import { allPages, day, money } from '../data/server';

export function MoneyView() {
  const ws = useWs();
  const { ui } = ws;
  const t = ui.mt;
  const summary = useApi(keys.of('getMoneySummary'), () => client.getMoneySummary({}));
  const pay = usePaymentDetails();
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
  if (summary.isPending) return h;
  if (!summary.data)
    return (
      <>
        {h}
        <Empty
          title="We couldn't load your money records."
          sub={errorMessage(summary.error)}
          action={
            <button className="btn" type="button" onClick={() => void summary.refetch()}>
              Try again
            </button>
          }
        />
      </>
    );
  const s = summary.data;
  if (!s.hasMoney)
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
  const k = s.kpis;
  return (
    <>
      {h}
      {pay.data && !pay.data.hasPaymentMethod ? (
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
        <Kpi label="Received this month" value={money(k.receivedThisMonthPaise)} sub="Payments you recorded" />
        <Kpi label="Outstanding" value={money(k.outstandingPaise)} sub="Invoiced, not yet due" />
        <Kpi
          label="Overdue"
          value={<span style={{ color: k.overduePaise ? 'var(--bd)' : 'inherit' }}>{money(k.overduePaise)}</span>}
          sub="Past the due date"
        />
        <Kpi label="Won, not invoiced" value={money(k.wonNotInvoicedPaise)} sub="From collaborations" />
        <Kpi label="Barter received" value={money(k.barterReceivedPaise)} sub="Value of products and stays" />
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
      {t === 'exp' ? <Expenses /> : t === 'barter' ? <BarterList /> : <Invoices onNew={newInvoice} />}
    </>
  );
}

function Invoices({ onNew }: { onNew: () => void }) {
  const ws = useWs();
  const q = useApi(keys.of('listInvoices', 'all'), () =>
    allPages((cursor) => client.listInvoices({ query: { filter: 'all', limit: 100, ...(cursor ? { cursor } : {}) } }))
  );
  const list = q.data ?? [];
  return (
    <>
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
            {list.map((i) => {
              const tds = i.tdsDeductedPaise || i.expectedTdsPaise;
              return (
                <tr key={i.id}>
                  <td>
                    <b>{i.number ?? 'Draft'}</b>
                    <div className="xs mut">{i.description}</div>
                  </td>
                  <td>{i.client.name}</td>
                  <td className="n">{money(i.totalPaise)}</td>
                  <td className="n">{tds ? '−' + money(tds) : '–'}</td>
                  <td className="n">{money(i.receivedPaise)}</td>
                  <td className="n">
                    <b>{money(i.balancePaise)}</b>
                  </td>
                  <td>{fmtDay(day(i.dueDate))}</td>
                  <td>
                    <Badge text={INVOICE_DISPLAY_LABELS[i.displayStatus]} tone={INVOICE_TONE[i.displayStatus]} />
                  </td>
                  <td>
                    <div className="row" style={{ flexWrap: 'nowrap' }}>
                      {i.status === 'DRAFT' ? <IssueButton id={i.id} version={i.version} /> : null}
                      {i.balancePaise > 0 && i.status !== 'DRAFT' && i.status !== 'VOID' ? (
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
                      {i.receivedPaise > 0 ? (
                        <button
                          className="btn sm gh"
                          type="button"
                          onClick={() => ws.openModal(<PaymentsModal id={i.id} number={i.number} />)}
                        >
                          Payments
                        </button>
                      ) : null}
                      {i.status !== 'VOID' ? (
                        <button
                          className="btn sm gh"
                          type="button"
                          onClick={() => ws.openModal(<InvoiceEditModal id={i.id} />)}
                        >
                          Edit
                        </button>
                      ) : null}
                      {i.status === 'DRAFT' ? (
                        <RemoveButton
                          ask="Delete this draft invoice?"
                          done="Draft deleted."
                          write={() => client.deleteInvoice({ id: i.id })}
                        />
                      ) : i.status !== 'VOID' ? (
                        <button
                          className="btn sm gh"
                          type="button"
                          onClick={() =>
                            ws.openModal(<VoidInvoiceModal id={i.id} number={i.number} version={i.version} />)
                          }
                        >
                          Void
                        </button>
                      ) : null}
                      <a
                        className="btn sm gh"
                        href={invoicePrintUrl(i.id)}
                        target="_blank"
                        rel="noopener"
                        aria-label={'View invoice ' + (i.number ?? '')}
                      >
                        <Icon name="eye" size={14} />
                      </a>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {list.length ? null : q.isPending ? (
          <p className="sm mut" style={{ padding: 16 }}>
            Loading…
          </p>
        ) : (
          <Empty
            title="No invoices yet."
            sub=""
            action={
              <button className="btn" type="button" onClick={onNew}>
                Create an invoice
              </button>
            }
          />
        )}
      </section>
      <p className="xs mut mt">Balance is what you should receive after any TDS. Check GST and TDS with your CA.</p>
      <a className="btn sm" href="/api/v1/me/money/export.csv" download>
        Export CSV
      </a>
      <RemindersCard />
    </>
  );
}

function BarterList() {
  const ws = useWs();
  const q = useApi(keys.of('getBarterSummary'), () => client.getBarterSummary({}));
  const bl = q.data?.items ?? [];
  return (
    <>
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
            {bl.map((b) => (
              <tr key={b.collaborationId}>
                <td>
                  <b>{b.with}</b>
                  <div className="xs mut">{b.collaborationTitle}</div>
                </td>
                <td>{b.item}</td>
                <td className="n">{money(b.valuePaise)}</td>
                <td>
                  {b.received ? (
                    <Badge text={'Received ' + fmtDay(day(b.receivedOn))} tone="ok" />
                  ) : (
                    <Badge text="Not received yet" tone="wn" />
                  )}
                </td>
                <td>
                  <div className="row" style={{ flexWrap: 'nowrap' }}>
                    <button
                      className="btn sm"
                      type="button"
                      onClick={() =>
                        void ws
                          .run(() =>
                            client.putBarter({
                              id: b.collaborationId,
                              body: {
                                item: b.item,
                                valuePaise: b.valuePaise,
                                received: !b.received,
                                receivedOn: b.received ? null : isoDate(ws.now),
                              },
                            })
                          )
                          .then(() => ws.toast(b.received ? 'Marked as not received.' : 'Marked as received.'))
                          .catch(() => undefined)
                      }
                    >
                      {b.received ? 'Mark not received' : 'Mark received'}
                    </button>
                    <button
                      className="btn sm gh"
                      type="button"
                      onClick={() => ws.openDrawer({ kind: 'collab', id: b.collaborationId }, 'money')}
                    >
                      Open
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {bl.length ? null : q.isPending ? (
          <p className="sm mut" style={{ padding: 16 }}>
            Loading…
          </p>
        ) : (
          <Empty
            title="No barter recorded."
            sub="When a brand pays with products, stays or meals, record it in the collaboration under Money and barter."
          />
        )}
      </section>
      <p className="xs mut mt">{q.data?.helperText ?? 'Barter can count as income for tax. Check with your CA.'}</p>
    </>
  );
}

function Expenses() {
  const ws = useWs();
  const q = useApi(keys.of('listExpenses'), () =>
    allPages((cursor) => client.listExpenses({ query: { limit: 100, ...(cursor ? { cursor } : {}) } }))
  );
  const list = q.data ?? [];
  return (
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
              <th />
            </tr>
          </thead>
          <tbody>
            {list.map((e) => (
              <tr key={e.id}>
                <td>{fmtDay(day(e.spentOn))}</td>
                <td>{e.description}</td>
                <td className="sm">{e.collaboration?.title ?? '–'}</td>
                <td className="n">{money(e.amountPaise)}</td>
                <td>
                  <div className="row" style={{ flexWrap: 'nowrap' }}>
                    <button className="btn sm gh" type="button" onClick={() => ws.openModal(<ExpenseModal x={e} />)}>
                      Edit
                    </button>
                    <RemoveButton
                      ask={`Delete the expense "${e.description}"?`}
                      done="Expense deleted."
                      write={() => client.deleteExpense({ id: e.id })}
                    />
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {list.length ? null : q.isPending ? (
          <p className="sm mut" style={{ padding: 16 }}>
            Loading…
          </p>
        ) : (
          <Empty title="No expenses yet." sub="" />
        )}
      </div>
    </section>
  );
}
