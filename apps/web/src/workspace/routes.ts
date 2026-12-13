import type { IconName } from '@grovyn/ui';
import type { WorkspaceModel } from '@grovyn/contracts';

/** Legacy navigation object `R` (WS L538–556). Order matters: it is the sidebar order. */
export const WS_ROUTES: {
  key: string;
  t: string;
  i: IconName;
  g: 'Work' | 'Network' | 'Presence' | 'Account';
  soon?: boolean;
  n?: (m: WorkspaceModel) => number;
}[] = [
  { key: 'today', t: 'Today', i: 'home', g: 'Work', n: (m) => m.dueCount() },
  { key: 'deals', t: 'Deals', i: 'deal', g: 'Work', n: (m) => m.newEnquiries().length },
  { key: 'brands', t: 'Brands', i: 'store', g: 'Work' },
  { key: 'collabs', t: 'Collaborations', i: 'brief', g: 'Work' },
  { key: 'planner', t: 'Content planner', i: 'cal', g: 'Work' },
  { key: 'opps', t: 'Opportunities', i: 'spark', g: 'Work', soon: true },
  { key: 'money', t: 'Money', i: 'wallet', g: 'Work' },
  { key: 'automations', t: 'Instagram automations', i: 'auto', g: 'Work', soon: true },
  { key: 'discover', t: 'Discover creators', i: 'search', g: 'Network' },
  { key: 'network', t: 'My network', i: 'users', g: 'Network', n: (m) => m.S.conn.incoming.length },
  { key: 'requests', t: 'Collaboration requests', i: 'hand', g: 'Network', n: (m) => m.pendingCollabIn() },
  { key: 'profile', t: 'My profile', i: 'user', g: 'Presence' },
  { key: 'portfolio', t: 'Portfolio', i: 'grid', g: 'Presence' },
  { key: 'kit', t: 'Media kit', i: 'print', g: 'Presence' },
  { key: 'insights', t: 'Insights', i: 'chart', g: 'Presence' },
  {
    key: 'notifications',
    t: 'Notifications',
    i: 'bell',
    g: 'Account',
    n: (m) => m.S.notif.filter((n) => !n.read).length,
  },
  { key: 'settings', t: 'Settings', i: 'cog', g: 'Account' },
];
export const routeMeta = (key: string) => WS_ROUTES.find((r) => r.key === key);
