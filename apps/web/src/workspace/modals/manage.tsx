// Fixing mistakes in the creator's own records: payments, voided invoices, contacts, campaign figures and
// reminders. Every rule (what may be deleted or voided) is the server's; a refusal shows as a toast.
import { MetricEditModal } from './edit';
import { useState } from 'react';
import type { BrandContact, CampaignMetric } from '@grovyn/api-client';
import { fmtDay, isoDate } from '@grovyn/contracts';
import { client, keys, useApi } from '../../api';
import { useWs } from '../context';
import { CancelButton, ConfirmModal, Modal } from '../Modal';

import { at, money } from '../data/server';

/** A small text button that asks before running a delete, then says what happened. */
export function RemoveButton({
  label = 'Delete',
  ask,
  done,
  write,
  after,
}: {
  label?: string;
  ask: string;
  done: string;
  write: () => Promise<unknown>;
  after?: () => void;
}) {
  const ws = useWs();
  return (
    <button
      className="btn sm gh"
      type="button"
      onClick={() =>
        ws.openModal(
          <ConfirmModal
            message={ask}
            onConfirm={async () => {
              try {
                await ws.run(write);
                ws.toast(done);
                after?.();
              } catch {
                /* the toast says why */
              }
            }}
          />
        )
      }
    >
      {label}
    </button>
  );
}

export function PaymentsModal({ id, number }: { id: string; number: string | null }) {
  const ws = useWs();
  const q = useApi(keys.of('listPayments', id), () => client.listPayments({ id }));
  return (
    <Modal title={'Payments on ' + (number ?? 'draft')} onSubmit={ws.closeModal} footer={<CancelButton />}>
      {q.data?.items.length ? (
        <ul className="list">
          {q.data.items.map((p) => (
            <li className="sm" key={p.id}>
              <span className="grow">
                <b>{money(p.amountPaise)}</b> · {fmtDay(at(p.receivedOn))}
              </span>
              <RemoveButton
                label="Delete payment"
                ask={`Delete the payment of ${money(p.amountPaise)}? Use this only if it was recorded by mistake.`}
                done="Payment deleted."
                write={() => client.deletePayment({ id: p.id })}
              />
            </li>
          ))}
        </ul>
      ) : (
        <p className="sm mut">{q.isPending ? 'Loading…' : 'No payments recorded.'}</p>
      )}
    </Modal>
  );
}

export function VoidInvoiceModal({ id, number, version }: { id: string; number: string | null; version: number }) {
  const ws = useWs();
  const [reason, setReason] = useState('');
  return (
    <Modal
      title={'Void invoice ' + (number ?? '')}
      onSubmit={async () => {
        if (reason.trim().length < 5) return ws.toast('Say why, in a few words.', true);
        try {
          await ws.run(() => client.voidInvoice({ id, body: { version, reason: reason.trim() } }));
          ws.toast('Invoice voided. It keeps its number.');
          ws.closeModal();
        } catch {
          /* the toast says why */
        }
      }}
      footer={
        <>
          <CancelButton />
          <button className="btn pri" type="submit">
            Void invoice
          </button>
        </>
      }
    >
      <p className="sm mut">A voided invoice keeps its number. Delete any payments on it first.</p>
      <label className="lbl" htmlFor="vi1">
        Reason
      </label>
      <input className="in" id="vi1" value={reason} onChange={(e) => setReason(e.target.value)} />
    </Modal>
  );
}

export function ContactEditModal({ x }: { x: BrandContact }) {
  const ws = useWs();
  const [name, setName] = useState(x.name);
  const [role, setRole] = useState(x.role ?? '');
  const [value, setValue] = useState(x.value);
  return (
    <Modal
      title="Edit contact"
      onSubmit={async () => {
        if (!name.trim() || !value.trim()) return ws.toast('Add a name and a contact detail.', true);
        try {
          await ws.run(() =>
            client.updateBrandContact({
              id: x.id,
              body: { name: name.trim(), role: role.trim() || null, value: value.trim() },
            })
          );
          ws.toast('Contact saved.');
          ws.closeModal();
        } catch {
          /* the toast says why */
        }
      }}
      footer={
        <>
          <CancelButton />
          <button className="btn pri" type="submit">
            Save
          </button>
        </>
      }
    >
      <label className="lbl" htmlFor="co1">
        Name
      </label>
      <input className="in" id="co1" value={name} onChange={(e) => setName(e.target.value)} />
      <label className="lbl" htmlFor="co2">
        Role
      </label>
      <input className="in" id="co2" value={role} onChange={(e) => setRole(e.target.value)} />
      <label className="lbl" htmlFor="co3">
        Number, email or handle
      </label>
      <input className="in" id="co3" value={value} onChange={(e) => setValue(e.target.value)} />
    </Modal>
  );
}

/** Figures the creator noted for a collaboration (self-reported, with the date). */
export function CampaignMetrics({ collabId }: { collabId: string }) {
  const ws = useWs();
  const q = useApi(keys.of('listCampaignMetrics', collabId), () => client.listCampaignMetrics({ id: collabId }));
  const [metric, setMetric] = useState('');
  const [value, setValue] = useState('');
  const items: CampaignMetric[] = q.data?.items ?? [];
  return (
    <section className="mt">
      <h4>Results you noted</h4>
      {items.length ? (
        <ul className="list">
          {items.map((m) => (
            <li className="sm" key={m.id}>
              <span className="grow">
                <b>{m.metric}</b>: {m.value.toLocaleString('en-IN')}{' '}
                <span className="xs mut">{fmtDay(at(m.recordedOn))}</span>
              </span>
              <button className="btn sm gh" type="button" onClick={() => ws.openModal(<MetricEditModal x={m} />)}>
                Edit
              </button>
              <RemoveButton
                ask={`Delete the ${m.metric} figure?`}
                done="Figure deleted."
                write={() => client.deleteCampaignMetric({ id: m.id })}
              />
            </li>
          ))}
        </ul>
      ) : (
        <p className="sm mut">None yet. Add views, reach or saves as the brand reports them.</p>
      )}
      <form
        className="row"
        noValidate
        onSubmit={async (e) => {
          e.preventDefault();
          const n = Number(value);
          if (!metric.trim() || !value || !Number.isInteger(n) || n < 0)
            return ws.toast('Add what was measured and a whole number.', true);
          try {
            await ws.run(() =>
              client.createCampaignMetric({
                id: collabId,
                body: { metric: metric.trim(), value: n, recordedOn: isoDate(ws.now) },
              })
            );
            setMetric('');
            setValue('');
            ws.toast('Figure added.');
          } catch {
            /* the toast says why */
          }
        }}
      >
        <input
          className="in grow"
          aria-label="What was measured"
          placeholder="Views, reach, saves"
          value={metric}
          onChange={(e) => setMetric(e.target.value)}
        />
        <input
          className="in sm"
          aria-label="Value"
          type="number"
          min={0}
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
        <button className="btn sm" type="submit">
          Add figure
        </button>
      </form>
    </section>
  );
}
