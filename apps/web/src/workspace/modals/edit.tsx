// Editing what was added earlier: tasks, services, campaign figures, invoices and reminders.
import { useState, type ReactNode } from 'react';
import type { CampaignMetric, InvoiceDetail, Reminder, ServiceDto, Task } from '@grovyn/api-client';
import { addDays, fmtDay, isoDate } from '@grovyn/contracts';
import { client, keys, useApi } from '../../api';
import { useWs } from '../context';
import { CancelButton, Modal } from '../Modal';
import { at, orNull, paiseOf, rupeesOf } from '../data/server';
import { RemoveButton } from './manage';

/** A modal with a Save button: runs the write, says so and closes. `check` returns a message to stop it. */
function SaveModal({
  title,
  check,
  write,
  done,
  children,
}: {
  title: string;
  check?: () => string | null;
  write: () => Promise<unknown>;
  done: string;
  children: ReactNode;
}) {
  const ws = useWs();
  return (
    <Modal
      title={title}
      onSubmit={async () => {
        const problem = check?.();
        if (problem) return ws.toast(problem, true);
        try {
          await ws.run(write);
          ws.toast(done);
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
      {children}
    </Modal>
  );
}

function Field({
  id,
  label,
  value,
  set,
  type = 'text',
}: {
  id: string;
  label: string;
  value: string;
  set: (v: string) => void;
  type?: string;
}) {
  return (
    <>
      <label className="lbl" htmlFor={id}>
        {label}
      </label>
      <input className="in" id={id} type={type} value={value} onChange={(e) => set(e.target.value)} />
    </>
  );
}

export function TaskEditModal({ x }: { x: Task }) {
  const [title, setTitle] = useState(x.title);
  const [due, setDue] = useState(x.dueOn ?? '');
  return (
    <SaveModal
      title="Edit task"
      done="Task saved."
      check={() => (title.trim() ? null : 'Say what the task is.')}
      write={() => client.updateTask({ id: x.id, body: { title: title.trim(), dueOn: due || null } })}
    >
      <Field id="te1" label="Task" value={title} set={setTitle} />
      <Field id="te2" label="Due on" value={due} set={setDue} type="date" />
    </SaveModal>
  );
}

/** Done tasks, newest first, so one ticked or dismissed by mistake can be brought back. */
export function FinishedTasksModal() {
  const ws = useWs();
  const q = useApi(keys.of('listTasks', 'done'), () => client.listTasks({ query: { status: 'done' } }));
  const items = q.data?.items ?? [];
  return (
    <Modal title="Finished tasks" onSubmit={ws.closeModal} footer={<CancelButton />}>
      {items.length ? (
        <ul className="list">
          {items.map((t) => (
            <li className="sm" key={t.id}>
              <span className="grow">{t.title}</span>
              <button
                className="btn sm gh"
                type="button"
                onClick={() =>
                  void ws
                    .run(() => client.reopenTask({ id: t.id }))
                    .then(() => ws.toast('Task reopened.'))
                    .catch(() => undefined)
                }
              >
                Reopen
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="sm mut">{q.isPending ? 'Loading…' : 'Nothing finished yet.'}</p>
      )}
    </Modal>
  );
}

/** Snooze, dismiss, and for the creator's own tasks edit and delete. */
export function TaskMenu({ x }: { x: Task }) {
  const ws = useWs();
  const run = (write: () => Promise<unknown>, done: string) =>
    void ws
      .run(write)
      .then(() => ws.toast(done))
      .catch(() => undefined);
  return (
    <>
      {x.kind === 'MANUAL' ? (
        <>
          <button className="btn sm gh" type="button" onClick={() => ws.openModal(<TaskEditModal x={x} />)}>
            Edit
          </button>
          <RemoveButton ask={`Delete "${x.title}"?`} done="Task deleted." write={() => client.deleteTask({ id: x.id })} />
        </>
      ) : null}
      <button
        className="btn sm gh"
        type="button"
        onClick={() =>
          run(
            () => client.snoozeTask({ id: x.id, body: { until: isoDate(addDays(ws.now, 1)) } }),
            'Snoozed until tomorrow.'
          )
        }
      >
        Tomorrow
      </button>
      {x.kind === 'MANUAL' ? null : (
        <button
          className="btn sm gh"
          type="button"
          onClick={() => run(() => client.dismissTask({ id: x.id }), 'Dismissed.')}
        >
          Dismiss
        </button>
      )}
    </>
  );
}

export function ServiceEditModal({ x }: { x: ServiceDto }) {
  const [name, setName] = useState(x.name);
  const [from, setFrom] = useState(x.rateMinPaise == null ? '' : rupeesOf(x.rateMinPaise));
  const [description, setDescription] = useState(x.description ?? '');
  return (
    <SaveModal
      title="Edit service"
      done="Service saved."
      check={() => (name.trim() ? null : 'Name the service.')}
      write={() =>
        client.updateService({
          id: x.id,
          body: { name: name.trim(), rateMinPaise: paiseOf(from), description: orNull(description) },
        })
      }
    >
      <Field id="se1" label="Service" value={name} set={setName} />
      <Field id="se2" label="Starting price (₹)" value={from} set={setFrom} type="number" />
      <Field id="se3" label="What is included" value={description} set={setDescription} />
    </SaveModal>
  );
}

export function MetricEditModal({ x }: { x: CampaignMetric }) {
  const [metric, setMetric] = useState(x.metric);
  const [value, setValue] = useState(String(x.value));
  const n = Number(value);
  return (
    <SaveModal
      title="Edit figure"
      done="Figure saved."
      check={() =>
        metric.trim() && value && Number.isInteger(n) && n >= 0 ? null : 'Add what was measured and a whole number.'
      }
      write={() => client.updateCampaignMetric({ id: x.id, body: { metric: metric.trim(), value: n } })}
    >
      <Field id="me1" label="What was measured" value={metric} set={setMetric} />
      <Field id="me2" label="Value" value={value} set={setValue} type="number" />
    </SaveModal>
  );
}

export function InvoiceEditModal({ id }: { id: string }) {
  const q = useApi(keys.of('getInvoice', id), () => client.getInvoice({ id }));
  return q.data ? <InvoiceEdit i={q.data} /> : null;
}

// A draft with one line can change what and how much; anything issued only its due date and notes (server rule).
function InvoiceEdit({ i }: { i: InvoiceDetail }) {
  const line = i.status === 'DRAFT' && i.lines.length === 1 ? i.lines[0]! : null;
  const [description, setDescription] = useState(line?.description ?? '');
  const [amount, setAmount] = useState(line ? rupeesOf(line.unitPricePaise) : '');
  const [due, setDue] = useState(i.dueDate);
  const [notes, setNotes] = useState(i.notes ?? '');
  return (
    <SaveModal
      title={'Edit ' + (i.number ?? 'draft invoice')}
      done="Invoice saved."
      check={() =>
        !due || (line && (!description.trim() || !paiseOf(amount))) ? 'Fill in the description, amount and date.' : null
      }
      write={() =>
        client.updateInvoice({
          id: i.id,
          body: {
            version: i.version,
            dueDate: due,
            notes: orNull(notes),
            ...(line
              ? { lines: [{ description: description.trim(), unitPricePaise: paiseOf(amount)!, quantity: line.quantity }] }
              : {}),
          },
        })
      }
    >
      {line ? (
        <>
          <Field id="ie1" label="Description" value={description} set={setDescription} />
          <Field id="ie2" label="Amount (₹)" value={amount} set={setAmount} type="number" />
        </>
      ) : null}
      <Field id="ie3" label="Due date" value={due} set={setDue} type="date" />
      <Field id="ie4" label="Notes" value={notes} set={setNotes} />
    </SaveModal>
  );
}

export function ReminderEditModal({ x }: { x: Reminder }) {
  const [day, setDay] = useState(isoDate(at(x.remindAt)));
  const [note, setNote] = useState(x.note ?? '');
  return (
    <SaveModal
      title={'Reminder set for ' + fmtDay(at(x.remindAt))}
      done="Reminder saved."
      check={() => (day ? null : 'Choose a date.')}
      write={() =>
        client.updateReminder({
          id: x.id,
          body: { remindAt: new Date(day + 'T10:00:00').toISOString(), note: orNull(note) },
        })
      }
    >
      <Field id="re1" label="Remind me on" value={day} set={setDay} type="date" />
      <Field id="re2" label="Note" value={note} set={setNote} />
    </SaveModal>
  );
}
