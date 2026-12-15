// Console context: the signed-in staff member and their permissions, toasts, the drawer and modal hosts, and run(),
// which every write goes through. run() refetches every active query after a 2xx (so counts and lists are the
// server's again) and, when the server answers STEP_UP_REQUIRED, asks for the password and a fresh code, then
// retries the same write once. Permission checks are only for showing controls: the server enforces them.
import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';
import type { StaffMe } from '@grovyn/api-client';
import { client, errorMessage, isCode, useQueryClient } from './api';
import { ModalShell } from './components/Primitives';
import type { PermKey, RouteKey } from './types';

export type DrawerSpec = { type: 'creator' | 'lead' | 'case' | 'privacy'; id: string };

interface Ctx {
  me: StaffMe;
  now: Date;
  can: (p: PermKey) => boolean;
  toast: (msg: string) => void;
  run: <T>(write: () => Promise<T>) => Promise<T>;
  openModal: (node: ReactNode) => void;
  closeModal: () => void;
  drawer: DrawerSpec | null;
  openDrawer: (d: DrawerSpec) => void;
  closeDrawer: () => void;
  go: (route: RouteKey, query?: Record<string, string>) => void;
}
const ConsoleCtx = createContext<Ctx | null>(null);

export function useConsole(): Ctx {
  const c = useContext(ConsoleCtx);
  if (!c) throw new Error('useConsole outside ConsoleProvider');
  return c;
}

export function ConsoleProvider({
  me,
  go,
  children,
}: {
  me: StaffMe;
  go: (route: RouteKey, query?: Record<string, string>) => void;
  children: (host: { modal: ReactNode; toastMsg: string; toastOn: boolean }) => ReactNode;
}) {
  const qc = useQueryClient();
  const [now] = useState(() => new Date());
  const [modal, setModal] = useState<ReactNode>(null);
  const [drawer, setDrawer] = useState<DrawerSpec | null>(null);
  const [toastMsg, setToastMsg] = useState('');
  const [toastOn, setToastOn] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const modalRef = useRef<ReactNode>(null);
  modalRef.current = modal;
  const toast = useCallback((msg: string) => {
    setToastMsg(msg);
    setToastOn(true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setToastOn(false), 2600);
  }, []);
  const can = useCallback((p: PermKey) => me.permissions.includes(p), [me.permissions]);
  const closeModal = useCallback(() => setModal(null), []);

  // Step-up: a modal that resolves when the staff member confirms, and rejects if they cancel. The modal that was
  // open (if any) comes back afterwards.
  const stepUp = useCallback(
    () =>
      new Promise<void>((resolve, reject) => {
        const prev = modalRef.current;
        setModal(
          <StepUpModal
            onDone={() => {
              setModal(prev);
              resolve();
            }}
            onCancel={() => {
              setModal(prev);
              reject(new Error('cancelled'));
            }}
          />
        );
      }),
    []
  );

  const run = useCallback(
    async <T,>(write: () => Promise<T>): Promise<T> => {
      const attempt = async (retried: boolean): Promise<T> => {
        try {
          const r = await write();
          await qc.invalidateQueries();
          return r;
        } catch (e) {
          if (!retried && isCode(e, 'STEP_UP_REQUIRED')) {
            await stepUp();
            return attempt(true);
          }
          if (e instanceof Error && e.message === 'cancelled') throw e;
          toast(errorMessage(e));
          throw e;
        }
      };
      return attempt(false);
    },
    [qc, stepUp, toast]
  );

  const value: Ctx = {
    me,
    now,
    can,
    toast,
    run,
    openModal: setModal,
    closeModal,
    drawer,
    openDrawer: setDrawer,
    closeDrawer: () => setDrawer(null),
    go,
  };
  return <ConsoleCtx.Provider value={value}>{children({ modal, toastMsg, toastOn })}</ConsoleCtx.Provider>;
}

/** Password and a fresh code from the authenticator app: a few minutes of elevation for sensitive actions. */
function StepUpModal({ onDone, onCancel }: { onDone: () => void; onCancel: () => void }) {
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <ModalShell
      title="Confirm it's you"
      onClose={onCancel}
      onSubmit={async () => {
        if (!password || !/^\d{6}$/.test(code.trim())) {
          setErr('Enter your password and the 6-digit code from your authenticator app.');
          return;
        }
        setBusy(true);
        try {
          await client.staffStepUp({ body: { password, code: code.trim() } });
          onDone();
        } catch (e) {
          setErr(errorMessage(e));
          setBusy(false);
        }
      }}
      body={
        <>
          <p className="sm">This action needs a fresh confirmation. It lasts a few minutes.</p>
          <label className="lbl" htmlFor="su1">
            Password
          </label>
          <input
            className="in"
            id="su1"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <label className="lbl" htmlFor="su2">
            Code from your authenticator app
          </label>
          <input
            className="in"
            id="su2"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
          {err ? (
            <div className="flag r mt" role="alert">
              {err}
            </div>
          ) : null}
        </>
      }
      footer={
        <>
          <button className="btn" type="button" onClick={onCancel}>
            Cancel
          </button>
          <button className="btn pri" type="submit" disabled={busy}>
            {busy ? 'Checking…' : 'Confirm'}
          </button>
        </>
      }
    />
  );
}
