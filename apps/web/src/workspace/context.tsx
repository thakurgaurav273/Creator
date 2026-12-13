import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createWorkspaceModel, type Id, type WorkspaceData, type WorkspaceModel } from '@grovyn/contracts';
import type { ActionResult, WorkspaceAction, WorkspaceSource } from './data/actions';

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
  { kind: 'deal'; id: Id } | { kind: 'brand'; id: Id } | { kind: 'collab'; id: Id } | { kind: 'person'; id: Id };

interface Ctx {
  source: WorkspaceSource;
  S: WorkspaceData;
  M: WorkspaceModel;
  now: Date;
  route: string;
  ui: WorkspaceUi;
  setUi: (patch: Partial<WorkspaceUi>) => void;
  resetUi: () => void;
  /** Sends a command and refreshes the data. Resolves only after the write succeeded. */
  act: (a: WorkspaceAction) => Promise<ActionResult>;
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

export function useWorkspaceData(source: WorkspaceSource) {
  return useQuery({ queryKey: ['workspace'], queryFn: () => source.load(), staleTime: Infinity });
}

export function WorkspaceProvider({
  source,
  data,
  now,
  route,
  children,
}: {
  source: WorkspaceSource;
  data: WorkspaceData;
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

  const M = useMemo(() => createWorkspaceModel(data, now), [data, now]);
  const setUi = useCallback((patch: Partial<WorkspaceUi>) => setUiState((u) => ({ ...u, ...patch })), []);
  const resetUi = useCallback(() => setUiState(DEFAULT_UI), []);
  const reload = useCallback(() => qc.invalidateQueries({ queryKey: ['workspace'] }), [qc]);

  const toast = useCallback((msg: string, bad?: boolean) => {
    const t = document.getElementById('toast');
    if (!t) return;
    t.textContent = msg;
    t.classList.toggle('bad', !!bad);
    t.classList.add('on');
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => t.classList.remove('on'), 2800);
  }, []);

  const mutation = useMutation({
    mutationFn: (a: WorkspaceAction) => source.act(a),
    onSettled: () => qc.invalidateQueries({ queryKey: ['workspace'] }),
  });
  const act = useCallback(
    async (a: WorkspaceAction) => {
      try {
        const r = await mutation.mutateAsync(a);
        return r;
      } catch (e) {
        toast(e instanceof Error && e.message ? e.message : 'Something went wrong. Please try again.', true);
        throw e;
      }
    },
    [mutation, toast]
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
    source,
    S: data,
    M,
    now,
    route,
    ui,
    setUi,
    resetUi,
    act,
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
