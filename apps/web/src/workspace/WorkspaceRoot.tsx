import { useEffect } from 'react';
import { Navigate, useLocation, useNavigate, useParams } from 'react-router';
import { useStyleSheet } from '@grovyn/ui';
import css from '../styles/workspace.css?inline';
import { client, errorMessage, keys, useApi } from '../api';
import { WorkspaceProvider } from './context';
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

/** The clock for "today" in the UI: the page's load time, like the legacy pages. Due dates come from the server. */
const BOOT = new Date();

export function WorkspaceRoot() {
  useStyleSheet('workspace', css);
  const { route = '' } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const session = useApi(keys.session, () => client.getSession({}), { retry: false });
  const signedIn = !!session.data?.authenticated;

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
  if (session.isPending) return null;
  if (session.isError)
    return (
      <NotConnected title="We couldn't reach Grovyn." body={errorMessage(session.error) + ' Then reload the page.'} />
    );
  if (!signedIn) return <Navigate to={'/login?next=' + encodeURIComponent('/app/' + route)} replace />;
  return <Loaded route={routeMeta(route) ? route : 'today'} />;
}

function Loaded({ route }: { route: string }) {
  const me = useApi(keys.me, () => client.getMe({}), { retry: false });
  const profile = useApi(keys.of('getMyProfile'), () => client.getMyProfile({}), { retry: false });
  if (me.isPending || profile.isPending) return null;
  if (me.isError || profile.isError || !me.data || !profile.data)
    return (
      <NotConnected
        title="We couldn't load your workspace."
        body={errorMessage(me.error ?? profile.error) + ' Then reload the page.'}
      />
    );
  const View = VIEWS[route] ?? TodayView;
  return (
    <WorkspaceProvider me={me.data} profile={profile.data} now={BOOT} route={route}>
      <Shell view={<View />} />
    </WorkspaceProvider>
  );
}
