import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import { useForm, type FieldValues, type Resolver } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import type { z } from 'zod';
import { Icon } from '@grovyn/ui';
import { useWs } from './context';

/** The single legacy `<dialog id="modal">` (WS L195). Native showModal() traps focus and makes the page inert. */
export function ModalHost() {
  const { modal, closeModal } = useWs();
  const ref = useRef<HTMLDialogElement>(null);
  // A new modal gets a fresh key during render (not in an effect), so it mounts once: an effect would remount it
  // after it appeared and wipe anything typed in the first moments.
  const [shown, setShown] = useState<ReactNode>(modal);
  const [key, setKey] = useState(0);
  if (modal !== shown) {
    setShown(modal);
    if (modal) setKey((k) => k + 1);
  }
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (modal && !d.open) d.showModal();
    else if (!modal && d.open) d.close();
  }, [modal]);
  return (
    <dialog id="modal" ref={ref} onClose={closeModal}>
      {modal ? <Fragment key={key}>{modal}</Fragment> : null}
    </dialog>
  );
}

/** Legacy openModal(title, body, foot, onSubmit) markup (WS L622–632). */
export function Modal({
  title,
  children,
  footer,
  onSubmit,
}: {
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  onSubmit?: () => void;
}) {
  const { closeModal } = useWs();
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    const t = window.setTimeout(() => {
      formRef.current?.querySelector<HTMLElement>('.mb input, .mb select, .mb textarea')?.focus();
    }, 30);
    return () => window.clearTimeout(t);
  }, []);
  return (
    <form
      id="mform"
      noValidate
      ref={formRef}
      onSubmit={(e) => {
        e.preventDefault();
        if (onSubmit) onSubmit();
        else closeModal();
      }}
    >
      <div className="mh">
        <h2>{title}</h2>
        <button type="button" className="ib" aria-label="Close" onClick={closeModal}>
          <Icon name="x" />
        </button>
      </div>
      <div className="mb">{children}</div>
      {footer ? <div className="mf">{footer}</div> : null}
    </form>
  );
}

export function CancelButton() {
  const { closeModal } = useWs();
  return (
    <button className="btn" type="button" onClick={closeModal}>
      Cancel
    </button>
  );
}
/** Legacy ERR placeholder `<p class="err" id="merr" role="alert">` (WS L635). */
export function FormError({ msg }: { msg?: string }) {
  return (
    <p className="err" id="merr" role="alert">
      {msg || ''}
    </p>
  );
}

/** react-hook-form + zod; exposes the first error message (the legacy UI showed one message at a time). */
export function useLegacyForm<S extends z.ZodType<FieldValues, FieldValues>>(schema: S, defaultValues: z.input<S>) {
  const form = useForm<z.input<S>, unknown, z.output<S>>({
    resolver: zodResolver(schema as never) as unknown as Resolver<z.input<S>, unknown, z.output<S>>,
    defaultValues: defaultValues as never,
    mode: 'onSubmit',
    reValidateMode: 'onSubmit',
  });
  const errs = Object.values(form.formState.errors) as ({ message?: string } | undefined)[];
  return { ...form, error: errs.find((e) => e?.message)?.message ?? '' };
}

/** Legacy confirmModal(message, onConfirm) (WS L637). */
export function ConfirmModal({ message, onConfirm }: { message: string; onConfirm: () => Promise<void> | void }) {
  const { closeModal } = useWs();
  return (
    <Modal
      title="Please confirm"
      onSubmit={async () => {
        await onConfirm();
        closeModal();
      }}
      footer={
        <>
          <CancelButton />
          <button className="btn pri" type="submit">
            Confirm
          </button>
        </>
      }
    >
      <p className="sm">{message}</p>
    </Modal>
  );
}
