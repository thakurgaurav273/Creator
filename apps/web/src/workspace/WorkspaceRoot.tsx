import { useEffect, useState } from 'react';
import { Navigate, useLocation, useNavigate, useParams } from 'react-router';
import { useStyleSheet } from '@grovyn/ui';
import css from '../styles/workspace.css?inline';
import { BOOT_TIME, DEMO_MODE } from '../config';
import type { WorkspaceSource } from './data/actions';
import { useWorkspaceData, WorkspaceProvider } from './context';
import { routeMeta } from './routes';
import { Shell } from './Shell';
import { TodayView } from './views/Today';
import { DealsView } from './views/Deals';
import { AutomationsView, BrandsView, CollabsView, OppsView, PlannerView } from './views/WorkViews';
import { MoneyView } from './views/Money';
import { DiscoverView, NetworkView, RequestsView } from './views/NetworkViews';
import { ProfileView } from './views/Profile';
import { InsightsView, KitView, NotificationsView, PortfolioView } from './views/PresenceViews';
import { SettingsView } from './views/Settings';
import { NotConnected } from '../shared/NotConnected';

function useWorkspaceSource(): WorkspaceSource | null | undefined {
  const [source, setSource] = useState<WorkspaceSource | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    // import.meta.env.DEV is inlined here (not only in config.ts) so the bundler drops the demo chunk in builds.
    if (import.meta.env.DEV && DEMO_MODE) {
      void import('../demo/workspaceAdapter').then((m) => {
        if (alive) setSource(m.createDemoWorkspaceSource(BOOT_TIME));
      });
    } else setSource(null);
    return () => {
      alive = false;
    };
  }, []);
  return source;
}

const VIEWS: Record<string, () => React.JSX.Element> = {
  today: TodayView,
  deals: DealsView,
  brands: BrandsView,
  collabs: CollabsView,
  planner: PlannerView,
  opps: OppsView,
  money: MoneyView,
  automations: AutomationsView,
  discover: DiscoverView,
  network: NetworkView,
  requests: RequestsView,
  profile: ProfileView,
  portfolio: PortfolioView,
  kit: KitView,
  insights: InsightsView,
  notifications: NotificationsView,
  settings: SettingsView,
};

export function WorkspaceRoot() {
  useStyleSheet('workspace', css);
  const { route = '' } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const source = useWorkspaceSource();

  // Legacy hash links (#deals) keep working: /app#deals → /app/deals.
  useEffect(() => {
    const h = location.hash.slice(1);
    if (h && routeMeta(h)) navigate('/app/' + h, { replace: true });
  }, [location.hash, navigate]);

  // Print mode classes (legacy body.pk / body.pi) are removed after printing.
  useEffect(() => {
    const off = () => document.body.classList.remove('pk', 'pi');
    window.addEventListener('afterprint', off);
    return () => window.removeEventListener('afterprint', off);
  }, []);

  if (!routeMeta(route) && !location.hash) return <Navigate to="/app/today" replace />;
  if (source === undefined) return null;
  if (source === null)
    return (
      <NotConnected
        title="Your workspace isn't connected yet."
        body="The Grovyn API is being built. Until it is live, nothing can be shown or saved here."
      />
    );
  return <Loaded source={source} route={routeMeta(route) ? route : 'today'} />;
}

function Loaded({ source, route }: { source: WorkspaceSource; route: string }) {
  const q = useWorkspaceData(source);
  if (q.isPending) return null;
  if (q.isError || !q.data)
    return <NotConnected title="We couldn't load your workspace." body="Check your connection and reload the page." />;
  const View = VIEWS[route] ?? TodayView;
  return (
    <WorkspaceProvider source={source} data={q.data} now={BOOT_TIME} route={route}>
      <Shell view={<View />} />
    </WorkspaceProvider>
  );
}
