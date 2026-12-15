import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import type { MeResponse, MyProfile } from '@grovyn/api-client';
import { errorMessage } from '../api';

/** UI-only state, same keys and defaults as the legacy `S.ui` (WS L409–410). */
export interface WorkspaceUi {
  tf: 'focus' | 'week' | 'all';
  dv: 'board' | 'list';
  df: 'active' | 'won' | 'lost' | 'all';
  bq: string;
  cf: 'active' | 'done' | 'rights';
  ctab: 'overview' | 'dels' | 'terms' | 'money';
  mt: 'inv' | 'barter' | 'exp';
  ptab: 'edit' | 'links' | 'services' | 'aud' | 'vis';
  device: 'm' | 'd';
  wf: string;
  st: 'account' | 'inv' | 'notify' | 'data' | 'later';
  nf: 'All' | 'Unread';
  dq: string;
  dcat: string;
  dcity: string;
  dlang: string;
  dplat: string;
  dopen: boolean;
  dsort: 'new' | 'name';
  dshow: number;
  ntab: 'conn' | 'req' | 'saved' | 'blocked';
  rtab: 'in' | 'out';
  pv: 'board' | 'cal';
  calM: number;
  ap: 7 | 30 | 90;
}
export const DEFAULT_UI: WorkspaceUi = {
  tf: 'week',
  dv: 'board',
  df: 'active',
  bq: '',
  cf: 'active',
  ctab: 'overview',
  mt: 'inv',
  ptab: 'edit',
  device: 'm',
  wf: 'All',
  st: 'account',
  nf: 'All',
  dq: '',
  dcat: '',
  dcity: '',
  dlang: '',
  dplat: '',
  dopen: false,
  dsort: 'new',
  dshow: 6,
  ntab: 'conn',
  rtab: 'in',
  pv: 'board',
  calM: 0,
  ap: 30,
};

export type DrawerSpec =
  | { kind: 'deal'; id: string }
  | { kind: 'brand'; id: string }
  | { kind: 'collab'; id: string }
  /** Another creator, by profile slug. */
  | { kind: 'person'; slug: string };

interface Ctx {
  /** The signed-in creator (GET /me) and their profile (GET /me/profile), loaded before the shell renders. */
  me: MeResponse;
  profile: MyProfile;
  now: Date;
  route: string;
  ui: WorkspaceUi;
  setUi: (patch: Partial<WorkspaceUi>) => void;
  resetUi: () => void;
  /**
   * Runs one write. On success every active query refetches, so every number on screen comes from the server
   * again; on failure the error is shown in a toast and the promise rejects (callers show success only after it
   * resolves).
   */
  run: <T>(write: () => Promise<T>) => Promise<T>;
  toast: (msg: string, bad?: boolean) => void;
  openModal: (node: ReactNode) => void;
  closeModal: () => void;
  modal: ReactNode | null;
  drawer: DrawerSpec | null;
  openDrawer: (d: DrawerSpec, collabTab?: WorkspaceUi['ctab']) => void;
  closeDrawer: () => void;
  go: (route: string) => void;
  reload: () => Promise<void>;
}
const WorkspaceCtx = createContext<Ctx | null>(null);

export function useWs(): Ctx {
  const c = useContext(WorkspaceCtx);
  if (!c) throw new Error('useWs outside WorkspaceProvider');
  return c;
}

export function WorkspaceProvider({
  me,
  profile,
  now,
  route,
  children,
}: {
  me: MeResponse;
  profile: MyProfile;
  now: Date;
  route: string;
  children: ReactNode;
}) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [ui, setUiState] = useState<WorkspaceUi>(DEFAULT_UI);
  const [modal, setModal] = useState<ReactNode | null>(null);
  const [drawer, setDrawer] = useState<DrawerSpec | null>(null);
  const toastTimer = useRef<number | undefined>(undefined);

  const setUi = useCallback((patch: Partial<WorkspaceUi>) => setUiState((u) => ({ ...u, ...patch })), []);
  const resetUi = useCallback(() => setUiState(DEFAULT_UI), []);
  const reload = useCallback(() => qc.invalidateQueries(), [qc]);

  const toast = useCallback((msg: string, bad?: boolean) => {
    const t = document.getElementById('toast');
    if (!t) return;
    t.textContent = msg;
    t.classList.toggle('bad', !!bad);
    t.classList.add('on');
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => t.classList.remove('on'), 2800);
  }, []);

  const run = useCallback(
    async <T,>(write: () => Promise<T>): Promise<T> => {
      try {
        const r = await write();
        await qc.invalidateQueries();
        return r;
      } catch (e) {
        toast(errorMessage(e), true);
        throw e;
      }
    },
    [qc, toast]
  );

  const go = useCallback(
    (r: string) => {
      navigate('/app/' + r);
    },
    [navigate]
  );
  const openDrawer = useCallback(
    (d: DrawerSpec, collabTab?: WorkspaceUi['ctab']) => {
      if (d.kind === 'collab' && collabTab) setUi({ ctab: collabTab });
      setDrawer(d);
    },
    [setUi]
  );
  const closeDrawer = useCallback(() => setDrawer(null), []);
  const openModal = useCallback((n: ReactNode) => setModal(n), []);
  const closeModal = useCallback(() => setModal(null), []);

  // Legacy route(): close the nav and scroll to the top on every route change.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [route]);

  const value: Ctx = {
    me,
    profile,
    now,
    route,
    ui,
    setUi,
    resetUi,
    run,
    toast,
    openModal,
    closeModal,
    modal,
    drawer,
    openDrawer,
    closeDrawer,
    go,
    reload: async () => {
      await reload();
    },
  };
  return <WorkspaceCtx.Provider value={value}>{children}</WorkspaceCtx.Provider>;
}
