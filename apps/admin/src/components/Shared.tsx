// Small pieces every console view shares: the modal footer, the write-then-close hook, a reason modal, and a
// one-line loading/error gate for queries.
import { useState, type ReactNode } from 'react';
import { useConsole } from '../console';
import { errorMessage } from '../api';
import { EmptyState, ModalShell } from './Primitives';

export function Foot({ busy, label, cls = 'pri' }: { busy: boolean; label: string; cls?: string }) {
  const c = useConsole();
  return (
    <>
      <button className="btn" type="button" onClick={c.closeModal}>
        Cancel
      </button>
      <button className={'btn ' + cls} type="submit" disabled={busy}>
        {busy ? 'Saving…' : label}
      </button>
    </>
  );
}

/** Runs a write through the console (step-up, refetch, error toast), then toasts and closes the modal. */
export function useSubmit(write: () => Promise<unknown>, ok: string) {
  const c = useConsole();
  const [busy, setBusy] = useState(false);
  return {
    busy,
    submit: async () => {
      setBusy(true);
      try {
        await c.run(write);
        c.toast(ok);
        c.closeModal();
      } catch {
        setBusy(false);
      }
    },
  };
}

/** A modal with one required text box (a reason or a message) and a confirm button. */
export function ReasonModal({
  title,
  intro,
  label,
  min = 5,
  action,
  cls = 'pri',
  ok,
  write,
}: {
  title: string;
  intro?: ReactNode;
  label: string;
  min?: number;
  action: string;
  cls?: string;
  ok: string;
  write: (text: string) => Promise<unknown>;
}) {
  const c = useConsole();
  const [text, setText] = useState('');
  const s = useSubmit(() => write(text.trim()), ok);
  return (
    <ModalShell
      title={title}
      onClose={c.closeModal}
      onSubmit={() => {
        if (text.trim().length < min) return c.toast(`Write at least ${min} characters.`);
        void s.submit();
      }}
      body={
        <>
          {intro ? <p className="sm">{intro}</p> : null}
          <label className="lbl" htmlFor="rm1">
            {label}
          </label>
          <textarea className="in" id="rm1" style={{ minHeight: 110 }} value={text} onChange={(e) => setText(e.target.value)} />
        </>
      }
      footer={<Foot busy={s.busy} label={action} cls={cls} />}
    />
  );
}

/** Shows "Loading…" or the failure for a query that has no data yet; null once there is data. */
export function QueryGate({ q, what }: { q: { isPending: boolean; data: unknown; error: unknown }; what: string }) {
  if (q.isPending) return <p className="sm mut">Loading…</p>;
  if (q.data == null) return <EmptyState title={`We couldn't load ${what}.`} sub={errorMessage(q.error)} />;
  return null;
}
