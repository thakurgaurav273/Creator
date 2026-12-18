// The operations console shell (legacy admin, ADR-010 §4): sign-in gate, navigation by the staff member's real
// permissions, nav badges from the overview counts, the command palette on GET /admin/search, and the drawer,
// modal and toast hosts. Each view loads its own data from the API (P8b).
import { useCallback, useEffect, useMemo, useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { AdminSearchResults, StaffMe } from '@grovyn/api-client';
import type { PermKey, RouteKey } from './types';
import { Icon, type IconName } from './components/Icon';
import { CommandPalette, PageHead, type CommandItem } from './components/Primitives';
import { PrivacyDrawerContent } from './components/PrivacyDrawer';
import { CaseDrawerContent } from './components/CaseDrawer';
import { LeadDrawerContent } from './components/LeadDrawer';
import { CreatorDrawerContent } from './components/CreatorDrawer';
import { client, keys, useApi, useQueryClient } from './api';
import { AuthGate } from './auth';
import { ConsoleProvider, useConsole } from './console';
import { OverviewView } from './views/OverviewView';
import { ReviewQueueView } from './views/ReviewQueueView';
import { ProfilesView } from './views/ProfilesView';
import { CreatorsView } from './views/CreatorsView';
import { InboxView } from './views/InboxView';
import { OpportunitiesView } from './views/OpportunitiesView';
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
  hot?: boolean;
}

const ROUTES: Record<RouteKey, RouteMeta> = {
  overview: {
    t: 'Overview',
    i: 'home',
    g: 'Operate',
    p: 'view',
    d: 'What needs attention, and how the network is growing.',
  },
  review: { t: 'Review queue', i: 'inbox', g: 'Operate', p: 'review', hot: true, d: 'Creator applications, oldest first.' },
  profiles: {
    t: 'Profile checks',
    i: 'eye',
    g: 'Operate',
    p: 'review',
    d: 'Profiles waiting to go public, and edits made after publishing.',
  },
  creators: {
    t: 'Creators',
    i: 'users',
    g: 'Operate',
    p: 'review',
    d: 'Every approved creator, their profile, ownership checks and history.',
  },
  leads: {
    t: 'Brand enquiries',
    i: 'brief',
    g: 'Operate',
    p: 'leads',
    hot: true,
    d: 'Leads from brands and agencies, from first contact to conversion.',
  },
  opportunities: {
    t: 'Opportunities',
    i: 'brief',
    g: 'Operate',
    p: 'admin',
    d: 'Brand opportunities and the creators who applied.',
  },
  inbox: {
    t: 'Creator inbox',
    i: 'inbox',
    g: 'Operate',
    p: 'review',
    d: 'Feedback, setup-call requests and sign-ups from creators.',
  },
  safety: {
    t: 'Trust and safety',
    i: 'flag',
    g: 'Trust',
    p: 'safety',
    d: 'Reports, investigations, decisions and appeals.',
  },
  privacy: { t: 'Privacy requests', i: 'shield', g: 'Trust', p: 'privacy', d: 'Access, correction and erasure requests.' },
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
    d: 'Transactional email delivery, templates and failures.',
  },
  audit: { t: 'Audit log', i: 'list', g: 'Platform', p: 'admin', d: 'Append-only record of sensitive actions.' },
  insights: { t: 'Network insights', i: 'chart', g: 'Insights', p: 'admin', d: 'Creator supply, brand demand and coverage.' },
  team: { t: 'Team and roles', i: 'lock', g: 'Admin', p: 'super', d: 'Staff accounts, roles, sessions and sign-in history.' },
  settings: {
    t: 'Settings',
    i: 'cog',
    g: 'Admin',
    p: 'admin',
    d: 'Categories, locations, review rules, templates and retention.',
  },
};
const ROUTE_KEYS = Object.keys(ROUTES) as RouteKey[];

const VIEWS: Record<RouteKey, () => React.JSX.Element> = {
  overview: OverviewView,
  review: ReviewQueueView,
  profiles: ProfilesView,
  creators: CreatorsView,
  leads: LeadsView,
  opportunities: OpportunitiesView,
  inbox: InboxView,
  safety: SafetyView,
  privacy: PrivacyView,
  ops: OpsView,
  email: EmailView,
  audit: AuditView,
  insights: InsightsView,
  team: TeamView,
  settings: SettingsView,
};

/** #route or #route?key=value (the review queue selection, for example). */
function parseHash(): { route: RouteKey; query: URLSearchParams } {
  const raw = window.location.hash.slice(1);
  const [path = '', q = ''] = raw.split('?');
  const route = (path in ROUTES ? path : 'overview') as RouteKey;
  return { route, query: new URLSearchParams(q) };
}

const queryClient = new QueryClient({
  defaultOptions: { queries: { refetchOnWindowFocus: true, staleTime: 10_000, retry: 1 } },
});

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthGate>{(me) => <Console me={me} />}</AuthGate>
    </QueryClientProvider>
  );
}

/** The current route's query (for example #review?sel=<id>), for the views. */
export function useRouteQuery(): URLSearchParams {
  const [q, setQ] = useState(() => parseHash().query);
  useEffect(() => {
    const on = () => setQ(parseHash().query);
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return q;
}

function Console({ me }: { me: StaffMe }) {
  const [route, setRoute] = useState<RouteKey>(() => parseHash().route);
  useEffect(() => {
    const on = () => setRoute(parseHash().route);
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  const go = useCallback((next: RouteKey, query?: Record<string, string>) => {
    const q = query ? '?' + new URLSearchParams(query).toString() : '';
    window.location.hash = next + q;
  }, []);
  return (
    <ConsoleProvider me={me} go={go}>
      {(host) => <Layout route={route} modal={host.modal} toastMsg={host.toastMsg} toastOn={host.toastOn} />}
    </ConsoleProvider>
  );
}

const SEARCH_KIND: Record<AdminSearchResults['items'][number]['kind'], string> = {
  APPLICATION: 'Application',
  CREATOR: 'Creator',
  ENQUIRY: 'Enquiry',
  CASE: 'Safety case',
};

function Layout({
  route,
  modal,
  toastMsg,
  toastOn,
}: {
  route: RouteKey;
  modal: React.ReactNode;
  toastMsg: string;
  toastOn: boolean;
}) {
  const c = useConsole();
  const qc = useQueryClient();
  const [navOpen, setNavOpen] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [cmdQuery, setCmdQuery] = useState('');
  const [cmdTerm, setCmdTerm] = useState('');
  const [cmdIdx, setCmdIdx] = useState(0);
  const allowed = useCallback((k: RouteKey) => c.can(ROUTES[k].p), [c]);
  const active: RouteKey = allowed(route) ? route : 'overview';
  const meta = ROUTES[active];
  const overview = useApi(keys.of('getAdminOverview', 'badges'), () => client.getAdminOverview({}), {
    enabled: c.can('view'),
    refetchInterval: 60_000,
  });
  const o = overview.data;
  const attention = (key: string) => o?.attention.find((a) => a.key === key)?.count ?? 0;
  const badge: Partial<Record<RouteKey, number>> = o
    ? {
        review: o.backlog.newApplications,
        profiles: o.backlog.profilesToCheck,
        leads: attention('unowned_enquiries'),
        safety: attention('high_cases'),
        privacy: attention('privacy_open'),
        email: attention('email_problems'),
      }
    : {};

  useEffect(() => {
    document.title = meta.t + ' · Grovyn console';
    setNavOpen(false);
  }, [meta.t]);

  const openSearch = () => {
    setCmdQuery('');
    setCmdTerm('');
    setCmdIdx(0);
    setCmdOpen(true);
  };
  // Ctrl/Cmd+K opens search; Escape closes the drawer.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        openSearch();
      } else if (e.key === 'Escape' && c.drawer && !modal) c.closeDrawer();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [c, modal]);

  useEffect(() => {
    const t = window.setTimeout(() => setCmdTerm(cmdQuery.trim()), 200);
    return () => window.clearTimeout(t);
  }, [cmdQuery]);
  const search = useApi(keys.of('searchAdmin', cmdTerm), () => client.searchAdmin({ query: { q: cmdTerm } }), {
    enabled: cmdOpen && cmdTerm.length >= 2,
  });
  const cmdItems = useMemo<CommandItem[]>(() => {
    const term = cmdQuery.trim().toLowerCase();
    const pages: CommandItem[] = ROUTE_KEYS.filter(allowed)
      .filter((k) => !term || ROUTES[k].t.toLowerCase().includes(term))
      .map((k) => ({ kind: 'Page', label: ROUTES[k].t, run: () => c.go(k) }));
    const found: CommandItem[] = (search.data?.items ?? []).map((it) => ({
      kind: SEARCH_KIND[it.kind],
      label: it.subtitle ? `${it.title} · ${it.subtitle}` : it.title,
      run: () => {
        const [r, id] = it.route.split('/');
        if (r === 'review' && id) c.go('review', { sel: id });
        else if (r === 'creators' && id) {
          c.go('creators');
          c.openDrawer({ type: 'creator', id });
        } else if (r === 'leads' && id) {
          c.go('leads');
          c.openDrawer({ type: 'lead', id });
        } else if (r === 'safety' && id) {
          c.go('safety');
          c.openDrawer({ type: 'case', id });
        } else if (r && r in ROUTES) c.go(r as RouteKey);
      },
    }));
    return [...found, ...pages];
  }, [search.data, cmdQuery, c, allowed]);

  const navGroups: Record<string, RouteKey[]> = {};
  ROUTE_KEYS.filter(allowed).forEach((k) => (navGroups[ROUTES[k].g] = navGroups[ROUTES[k].g] ?? []).push(k));
  const View = VIEWS[active];

  const signOut = async () => {
    try {
      await client.staffLogout({});
    } finally {
      qc.clear();
      window.location.hash = '#overview';
      window.location.reload();
    }
  };

  const renderDrawer = () => {
    const d = c.drawer;
    if (!d) return null;
    if (d.type === 'creator') return <CreatorDrawerContent key={d.id} id={d.id} />;
    if (d.type === 'lead') return <LeadDrawerContent key={d.id} id={d.id} />;
    if (d.type === 'case') return <CaseDrawerContent key={d.id} id={d.id} />;
    return <PrivacyDrawerContent key={d.id} id={d.id} />;
  };

  return (
    <>
      <div className="app">
        <aside className={`side${navOpen ? ' open' : ''}`} aria-label="Console navigation">
          <div className="logo">
            GROVYN<span>✱</span>
          </div>
          <div className="env">Operations console</div>
          {Object.keys(navGroups).map((group) => (
            <div key={group}>
              <h6>{group}</h6>
              {navGroups[group]!.map((k) => {
                const r = ROUTES[k];
                const count = badge[k] ?? 0;
                return (
                  <a
                    key={k}
                    href={`#${k}`}
                    aria-current={k === active ? 'page' : undefined}
                    onClick={(e) => {
                      e.preventDefault();
                      c.closeDrawer();
                      c.go(k);
                    }}
                  >
                    <Icon name={r.i} />
                    {r.t}
                    {count > 0 ? <span className={`cnt${r.hot ? ' hot' : ''}`}>{count}</span> : null}
                  </a>
                );
              })}
            </div>
          ))}
          <div className="side-foot">
            Signed in as {c.me.name} · {c.me.mfaEnabled ? 'MFA on' : 'MFA off'}
            <br />
            Idle sessions end after {c.me.idleTimeoutMinutes} minutes
            <br />
            <span className="kbd">Ctrl</span> <span className="kbd">K</span> search
            <br />
            <button className="btn sm mt" type="button" onClick={() => void signOut()}>
              Sign out
            </button>
          </div>
        </aside>

        {navOpen && <div className="scrim" onClick={() => setNavOpen(false)} />}

        <div className="main">
          <header className="top">
            <button className="ib only-m" type="button" onClick={() => setNavOpen(true)} aria-label="Open menu">
              <Icon name="menu" size={18} />
            </button>
            <div className="crumb">
              Console / <b>{meta.t}</b>
            </div>
            <button className="ib only-s" type="button" onClick={openSearch} aria-label="Search everything">
              <Icon name="search" size={16} />
            </button>
            <button className="btn only-w" type="button" onClick={openSearch}>
              <Icon name="search" size={14} />
              Search <span className="kbd">Ctrl K</span>
            </button>
          </header>
          <main className="view" tabIndex={-1}>
            <PageHead title={meta.t} desc={meta.d} />
            <View key={active} />
          </main>
        </div>
      </div>

      {c.drawer && <div className="scrim drawer-scrim" onClick={c.closeDrawer} />}
      <aside className={`drawer${c.drawer ? ' open' : ''}`} aria-label="Record details" aria-hidden={!c.drawer}>
        {renderDrawer()}
      </aside>

      {modal}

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

      <div className={`toast${toastOn ? ' on' : ''}`} role="status" aria-live="polite">
        {toastMsg}
      </div>
    </>
  );
}
