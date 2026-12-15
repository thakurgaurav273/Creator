// Network insights on GET /admin/insights: supply and demand by category, and the age of the review backlog.
// Counted by the server; creators are never ranked by follower count.
import { Badge, DataTable, EmptyState, HBar } from '../components/Primitives';
import { client, errorMessage, keys, useApi } from '../api';

export function InsightsView() {
  const q = useApi(keys.of('getAdminInsights'), () => client.getAdminInsights({}));
  if (q.isPending) return <p className="sm mut">Loading…</p>;
  if (!q.data) return <EmptyState title="We couldn't load the insights." sub={errorMessage(q.error)} />;
  const { supplyDemand, backlogAge: b } = q.data;
  const bk: [string, number][] = [
    ['Under 24 hours', b.under24h],
    ['24 to 48 hours', b.from24to48h],
    ['Over 48 hours', b.over48h],
  ];
  return (
    <div className="stack">
      <section className="card flush">
        <div className="ch">
          <h2>Supply and demand by category</h2>
          <span className="xs mut">All time</span>
        </div>
        <DataTable
          headers={['Category', '#Published creators', '#Brand enquiries', '#Approval rate', '']}
          rows={supplyDemand.map((r) => ({
            key: r.category,
            cells: [
              r.category,
              r.publishedCreators,
              r.enquiries,
              r.approvalRate == null ? '–' : `${Math.round(r.approvalRate * 100)}%`,
              r.recruitHere ? <Badge key="b" text="Recruit here" cls="wn" /> : '',
            ],
          }))}
        />
      </section>

      <div className="g2">
        <section className="card">
          <h2>Review backlog age</h2>
          <HBar rows={bk} max={Math.max(1, ...bk.map((x) => x[1]))} />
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
