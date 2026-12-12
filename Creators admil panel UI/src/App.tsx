import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createInitialState } from './data/initialData';
import type {
  ApplicationRecord,
  AppStatus,
  ConsoleState,
  CreatorRecord,
  CreatorTabKey,
  DrawerState,
  LeadStatus,
  PermKey,
  RangeKey,
  RoleKey,
  RouteKey,
  RqTabKey,
  SettingsTabKey,
} from './types';
import { GROUPS, hasPerm, ROLES, W } from './utils/helpers';
import { Icon, type IconName } from './components/Icon';
import { CommandPalette, PageHead, type CommandItem } from './components/Primitives';
import {
  CaseDrawerContent,
  CreatorDrawerContent,
  LeadDrawerContent,
  PrivacyDrawerContent,
} from './components/Drawers';
import { ConsoleModals, type ActiveModal } from './components/Modals';
import { OverviewView } from './views/OverviewView';
import { ReviewQueueView } from './views/ReviewQueueView';
import { ProfilesView } from './views/ProfilesView';
import { CreatorsView } from './views/CreatorsView';
import { LeadsView } from './views/LeadsView';
import { SafetyView } from './views/SafetyView';
import { PrivacyView } from './views/PrivacyView';
import { OpsView } from './views/OpsView';
import { EmailView } from './views/EmailView';
import { AuditView } from './views/AuditView';
import { InsightsView } from './views/InsightsView';
import { TeamView } from './views/TeamView';
import { SettingsView } from './views/SettingsView';

interface RouteMeta {
  t: string;
  i: IconName;
  g: string;
  p: PermKey;
  d: string;
  ph?: string;
  hot?: boolean;
  n?: (s: ConsoleState) => number;
}

const ROUTES: Record<RouteKey, RouteMeta> = {
  overview: {
    t: 'Overview',
    i: 'home',
    g: 'Operate',
    p: 'view',
    d: 'What needs attention, and how the network is growing.',
  },
  review: {
    t: 'Review queue',
    i: 'inbox',
    g: 'Operate',
    p: 'review',
    hot: true,
    n: (s) =>
      s.apps.filter(
        (a) => a.status === 'SUBMITTED' || (a.status === 'INFO_REQUESTED' && Boolean(a.info?.a))
      ).length,
    d: 'Creator applications, oldest first.',
  },
  profiles: {
    t: 'Profile checks',
    i: 'eye',
    g: 'Operate',
    p: 'review',
    n: (s) => s.creators.filter((c) => c.status === 'IN_REVIEW' || c.edits.length > 0).length,
    d: 'Profiles waiting to go public, and edits made after publishing.',
  },
  creators: {
    t: 'Creators',
    i: 'users',
    g: 'Operate',
    p: 'review',
    d: 'Every approved creator, their profile, verification and history.',
  },
  leads: {
    t: 'Brand enquiries',
    i: 'brief',
    g: 'Operate',
    p: 'leads',
    hot: true,
    n: (s) => s.leads.filter((l) => l.status === 'NEW').length,
    d: 'Leads from brands and agencies, from first contact to conversion.',
  },
  safety: {
    t: 'Trust and safety',
    i: 'flag',
    g: 'Trust',
    p: 'safety',
    ph: 'Next',
    n: (s) => s.cases.filter((c) => c.status === 'OPEN').length,
    d: 'Reports, investigations, decisions and appeals.',
  },
  privacy: {
    t: 'Privacy requests',
    i: 'shield',
    g: 'Trust',
    p: 'privacy',
    n: (s) => s.privacy.filter((p) => p.status !== 'COMPLETED').length,
    d: 'Access, correction and erasure requests.',
  },
  ops: {
    t: 'Waiting room',
    i: 'gauge',
    g: 'Platform',
    p: 'admin',
    d: 'Registration switches, admission control and system health.',
  },
  email: {
    t: 'Emails and alerts',
    i: 'mail',
    g: 'Platform',
    p: 'admin',
    n: (s) => s.mail.filter((m) => ['FAILED', 'BOUNCED', 'COMPLAINED'].includes(m.status)).length,
    d: 'Transactional email delivery, templates and failures.',
  },
  audit: {
    t: 'Audit log',
    i: 'list',
    g: 'Platform',
    p: 'admin',
    d: 'Append-only record of sensitive actions.',
  },
  insights: {
    t: 'Network insights',
    i: 'chart',
    g: 'Insights',
    p: 'admin',
    ph: 'Next',
    d: 'Creator supply, brand demand and coverage.',
  },
  team: {
    t: 'Team and roles',
    i: 'lock',
    g: 'Admin',
    p: 'super',
    d: 'Staff accounts, roles, sessions and sign-in history.',
  },
  settings: {
    t: 'Settings',
    i: 'cog',
    g: 'Admin',
    p: 'admin',
    d: 'Categories, locations, review rules, templates and retention.',
  },
};

const ROUTE_KEYS = Object.keys(ROUTES) as RouteKey[];

function parseHashRoute(): RouteKey {
  const raw = window.location.hash.slice(1) as RouteKey;
  return raw in ROUTES ? raw : 'overview';
}

export default function App() {
  const [now] = useState(() => new Date());
  const [state, setState] = useState<ConsoleState>(() => createInitialState(now));

  // Navigation & shell UI
  const [route, setRoute] = useState<RouteKey>(parseHashRoute);
  const [skeleton, setSkeleton] = useState(false);
  const [navOpen, setNavOpen] = useState(false);
  const [role, setRole] = useState<RoleKey>('SUPER_ADMIN');
  const [drawer, setDrawer] = useState<DrawerState | null>(null);
  const [modal, setModal] = useState<ActiveModal>(null);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [cmdQuery, setCmdQuery] = useState('');
  const [cmdIdx, setCmdIdx] = useState(0);
  const [toastMsg, setToastMsg] = useState('');
  const [toastVisible, setToastVisible] = useState(false);

  // Per-view UI states
  const [range, setRange] = useState<RangeKey>('7');
  const [rqTab, setRqTab] = useState<RqTabKey>('NEW');
  const [rqSel, setRqSel] = useState<number | null>(null);
  const [rqQ, setRqQ] = useState('');
  const [rqCat, setRqCat] = useState('');
  const [bulkSel, setBulkSel] = useState<number[]>([]);
  const [crF, setCrF] = useState('all');
  const [crQ, setCrQ] = useState('');
  const [crPage, setCrPage] = useState(1);
  const [crTab, setCrTab] = useState<CreatorTabKey>('overview');
  const [leadView, setLeadView] = useState<'board' | 'table'>('board');
  const [leadFilter, setLeadFilter] = useState('all');
  const [emTab, setEmTab] = useState<'log' | 'tpl'>('log');
  const [emF, setEmF] = useState<'all' | 'problems' | 'SENT' | 'SKIPPED'>('all');
  const [auQ, setAuQ] = useState('');
  const [auC, setAuC] = useState('all');
  const [setTab, setSetTab] = useState<SettingsTabKey>('cats');
  const [safeF, setSafeF] = useState<'open' | 'closed' | 'all'>('open');

  const toastTimer = useRef<number | null>(null);
  const skelTimer = useRef<number | null>(null);
  const rqSearchRef = useRef<HTMLInputElement | null>(null);

  const can = useCallback((p: PermKey) => hasPerm(role, p), [role]);
  const isAllowed = useCallback((k: RouteKey) => hasPerm(role, ROUTES[k].p), [role]);

  const activeRoute: RouteKey = isAllowed(route) ? route : 'overview';
  const activeMeta = ROUTES[activeRoute];

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    setToastVisible(true);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToastVisible(false), 2800);
  }, []);

  const copyText = useCallback(
    (text: string, msg?: string) => {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(
          () => showToast(msg || 'Copied.'),
          () => showToast('Copy is not available in this browser.')
        );
      } else {
        showToast('Copy is not available in this browser.');
      }
    },
    [showToast]
  );

  const pushAudit = useCallback(
    (draft: ConsoleState, action: string, subject: string, cat = 'Decisions'): ConsoleState => ({
      ...draft,
      audit: [
        { at: new Date(), actor: 'Neha', action, cat, subject, ip: 'ip·current' },
        ...draft.audit,
      ],
    }),
    []
  );

  const navigate = useCallback((next: RouteKey) => {
    if (window.location.hash.slice(1) !== next) {
      window.location.hash = next;
    } else {
      setRoute(next);
      setNavOpen(false);
    }
  }, []);

  useEffect(() => {
    const onHash = () => {
      const next = parseHashRoute();
      setRoute(next);
      setNavOpen(false);
      window.scrollTo(0, 0);
      setSkeleton(true);
      if (skelTimer.current) window.clearTimeout(skelTimer.current);
      skelTimer.current = window.setTimeout(() => setSkeleton(false), 140);
    };
    window.addEventListener('hashchange', onHash);
    return () => {
      window.removeEventListener('hashchange', onHash);
      if (skelTimer.current) window.clearTimeout(skelTimer.current);
    };
  }, []);

  useEffect(() => {
    document.title = `${activeMeta.t} · Grovyn ops`;
  }, [activeMeta.t]);

  // Derived lists
  const rqList = useMemo(() => {
    const q = rqQ.toLowerCase();
    return state.apps
      .filter(
        (a) =>
          GROUPS[rqTab].includes(a.status) &&
          (!q || `${a.name} ${a.ref} ${a.email}`.toLowerCase().includes(q)) &&
          (!rqCat || a.cat === rqCat)
      )
      .sort((x, y) =>
        rqTab === 'DONE' ? y.at.getTime() - x.at.getTime() : x.at.getTime() - y.at.getTime()
      );
  }, [state.apps, rqTab, rqQ, rqCat]);

  const effectiveRqSel = useMemo(() => {
    if (rqSel && rqList.some((a) => a.id === rqSel)) return rqSel;
    return rqList.length ? rqList[0].id : null;
  }, [rqSel, rqList]);

  const filteredCreators = useMemo(() => {
    const q = crQ.toLowerCase();
    return state.creators.filter((c) => {
      const matchesFilter =
        crF === 'all' ||
        (crF === 'featured'
          ? c.featured
          : crF === 'suspended'
            ? c.user === 'SUSPENDED'
            : c.status === crF);
      const matchesQuery = !q || `${c.name} ${c.slug} ${c.cid}`.toLowerCase().includes(q);
      return matchesFilter && matchesQuery;
    });
  }, [state.creators, crF, crQ]);

  const advanceNextApp = useCallback(
    (currentId: number) => {
      const i = rqList.findIndex((a) => a.id === currentId);
      if (rqList[i + 1]) setRqSel(rqList[i + 1].id);
      else if (rqList[i - 1]) setRqSel(rqList[i - 1].id);
      else setRqSel(null);
    },
    [rqList]
  );

  const decideApp = useCallback(
    (
      appId: number,
      to: AppStatus,
      line: string,
      note?: string,
      info?: { q: string; a: string; at: Date }
    ) => {
      setState((prev) => {
        const target = prev.apps.find((a) => a.id === appId);
        if (!target) return prev;
        const nextApps = prev.apps.map((a) => {
          if (a.id !== appId) return a;
          const hist = [...a.hist];
          if (a.status === 'SUBMITTED' && to !== 'UNDER_REVIEW') {
            hist.push({ t: 'Review started', at: new Date(), by: 'Neha' });
          }
          hist.push({ t: line, at: new Date(), by: 'Neha' });
          const notes = note ? [...a.notes, { t: note, by: 'Neha', at: new Date() }] : a.notes;
          return {
            ...a,
            status: to,
            assignee: a.assignee || 'Neha',
            decided: to === 'APPROVED' || to === 'REJECTED' ? new Date() : a.decided,
            hist,
            notes,
            info: info ?? a.info,
          };
        });
        return pushAudit({ ...prev, apps: nextApps }, `application.${to.toLowerCase()}`, target.ref);
      });
    },
    [pushAudit]
  );

  const openApprove = useCallback((a: ApplicationRecord) => {
    if (!a.verified) {
      setModal({ type: 'approve-blocked', app: a });
      return;
    }
    setModal({ type: 'approve', app: a });
  }, []);

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdQuery('');
        setCmdIdx(0);
        setCmdOpen(true);
        return;
      }
      if (e.key === 'Escape') {
        setDrawer(null);
        setNavOpen(false);
        return;
      }
      const tag = ((e.target as HTMLElement)?.tagName || '').toLowerCase();
      if (
        activeRoute !== 'review' ||
        modal !== null ||
        cmdOpen ||
        tag === 'input' ||
        tag === 'textarea' ||
        tag === 'select' ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey
      ) {
        return;
      }
      const idx = rqList.findIndex((x) => x.id === effectiveRqSel);
      const selectedApp = idx >= 0 ? rqList[idx] : null;
      const k = e.key.toLowerCase();

      if (k === 'j' && rqList[idx + 1]) {
        setRqSel(rqList[idx + 1].id);
      } else if (k === 'k' && idx > 0) {
        setRqSel(rqList[idx - 1].id);
      } else if (k === '/') {
        e.preventDefault();
        rqSearchRef.current?.focus();
      } else if (selectedApp && can('decide')) {
        if (k === 'm') {
          setState((prev) => ({
            ...prev,
            apps: prev.apps.map((a) =>
              a.id === selectedApp.id
                ? {
                    ...a,
                    assignee: 'Neha',
                    hist: [...a.hist, { t: 'Assigned to Neha', at: new Date(), by: 'Neha' }],
                  }
                : a
            ),
          }));
          showToast('Assigned to you.');
        } else if (k === 's' && selectedApp.status === 'SUBMITTED') {
          decideApp(selectedApp.id, 'UNDER_REVIEW', 'Review started');
          showToast('Review started.');
        } else if (k === 'a' && ['SUBMITTED', 'UNDER_REVIEW'].includes(selectedApp.status)) {
          openApprove(selectedApp);
        } else if (k === 'i' && ['SUBMITTED', 'UNDER_REVIEW'].includes(selectedApp.status)) {
          setModal({ type: 'ask', app: selectedApp });
        } else if (
          k === 'r' &&
          ['SUBMITTED', 'UNDER_REVIEW', 'INFO_REQUESTED'].includes(selectedApp.status)
        ) {
          setModal({ type: 'reject', app: selectedApp });
        }
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [activeRoute, modal, cmdOpen, rqList, effectiveRqSel, can, decideApp, openApprove, showToast]);

  // Command palette items
  const cmdItems = useMemo<CommandItem[]>(() => {
    const s = cmdQuery.trim().toLowerCase();
    const out: CommandItem[] = [];
    if (s) {
      state.apps.forEach((a) => {
        if (`${a.name} ${a.ref} ${a.email}`.toLowerCase().includes(s)) {
          out.push({
            kind: 'Application',
            label: `${a.name} · ${a.ref}`,
            run: () => {
              const g = (Object.keys(GROUPS) as RqTabKey[]).find((k) =>
                GROUPS[k].includes(a.status)
              );
              if (g) setRqTab(g);
              setRqSel(a.id);
              setRqQ('');
              navigate('review');
            },
          });
        }
      });
      state.creators.forEach((c) => {
        if (`${c.name} ${c.slug} ${c.cid}`.toLowerCase().includes(s)) {
          out.push({
            kind: 'Creator',
            label: `${c.name} · ${c.cid}`,
            run: () => {
              navigate('creators');
              window.setTimeout(() => {
                setCrTab('overview');
                setDrawer({ type: 'creator', id: c.id });
              }, 160);
            },
          });
        }
      });
      state.leads.forEach((l) => {
        if (`${l.biz} ${l.ref}`.toLowerCase().includes(s)) {
          out.push({
            kind: 'Enquiry',
            label: `${l.biz} · ${l.ref}`,
            run: () => {
              navigate('leads');
              window.setTimeout(() => setDrawer({ type: 'lead', id: l.id }), 160);
            },
          });
        }
      });
      if (can('safety')) {
        state.cases.forEach((c) => {
          if (`${c.ref} ${c.type} ${c.subject}`.toLowerCase().includes(s)) {
            out.push({
              kind: 'Case',
              label: `${c.ref} · ${c.type}`,
              run: () => {
                navigate('safety');
                window.setTimeout(() => setDrawer({ type: 'case', id: c.id }), 160);
              },
            });
          }
        });
      }
    } else {
      ROUTE_KEYS.filter(isAllowed).forEach((k) => {
        out.push({
          kind: 'Go to',
          label: ROUTES[k].t,
          run: () => navigate(k),
        });
      });
    }
    return out;
  }, [cmdQuery, state.apps, state.creators, state.leads, state.cases, can, isAllowed, navigate]);

  // Grouped nav
  const navGroups = useMemo(() => {
    const map: Record<string, RouteKey[]> = {};
    ROUTE_KEYS.forEach((k) => {
      if (isAllowed(k)) {
        const g = ROUTES[k].g;
        if (!map[g]) map[g] = [];
        map[g].push(k);
      }
    });
    return map;
  }, [isAllowed]);

  const handleRoleChange = (nextRole: RoleKey) => {
    setRole(nextRole);
    setDrawer(null);
    showToast(`Previewing as ${ROLES[nextRole]}.`);
  };

  // CSV Export
  const handleExportCsv = () => {
    setModal({
      type: 'reauth',
      then: () => {
        const rows = filteredCreators;
        const csv = ['creator_id,name,slug,category,city,profile_status,account_status']
          .concat(
            rows.map((c) =>
              [c.cid, c.name, c.slug, c.cat, c.city, c.status, c.user]
                .map((x) => `"${String(x).replace(/"/g, '""')}"`)
                .join(',')
            )
          )
          .join('\n');
        const u = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
        const lk = document.createElement('a');
        lk.href = u;
        lk.download = 'grovyn-creators-sample.csv';
        document.body.appendChild(lk);
        lk.click();
        lk.remove();
        window.setTimeout(() => URL.revokeObjectURL(u), 1000);
        setState((prev) =>
          pushAudit(prev, 'creator.export', `creators (${rows.length} rows)`, 'Exports')
        );
        showToast(`Exported ${rows.length} rows. The export is logged.`);
      },
    });
  };

  // Render active drawer content
  const renderDrawer = () => {
    if (!drawer) return null;
    if (drawer.type === 'creator') {
      const creator = state.creators.find((c) => c.id === drawer.id);
      if (!creator) return null;
      return (
        <CreatorDrawerContent
          creator={creator}
          state={state}
          tab={crTab}
          canAdmin={can('admin')}
          canPrivacy={can('privacy')}
          onTabChange={setCrTab}
          onClose={() => setDrawer(null)}
          onToggleFeature={(id, featured) => {
            setState((prev) =>
              pushAudit(
                {
                  ...prev,
                  creators: prev.creators.map((c) =>
                    c.id === id
                      ? {
                          ...c,
                          featured,
                          hist: [
                            ...c.hist,
                            { t: featured ? 'Featured' : 'Unfeatured', at: new Date(), by: 'Neha' },
                          ],
                        }
                      : c
                  ),
                },
                'creator.feature',
                creator.cid
              )
            );
          }}
          onSuspend={(c) => setModal({ type: 'suspend', creator: c })}
          onRestore={(id) => {
            setState((prev) =>
              pushAudit(
                {
                  ...prev,
                  creators: prev.creators.map((c) =>
                    c.id === id
                      ? {
                          ...c,
                          user: 'ACTIVE',
                          hist: [...c.hist, { t: 'Reinstated', at: new Date(), by: 'Neha' }],
                        }
                      : c
                  ),
                },
                'user.restore',
                creator.cid
              )
            );
            showToast('Reinstated.');
          }}
          onVerifySocial={(c, socialIndex) => {
            const so = c.socials[socialIndex];
            if (so.ver) {
              setState((prev) =>
                pushAudit(
                  {
                    ...prev,
                    creators: prev.creators.map((item) =>
                      item.id === c.id
                        ? {
                            ...item,
                            socials: item.socials.map((s, idx) =>
                              idx === socialIndex ? { ...s, ver: null } : s
                            ),
                            hist: [
                              ...item.hist,
                              {
                                t: `${so.p} ownership verification removed`,
                                at: new Date(),
                                by: 'Neha',
                              },
                            ],
                          }
                        : item
                    ),
                  },
                  'social.verification',
                  c.cid
                )
              );
            } else {
              setModal({ type: 'verify', creator: c, socialIndex });
            }
          }}
          onGoApplication={(appId) => {
            const app = state.apps.find((a) => a.id === appId);
            if (!app) return;
            setDrawer(null);
            const g = (Object.keys(GROUPS) as RqTabKey[]).find((k) =>
              GROUPS[k].includes(app.status)
            );
            if (g) setRqTab(g);
            setRqSel(app.id);
            navigate('review');
          }}
          onAddNote={(id, text) => {
            setState((prev) =>
              pushAudit(
                {
                  ...prev,
                  creators: prev.creators.map((c) =>
                    c.id === id
                      ? { ...c, notes: [...c.notes, { t: text, by: 'Neha', at: new Date() }] }
                      : c
                  ),
                },
                'note.add',
                creator.cid
              )
            );
          }}
        />
      );
    }

    if (drawer.type === 'lead') {
      const lead = state.leads.find((l) => l.id === drawer.id);
      if (!lead) return null;
      return (
        <LeadDrawerContent
          lead={lead}
          state={state}
          now={now}
          canWrite={can('leadsW')}
          canAdmin={can('admin')}
          onClose={() => setDrawer(null)}
          onSave={({ id, to, closeReason, owner, follow, contacted, note }) => {
            setState((prev) => {
              const target = prev.leads.find((x) => x.id === id);
              if (!target) return prev;
              let nextStatus: LeadStatus | '' = to;
              if (!nextStatus && contacted && (target.status === 'NEW' || target.status === 'REVIEWING')) {
                nextStatus = 'CONTACTED';
              }
              const nextLeads = prev.leads.map((l) => {
                if (l.id !== id) return l;
                const hist = [...l.hist];
                let status = l.status;
                if (nextStatus) {
                  hist.push({
                    t: `${W(l.status)} → ${W(nextStatus)}${closeReason ? ` (${closeReason})` : ''}`,
                    at: new Date(),
                    by: 'Neha',
                  });
                  status = nextStatus;
                }
                if (owner !== l.owner) {
                  hist.push({ t: `Owner: ${owner || 'none'}`, at: new Date(), by: 'Neha' });
                }
                if (contacted) {
                  hist.push({ t: 'Contacted', at: new Date(), by: 'Neha' });
                }
                const notes = note ? [...l.notes, { t: note, at: new Date(), by: 'Neha' }] : l.notes;
                return {
                  ...l,
                  status,
                  owner,
                  follow: follow ? new Date(`${follow}T10:00:00`) : null,
                  hist,
                  notes,
                };
              });
              return pushAudit({ ...prev, leads: nextLeads }, 'enquiry.update', target.ref, 'Enquiries');
            });
            showToast('Saved.');
            return null;
          }}
          onRoute={(id, creatorIds) => {
            if (!creatorIds.length) {
              showToast('Tick at least one creator.');
              return;
            }
            setState((prev) => {
              const target = prev.leads.find((x) => x.id === id);
              if (!target) return prev;
              const additions = creatorIds
                .map((cid) => prev.creators.find((c) => c.id === cid))
                .filter((c): c is CreatorRecord => Boolean(c))
                .map((c) => ({ c: c.name, at: new Date() }));
              const nextLeads = prev.leads.map((l) =>
                l.id === id
                  ? {
                      ...l,
                      routed: [...l.routed, ...additions],
                      hist: [
                        ...l.hist,
                        {
                          t: `Routed to ${creatorIds.length} creator${creatorIds.length > 1 ? 's' : ''}`,
                          at: new Date(),
                          by: 'Neha',
                        },
                      ],
                    }
                  : l
              );
              return pushAudit({ ...prev, leads: nextLeads }, 'enquiry.route', target.ref, 'Enquiries');
            });
            showToast('Routed. It appears in their brand pipeline.');
          }}
          onCopyShortlist={(id, creatorIds) => {
            if (!creatorIds.length) {
              showToast('Tick at least one creator.');
              return;
            }
            const target = state.leads.find((x) => x.id === id);
            if (!target) return;
            const lines = creatorIds
              .map((cid) => state.creators.find((c) => c.id === cid))
              .filter((c): c is CreatorRecord => Boolean(c))
              .map(
                (c) => `- ${c.name} (${c.cat}, ${c.city}): https://creator.grovyn.in/creators/${c.slug}`
              );
            copyText(`Creators for ${target.biz}:\n${lines.join('\n')}`, 'Shortlist copied.');
          }}
        />
      );
    }

    if (drawer.type === 'case') {
      const safetyCase = state.cases.find((c) => c.id === drawer.id);
      if (!safetyCase) return null;
      return (
        <CaseDrawerContent
          safetyCase={safetyCase}
          canSafety={can('safety')}
          onClose={() => setDrawer(null)}
          onSave={({ id, owner, status, action, reason }) => {
            const applySave = (auditAction: string, toastText: string) => {
              setState((prev) =>
                pushAudit(
                  {
                    ...prev,
                    cases: prev.cases.map((c) =>
                      c.id === id
                        ? {
                            ...c,
                            owner,
                            status,
                            decision: reason
                              ? { a: action, r: reason, by: 'Neha', at: new Date() }
                              : c.decision,
                          }
                        : c
                    ),
                  },
                  auditAction,
                  safetyCase.ref
                )
              );
              showToast(toastText);
            };
            if (action === 'Suspend account') {
              setModal({
                type: 'reauth',
                then: () => applySave('safety.suspend', 'Case updated. Suspension applied.'),
              });
            } else {
              applySave('safety.case_update', 'Case updated.');
            }
          }}
        />
      );
    }

    if (drawer.type === 'privacy') {
      const item = state.privacy.find((p) => p.id === drawer.id);
      if (!item) return null;
      return (
        <PrivacyDrawerContent
          item={item}
          onClose={() => setDrawer(null)}
          onSave={({ id, idCheck, owner, status, hold, res }) => {
            setState((prev) =>
              pushAudit(
                {
                  ...prev,
                  privacy: prev.privacy.map((p) =>
                    p.id === id ? { ...p, idCheck, owner, status, hold, res } : p
                  ),
                },
                'privacy.request_update',
                item.ref,
                'Privacy'
              )
            );
            showToast(status === 'COMPLETED' ? 'Completed. Confirmation email queued.' : 'Saved.');
          }}
        />
      );
    }

    return null;
  };

  return (
    <>
      <div className="proto" role="note">
        <b>Design prototype.</b> Sample data only. Nothing is saved, no emails are sent, and these
        are not real people or businesses. <b>Next</b> marks modules planned after launch.
      </div>

      <div className="app">
        <aside className={`side${navOpen ? ' open' : ''}`} aria-label="Console navigation">
          <div className="logo">
            GROVYN<span>✱</span>
          </div>
          <div className="env">Operations console · sample environment</div>

          {Object.keys(navGroups).map((group) => (
            <div key={group}>
              <h6>{group}</h6>
              {navGroups[group].map((k) => {
                const r = ROUTES[k];
                const count = r.n ? r.n(state) : 0;
                return (
                  <a
                    key={k}
                    href={`#${k}`}
                    aria-current={k === activeRoute ? 'page' : undefined}
                    onClick={(e) => {
                      e.preventDefault();
                      navigate(k);
                    }}
                  >
                    <Icon name={r.i} />
                    {r.t}
                    {count > 0 ? (
                      <span className={`cnt${r.hot ? ' hot' : ''}`}>{count}</span>
                    ) : r.ph ? (
                      <span className="tag">{r.ph}</span>
                    ) : null}
                  </a>
                );
              })}
            </div>
          ))}

          <div className="side-role only-s">
            <label htmlFor="role-mobile">Preview as</label>
            <select
              id="role-mobile"
              value={role}
              onChange={(e) => handleRoleChange(e.target.value as RoleKey)}
              aria-label="Preview the console as a role"
            >
              {(Object.keys(ROLES) as RoleKey[]).map((r) => (
                <option key={r} value={r}>
                  {ROLES[r]}
                </option>
              ))}
            </select>
          </div>

          <div className="side-foot">
            Signed in as Neha · MFA on
            <br />
            Idle sessions end after 30 minutes
            <br />
            <span className="kbd">Ctrl</span> <span className="kbd">K</span> search
          </div>
        </aside>

        {navOpen && <div className="scrim" onClick={() => setNavOpen(false)} />}

        <div className="main">
          <header className="top">
            <button
              className="ib only-m"
              type="button"
              onClick={() => setNavOpen(true)}
              aria-label="Open menu"
            >
              <Icon name="menu" size={18} />
            </button>
            <div className="crumb">
              Console / <b>{activeMeta.t}</b>
            </div>
            <button
              className="ib only-s"
              type="button"
              onClick={() => {
                setCmdQuery('');
                setCmdIdx(0);
                setCmdOpen(true);
              }}
              aria-label="Search everything"
            >
              <Icon name="search" size={16} />
            </button>
            <button
              className="btn only-w"
              type="button"
              onClick={() => {
                setCmdQuery('');
                setCmdIdx(0);
                setCmdOpen(true);
              }}
            >
              <Icon name="search" size={14} />
              Search <span className="kbd">Ctrl K</span>
            </button>
            <label className="only-w xs mut" htmlFor="role">
              Preview as
            </label>
            <select
              className="in only-w"
              id="role"
              style={{ width: 'auto' }}
              value={role}
              onChange={(e) => handleRoleChange(e.target.value as RoleKey)}
              aria-label="Preview the console as a role"
            >
              {(Object.keys(ROLES) as RoleKey[]).map((r) => (
                <option key={r} value={r}>
                  {ROLES[r]}
                </option>
              ))}
            </select>
          </header>

          <main className="view" tabIndex={-1}>
            {skeleton ? (
              <>
                <div className="sk" style={{ width: 220, height: 22 }} />
                <div className="sk" style={{ width: '60%' }} />
                <div className="card mt">
                  <div className="sk" />
                  <div className="sk" />
                  <div className="sk" style={{ width: '70%' }} />
                </div>
              </>
            ) : (
              <>
                <PageHead title={activeMeta.t} desc={activeMeta.d} />
                {activeMeta.ph && (
                  <div className="flag n">
                    <Icon name="info" />
                    <span>
                      <b>Next:</b> planned for the release after launch. The layout and rules are
                      shown so the team can agree on them now.
                    </span>
                  </div>
                )}

                {activeRoute === 'overview' && (
                  <OverviewView
                    state={state}
                    now={now}
                    range={range}
                    onRangeChange={setRange}
                    onGo={navigate}
                  />
                )}

                {activeRoute === 'review' && (
                  <ReviewQueueView
                    state={state}
                    now={now}
                    canDecide={can('decide')}
                    tab={rqTab}
                    selectedId={effectiveRqSel}
                    query={rqQ}
                    cat={rqCat}
                    bulkSelected={bulkSel}
                    list={rqList}
                    searchInputRef={rqSearchRef}
                    onTabChange={(t) => {
                      setRqTab(t);
                      setBulkSel([]);
                      setRqSel(null);
                    }}
                    onSelect={setRqSel}
                    onQueryChange={setRqQ}
                    onCatChange={setRqCat}
                    onToggleBulk={(id) =>
                      setBulkSel((prev) =>
                        prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
                      )
                    }
                    onBulkAssign={() => {
                      const count = bulkSel.length;
                      setState((prev) =>
                        pushAudit(
                          {
                            ...prev,
                            apps: prev.apps.map((a) =>
                              bulkSel.includes(a.id)
                                ? {
                                    ...a,
                                    assignee: 'Neha',
                                    hist: [
                                      ...a.hist,
                                      { t: 'Assigned to Neha', at: new Date(), by: 'Neha' },
                                    ],
                                  }
                                : a
                            ),
                          },
                          'application.assign',
                          `${count} applications`
                        )
                      );
                      showToast(`${count} assigned to you.`);
                      setBulkSel([]);
                    }}
                    onBulkStart={() => {
                      const count = bulkSel.length;
                      bulkSel.forEach((id) => {
                        const ap = state.apps.find((a) => a.id === id);
                        if (ap && ap.status === 'SUBMITTED') {
                          decideApp(id, 'UNDER_REVIEW', 'Review started');
                        }
                      });
                      showToast(`${count} moved to In review.`);
                      setBulkSel([]);
                    }}
                    onBulkClear={() => setBulkSel([])}
                    onAssignChange={(id, assignee) => {
                      const target = state.apps.find((a) => a.id === id);
                      if (!target) return;
                      setState((prev) =>
                        pushAudit(
                          {
                            ...prev,
                            apps: prev.apps.map((a) =>
                              a.id === id
                                ? {
                                    ...a,
                                    assignee,
                                    hist: [
                                      ...a.hist,
                                      {
                                        t: `Assigned to ${assignee || 'nobody'}`,
                                        at: new Date(),
                                        by: 'Neha',
                                      },
                                    ],
                                  }
                                : a
                            ),
                          },
                          'application.assign',
                          target.ref
                        )
                      );
                      showToast('Assignment saved.');
                    }}
                    onResend={(id) => {
                      const target = state.apps.find((a) => a.id === id);
                      if (target) {
                        setState((prev) => pushAudit(prev, 'application.resend_claim', target.ref));
                      }
                      showToast('Confirmation link queued.');
                    }}
                    onToggleRubric={(id, idx, checked) => {
                      setState((prev) => ({
                        ...prev,
                        apps: prev.apps.map((a) =>
                          a.id === id ? { ...a, rub: { ...a.rub, [idx]: checked } } : a
                        ),
                      }));
                    }}
                    onAddNote={(id, text) => {
                      const target = state.apps.find((a) => a.id === id);
                      if (!target) return;
                      setState((prev) =>
                        pushAudit(
                          {
                            ...prev,
                            apps: prev.apps.map((a) =>
                              a.id === id
                                ? {
                                    ...a,
                                    notes: [...a.notes, { t: text, by: 'Neha', at: new Date() }],
                                  }
                                : a
                            ),
                          },
                          'note.add',
                          target.ref
                        )
                      );
                    }}
                    onStartReview={(a) => {
                      decideApp(a.id, 'UNDER_REVIEW', 'Review started');
                      setRqTab('REVIEW');
                      setRqSel(a.id);
                      showToast('Review started.');
                    }}
                    onApprove={openApprove}
                    onAskInfo={(a) => setModal({ type: 'ask', app: a })}
                    onReject={(a) => setModal({ type: 'reject', app: a })}
                    onBackToReview={(a) => {
                      decideApp(a.id, 'UNDER_REVIEW', 'Back to review');
                      setRqTab('REVIEW');
                    }}
                    onReconsider={(a) => setModal({ type: 'reconsider', app: a })}
                  />
                )}

                {activeRoute === 'profiles' && (
                  <ProfilesView
                    state={state}
                    canDecide={can('decide')}
                    canAdmin={can('admin')}
                    onPublish={(c) => {
                      setState((prev) =>
                        pushAudit(
                          {
                            ...prev,
                            creators: prev.creators.map((item) =>
                              item.id === c.id
                                ? {
                                    ...item,
                                    status: 'PUBLISHED',
                                    publishedAt: new Date(),
                                    reviewed: { by: 'Neha', at: new Date() },
                                    hist: [
                                      ...item.hist,
                                      {
                                        t: 'Profile checked and published',
                                        at: new Date(),
                                        by: 'Neha',
                                      },
                                    ],
                                  }
                                : item
                            ),
                          },
                          'profile.publish',
                          c.slug
                        )
                      );
                      showToast('Published. The creator is notified.');
                    }}
                    onAcceptEdits={(c) => {
                      setState((prev) =>
                        pushAudit(
                          {
                            ...prev,
                            creators: prev.creators.map((item) =>
                              item.id === c.id
                                ? {
                                    ...item,
                                    edits: [],
                                    reviewed: { by: 'Neha', at: new Date() },
                                    hist: [
                                      ...item.hist,
                                      {
                                        t: `Edits accepted: ${item.edits.map((x) => x.f).join(', ')}`,
                                        at: new Date(),
                                        by: 'Neha',
                                      },
                                    ],
                                  }
                                : item
                            ),
                          },
                          'profile.edits_accepted',
                          c.slug
                        )
                      );
                      showToast('Edits accepted.');
                    }}
                    onRequestChanges={(c) => setModal({ type: 'changes', creator: c })}
                    onUnpublish={(c) => setModal({ type: 'unpublish', creator: c })}
                  />
                )}

                {activeRoute === 'creators' && (
                  <CreatorsView
                    creators={filteredCreators}
                    filter={crF}
                    query={crQ}
                    page={crPage}
                    canExport={can('export')}
                    onFilterChange={(f) => {
                      setCrF(f);
                      setCrPage(1);
                    }}
                    onQueryChange={(q) => {
                      setCrQ(q);
                      setCrPage(1);
                    }}
                    onPageChange={setCrPage}
                    onOpenCreator={(id) => {
                      setCrTab('overview');
                      setDrawer({ type: 'creator', id });
                    }}
                    onExportCsv={handleExportCsv}
                  />
                )}

                {activeRoute === 'leads' && (
                  <LeadsView
                    allLeads={state.leads}
                    now={now}
                    filter={leadFilter}
                    view={leadView}
                    onFilterChange={setLeadFilter}
                    onViewChange={setLeadView}
                    onOpenLead={(id) => setDrawer({ type: 'lead', id })}
                  />
                )}

                {activeRoute === 'safety' && (
                  <SafetyView
                    cases={state.cases}
                    now={now}
                    filter={safeF}
                    onFilterChange={setSafeF}
                    onNewCase={() => setModal({ type: 'new-case' })}
                    onOpenCase={(id) => setDrawer({ type: 'case', id })}
                  />
                )}

                {activeRoute === 'privacy' && (
                  <PrivacyView
                    privacy={state.privacy}
                    now={now}
                    onOpenPrivacy={(id) => setDrawer({ type: 'privacy', id })}
                  />
                )}

                {activeRoute === 'ops' && (
                  <OpsView
                    state={state}
                    onToggleSwitch={(key, checked) => {
                      setState((prev) =>
                        pushAudit(
                          { ...prev, set: { ...prev.set, [key]: checked } },
                          'settings.update',
                          key,
                          'Settings'
                        )
                      );
                      showToast('Saved.');
                    }}
                    onEmergencyPause={() => {
                      setModal({
                        type: 'confirm',
                        title: 'Pause everything?',
                        body: 'New applications and profile setup stop until someone resumes them. The landing page stays up and shows a short pause message.',
                        label: 'Pause everything',
                        then: () => {
                          setModal({
                            type: 'reauth',
                            then: () => {
                              setState((prev) =>
                                pushAudit(
                                  {
                                    ...prev,
                                    set: { ...prev.set, applications: false, onboarding: false },
                                  },
                                  'registration.pause',
                                  'ALL',
                                  'Settings'
                                )
                              );
                              showToast('Paused. The team has been alerted.');
                            },
                          });
                        },
                      });
                    }}
                    onSaveLimits={(limits, reason) => {
                      if (!reason.trim()) {
                        showToast('Add a reason for the change.');
                        return;
                      }
                      setState((prev) =>
                        pushAudit(
                          { ...prev, set: { ...prev.set, ...limits } },
                          'settings.update',
                          'admission limits',
                          'Settings'
                        )
                      );
                      showToast('Limits saved.');
                    }}
                    onReleaseBatch={() => {
                      setState((prev) =>
                        pushAudit(prev, 'queue.release', 'onboarding', 'Settings')
                      );
                      showToast('Nobody is waiting right now, so no one was released.');
                    }}
                  />
                )}

                {activeRoute === 'email' && (
                  <EmailView
                    mail={state.mail}
                    now={now}
                    tab={emTab}
                    filter={emF}
                    canAdmin={can('admin')}
                    onTabChange={setEmTab}
                    onFilterChange={setEmF}
                    onRetry={(id) => {
                      const target = state.mail.find((m) => m.id === id);
                      if (!target) return;
                      setState((prev) =>
                        pushAudit(
                          {
                            ...prev,
                            mail: prev.mail.map((m) =>
                              m.id === id
                                ? { ...m, status: 'SENT', att: m.att + 1, err: '' }
                                : m
                            ),
                          },
                          'email.retry',
                          target.tpl,
                          'Settings'
                        )
                      );
                      showToast('Retried. Delivered.');
                    }}
                    onPreviewTemplate={(tpl) => setModal({ type: 'tprev', tpl })}
                    onSendTestTemplate={(tpl) => {
                      setState((prev) => pushAudit(prev, 'email.test_send', tpl, 'Settings'));
                      showToast('Test email queued to neha@grovyn.example (sample).');
                    }}
                  />
                )}

                {activeRoute === 'audit' && (
                  <AuditView
                    audit={state.audit}
                    category={auC}
                    query={auQ}
                    onCategoryChange={setAuC}
                    onQueryChange={setAuQ}
                  />
                )}

                {activeRoute === 'insights' && <InsightsView state={state} now={now} />}

                {activeRoute === 'team' && (
                  <TeamView
                    state={state}
                    now={now}
                    onInvite={() => setModal({ type: 'invite' })}
                    onOpenSessions={(member) => setModal({ type: 'sessions', staffId: member.id })}
                  />
                )}

                {activeRoute === 'settings' && (
                  <SettingsView
                    state={state}
                    tab={setTab}
                    onTabChange={setSetTab}
                    onToggleCategory={(idx, active) => {
                      const label = state.cats[idx]?.label || '';
                      setState((prev) =>
                        pushAudit(
                          {
                            ...prev,
                            cats: prev.cats.map((c, i) => (i === idx ? { ...c, active } : c)),
                          },
                          'category.update',
                          label,
                          'Settings'
                        )
                      );
                      showToast('Saved.');
                    }}
                    onAddCategory={(raw) => {
                      const label = raw.trim();
                      if (label.length < 2) {
                        showToast('Enter a label.');
                        return;
                      }
                      setState((prev) =>
                        pushAudit(
                          { ...prev, cats: [...prev.cats, { label, active: true, subs: [] }] },
                          'category.create',
                          label,
                          'Settings'
                        )
                      );
                    }}
                    onToggleLocation={(idx, active) => {
                      const name = state.locs[idx]?.name || '';
                      setState((prev) =>
                        pushAudit(
                          {
                            ...prev,
                            locs: prev.locs.map((l, i) => (i === idx ? { ...l, active } : l)),
                          },
                          'location.update',
                          name,
                          'Settings'
                        )
                      );
                      showToast('Saved.');
                    }}
                    onRemoveRubric={(idx) => {
                      setState((prev) =>
                        pushAudit(
                          { ...prev, rubric: prev.rubric.filter((_, i) => i !== idx) },
                          'settings.update',
                          'review checklist',
                          'Settings'
                        )
                      );
                    }}
                    onAddRubric={(item) => {
                      setState((prev) =>
                        pushAudit(
                          { ...prev, rubric: [...prev.rubric, item] },
                          'settings.update',
                          'review checklist',
                          'Settings'
                        )
                      );
                    }}
                    onReasonChange={(key, val) => {
                      setState((prev) =>
                        pushAudit(
                          { ...prev, reasons: { ...prev.reasons, [key]: val } },
                          'settings.update',
                          'rejection template',
                          'Settings'
                        )
                      );
                      showToast('Template saved.');
                    }}
                    onInfoTemplateChange={(idx, val) => {
                      setState((prev) => ({
                        ...prev,
                        infoT: prev.infoT.map((x, i) => (i === idx ? val : x)),
                      }));
                      showToast('Template saved.');
                    }}
                    onGuidelinesChange={(val) => {
                      setState((prev) =>
                        pushAudit(
                          { ...prev, guidelines: val },
                          'settings.update',
                          'community guidelines',
                          'Settings'
                        )
                      );
                      showToast('Guidelines saved.');
                    }}
                    onToggleRule={(key, active) => {
                      setState((prev) =>
                        pushAudit(
                          { ...prev, set: { ...prev.set, [key]: active } },
                          'settings.update',
                          key,
                          'Settings'
                        )
                      );
                      showToast('Saved.');
                    }}
                    onCooldownChange={(days) => {
                      setState((prev) =>
                        pushAudit(
                          { ...prev, set: { ...prev.set, cooldown: days } },
                          'settings.update',
                          'reapply cooldown',
                          'Settings'
                        )
                      );
                      showToast('Saved.');
                    }}
                  />
                )}
              </>
            )}
          </main>
        </div>
      </div>

      {drawer && <div className="scrim drawer-scrim" onClick={() => setDrawer(null)} />}
      <aside
        className={`drawer${drawer ? ' open' : ''}`}
        aria-label="Record details"
        aria-hidden={!drawer}
      >
        {renderDrawer()}
      </aside>

      <ConsoleModals
        modal={modal}
        state={state}
        now={now}
        onClose={() => setModal(null)}
        onResendLink={(appId) => {
          const target = state.apps.find((a) => a.id === appId);
          if (target) {
            setState((prev) => pushAudit(prev, 'application.resend_claim', target.ref));
          }
          showToast('Confirmation link queued.');
        }}
        onConfirmApprove={(app, note) => {
          advanceNextApp(app.id);
          decideApp(app.id, 'APPROVED', 'Approved · approval email queued', note);
          showToast('Approved. Email queued.');
        }}
        onConfirmAsk={(app, message) => {
          advanceNextApp(app.id);
          decideApp(
            app.id,
            'INFO_REQUESTED',
            `Information requested: ${message.slice(0, 60)}${message.length > 60 ? '…' : ''}`,
            undefined,
            { q: message, a: '', at: new Date() }
          );
          showToast('Request sent. Email queued.');
        }}
        onConfirmReject={(app, reasonKey, _message, note, allowReapply) => {
          advanceNextApp(app.id);
          decideApp(
            app.id,
            'REJECTED',
            `Rejected · reason: ${W(reasonKey)}${allowReapply ? ' · can reapply' : ''}`,
            note
          );
          showToast('Rejected. Email queued.');
        }}
        onConfirmReconsider={(app, reason) => {
          setState((prev) =>
            pushAudit(
              {
                ...prev,
                apps: prev.apps.map((a) =>
                  a.id === app.id
                    ? {
                        ...a,
                        status: 'UNDER_REVIEW',
                        decided: null,
                        hist: [
                          ...a.hist,
                          { t: `Reopened for reconsideration: ${reason}`, at: new Date(), by: 'Neha' },
                        ],
                      }
                    : a
                ),
              },
              'application.reconsider',
              app.ref
            )
          );
          setRqTab('REVIEW');
          setRqSel(app.id);
          showToast('Reopened.');
        }}
        onConfirmChanges={(creator, msg) => {
          setState((prev) =>
            pushAudit(
              {
                ...prev,
                creators: prev.creators.map((c) =>
                  c.id === creator.id
                    ? {
                        ...c,
                        status: 'CHANGES_REQUESTED',
                        edits: [],
                        hist: [
                          ...c.hist,
                          { t: `Changes requested: ${msg}`, at: new Date(), by: 'Neha' },
                        ],
                      }
                    : c
                ),
              },
              'profile.request_changes',
              creator.slug
            )
          );
          showToast('Sent.');
        }}
        onConfirmUnpublish={(creator, reason) => {
          setState((prev) =>
            pushAudit(
              {
                ...prev,
                creators: prev.creators.map((c) =>
                  c.id === creator.id
                    ? {
                        ...c,
                        status: 'UNPUBLISHED',
                        edits: [],
                        hist: [...c.hist, { t: `Unpublished: ${reason}`, at: new Date(), by: 'Neha' }],
                      }
                    : c
                ),
              },
              'profile.unpublish',
              creator.slug
            )
          );
        }}
        onConfirmVerify={(creator, socialIndex, method) => {
          const so = creator.socials[socialIndex];
          setState((prev) =>
            pushAudit(
              {
                ...prev,
                creators: prev.creators.map((c) =>
                  c.id === creator.id
                    ? {
                        ...c,
                        socials: c.socials.map((s, idx) =>
                          idx === socialIndex
                            ? { ...s, ver: { m: method, by: 'Neha', at: new Date() } }
                            : s
                        ),
                        hist: [
                          ...c.hist,
                          {
                            t: `${so.p} ownership verified: ${method}`,
                            at: new Date(),
                            by: 'Neha',
                          },
                        ],
                      }
                    : c
                ),
              },
              'social.verification',
              creator.cid
            )
          );
        }}
        onProceedSuspend={(creator, reason) => {
          setModal({
            type: 'reauth',
            then: () => {
              setState((prev) =>
                pushAudit(
                  {
                    ...prev,
                    creators: prev.creators.map((c) =>
                      c.id === creator.id
                        ? {
                            ...c,
                            user: 'SUSPENDED',
                            hist: [...c.hist, { t: `Suspended: ${reason}`, at: new Date(), by: 'Neha' }],
                          }
                        : c
                    ),
                  },
                  'user.suspend',
                  creator.cid
                )
              );
            },
          });
        }}
        onConfirmNewCase={({ type, sev, subject, ev }) => {
          setState((prev) => {
            const n = prev.cases.length + 3;
            return pushAudit(
              {
                ...prev,
                cases: [
                  {
                    id: Date.now(),
                    ref: `TS-${String(n).padStart(4, '0')}`,
                    type,
                    sev,
                    subject,
                    reporter: 'Neha',
                    owner: 'Neha',
                    status: 'OPEN',
                    at: new Date(),
                    ev: ev ? [ev] : [],
                    notes: [],
                    decision: null,
                  },
                  ...prev.cases,
                ],
              },
              'safety.case_open',
              'new case'
            );
          });
        }}
        onRevokeSession={(staffId, idx) => {
          const sf = state.staff.find((s) => s.id === staffId);
          if (!sf) return;
          setState((prev) =>
            pushAudit(
              {
                ...prev,
                staff: prev.staff.map((s) =>
                  s.id === staffId
                    ? { ...s, sessions: s.sessions.filter((_, i) => i !== idx) }
                    : s
                ),
              },
              'auth.session_revoked',
              sf.name,
              'Auth'
            )
          );
          showToast('Session signed out.');
        }}
        onRevokeAllSessions={(staffId) => {
          const sf = state.staff.find((s) => s.id === staffId);
          if (!sf) return;
          setState((prev) =>
            pushAudit(
              {
                ...prev,
                staff: prev.staff.map((s) =>
                  s.id === staffId ? { ...s, sessions: s.sessions.filter((x) => x.cur) } : s
                ),
              },
              'auth.sessions_revoked',
              sf.name,
              'Auth'
            )
          );
          showToast('Signed out everywhere.');
        }}
        onProceedInvite={(name, email, roles) => {
          setModal({
            type: 'reauth',
            then: () => {
              setState((prev) =>
                pushAudit(
                  {
                    ...prev,
                    staff: [
                      ...prev.staff,
                      {
                        id: Date.now(),
                        name,
                        email,
                        roles,
                        mfa: false,
                        last: null,
                        status: 'ACTIVE',
                        sessions: [],
                      },
                    ],
                  },
                  'staff.invite',
                  email,
                  'Team'
                )
              );
              showToast('Invite sent.');
            },
          });
        }}
      />

      <CommandPalette
        open={cmdOpen}
        query={cmdQuery}
        items={cmdItems}
        activeIndex={cmdIdx}
        onQueryChange={(q) => {
          setCmdQuery(q);
          setCmdIdx(0);
        }}
        onActiveChange={setCmdIdx}
        onSelect={(item) => {
          setCmdOpen(false);
          item.run();
        }}
        onClose={() => setCmdOpen(false)}
      />

      <div className={`toast${toastVisible ? ' on' : ''}`} role="status" aria-live="polite">
        {toastMsg}
      </div>
    </>
  );
}
