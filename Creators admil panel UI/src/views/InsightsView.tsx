import type { ConsoleState } from '../types';
import { H } from '../utils/helpers';
import { Badge, DataTable, HBar } from '../components/Primitives';

export function InsightsView({ state, now }: { state: ConsoleState; now: Date }) {
  const bc: Record<string, number> = {};
  const bd: Record<string, number> = {};
  const ap: Record<string, number> = {};
  const tot: Record<string, number> = {};

  state.creators
    .filter((c) => c.status === 'PUBLISHED')
    .forEach((c) => {
      bc[c.cat] = (bc[c.cat] || 0) + 1;
    });
  state.leads.forEach((l) => {
    bd[l.cat] = (bd[l.cat] || 0) + 1;
  });
  state.apps.forEach((a) => {
    if (a.status === 'APPROVED' || a.status === 'REJECTED') {
      tot[a.cat] = (tot[a.cat] || 0) + 1;
      if (a.status === 'APPROVED') ap[a.cat] = (ap[a.cat] || 0) + 1;
    }
  });

  const keys = Object.keys({ ...bc, ...bd }).sort((x, y) => (bd[y] || 0) - (bd[x] || 0));

  const bk: [string, number][] = [
    ['Under 24 hours', 0],
    ['24 to 48 hours', 0],
    ['Over 48 hours', 0],
  ];
  state.apps
    .filter((a) => a.status === 'SUBMITTED')
    .forEach((a) => {
      const h = (now.getTime() - a.at.getTime()) / H;
      bk[h < 24 ? 0 : h < 48 ? 1 : 2][1]++;
    });

  return (
    <div className="stack">
      <section className="card flush">
        <div className="ch">
          <h2>Supply and demand by category</h2>
          <span className="xs mut">All time · sample data</span>
        </div>
        <DataTable
          headers={['Category', '#Published creators', '#Brand enquiries', '#Approval rate', '']}
          rows={keys.map((k) => ({
            key: k,
            cells: [
              k,
              bc[k] || 0,
              bd[k] || 0,
              tot[k] ? `${Math.round(((ap[k] || 0) / tot[k]) * 100)}%` : '–',
              (bd[k] || 0) > (bc[k] || 0) ? <Badge text="Recruit here" cls="wn" /> : '',
            ],
          }))}
        />
      </section>

      <div className="g2">
        <section className="card">
          <h2>Review backlog age</h2>
          <HBar rows={bk} max={Math.max(1, bk[0][1], bk[1][1], bk[2][1])} />
        </section>

        <section className="card">
          <h2>What this will answer</h2>
          <ul className="list sm">
            <li>Which categories have brand demand but too few creators</li>
            <li>Which cities have the largest creator gaps</li>
            <li>Where approval rates suggest unclear guidelines</li>
            <li>How fast the team reviews, publishes and responds</li>
          </ul>
          <p className="xs mut">Creators are never ranked by follower count here.</p>
        </section>
      </div>
    </div>
  );
}
