import type { ConsoleState, RangeKey, RouteKey } from '../types';
import { H, RANGE, sinceDate } from '../utils/helpers';
import { Icon } from '../components/Icon';
import { Badge, DataTable, EmptyState, HBar, SegControl } from '../components/Primitives';

function KpiCard({
  label,
  value,
  href,
  sub,
  def,
  onGo,
}: {
  label: string;
  value: string | number;
  href: RouteKey;
  sub: string;
  def: string;
  onGo: (r: RouteKey) => void;
}) {
  return (
    <a
      className="card kpi"
      href={`#${href}`}
      onClick={(e) => {
        e.preventDefault();
        onGo(href);
      }}
    >
      <span className="l">
        <span>{label}</span>
        <span className="def" title={def} aria-label={`Definition: ${def}`}>
          <Icon name="info" size={13} />
        </span>
      </span>
      <b>{value}</b>
      <span className="s">{sub}</span>
    </a>
  );
}

export function OverviewView({
  state,
  now,
  range,
  onRangeChange,
  onGo,
}: {
  state: ConsoleState;
  now: Date;
  range: RangeKey;
  onRangeChange: (r: RangeKey) => void;
  onGo: (r: RouteKey) => void;
}) {
  const s0 = sinceDate(range, now);
  const rl = RANGE[range][0];
  const A = state.apps;
  const cnt = (s: string) => A.filter((a) => a.status === s).length;

  const rec = A.filter((a) => a.at >= s0);
  const dec = A.filter((a) => a.decided && a.decided >= s0);
  const hrs = dec
    .map((a) => ((a.decided as Date).getTime() - a.at.getTime()) / H)
    .sort((x, y) => x - y);
  const med = hrs.length ? Math.round(hrs[Math.floor(hrs.length / 2)]) : null;
  const avg = hrs.length ? Math.round(hrs.reduce((x, y) => x + y, 0) / hrs.length) : null;

  const C = state.creators;
  const L = state.leads;
  const lr = L.filter((l) => l.at >= s0);
  const od = L.filter(
    (l) =>
      l.follow &&
      l.follow < now &&
      l.follow.toDateString() !== now.toDateString() &&
      !['CONVERTED', 'CLOSED', 'NOT_QUALIFIED'].includes(l.status)
  );

  const reviewed = rec.filter((a) => a.status !== 'SUBMITTED');
  const appr = rec.filter((a) => a.status === 'APPROVED');
  const pubd = appr.filter((a) => {
    const c = C.find((x) => x.appId === a.id);
    return c && c.status === 'PUBLISHED';
  });

  const LS = ['NEW', 'REVIEWING', 'CONTACTED', 'QUALIFIED', 'IN_DISCUSSION', 'CONVERTED'];
  const reach = (s: string) => lr.filter((l) => LS.indexOf(l.status) >= LS.indexOf(s)).length;

  const old = A.filter((a) => a.status === 'SUBMITTED' && now.getTime() - a.at.getTime() > 48 * H);
  const failed = state.mail.filter((m) => ['FAILED', 'BOUNCED', 'COMPLAINED'].includes(m.status));

  const att: [string, RouteKey, number, 'bd' | 'wn'][] = (
    [
      [`${old.length} applications waiting more than 48 hours`, 'review', old.length, 'bd'],
      [
        `${C.filter((c) => c.status === 'IN_REVIEW' || c.edits.length > 0).length} profiles waiting for a check`,
        'profiles',
        C.filter((c) => c.status === 'IN_REVIEW' || c.edits.length > 0).length,
        'wn',
      ],
      [`${od.length} brand follow-ups overdue`, 'leads', od.length, 'bd'],
      [
        `${L.filter((l) => l.status === 'NEW' && !l.owner).length} new enquiries with no owner`,
        'leads',
        L.filter((l) => l.status === 'NEW' && !l.owner).length,
        'wn',
      ],
      [
        `${state.cases.filter((c) => c.status === 'OPEN' && c.sev === 'HIGH').length} high-severity safety cases open`,
        'safety',
        state.cases.filter((c) => c.status === 'OPEN' && c.sev === 'HIGH').length,
        'bd',
      ],
      [`${failed.length} emails failed, bounced or were reported`, 'email', failed.length, 'wn'],
      [
        `${state.privacy.filter((p) => p.status !== 'COMPLETED').length} privacy requests open`,
        'privacy',
        state.privacy.filter((p) => p.status !== 'COMPLETED').length,
        'wn',
      ],
    ] as [string, RouteKey, number, 'bd' | 'wn'][]
  ).filter((x) => x[2] > 0);

  const bc: Record<string, number> = {};
  const bd: Record<string, number> = {};
  C.filter((c) => c.status === 'PUBLISHED').forEach((c) => {
    bc[c.cat] = (bc[c.cat] || 0) + 1;
  });
  lr.forEach((l) => {
    bd[l.cat] = (bd[l.cat] || 0) + 1;
  });
  const cov = Object.keys({ ...bc, ...bd })
    .map((k): [string, number, number] => [k, bc[k] || 0, bd[k] || 0])
    .sort((x, y) => y[2] - x[2] || y[1] - x[1])
    .slice(0, 7);

  const city: Record<string, number> = {};
  C.filter((c) => c.status === 'PUBLISHED').forEach((c) => {
    city[c.city] = (city[c.city] || 0) + 1;
  });
  const cr: [string, number][] = Object.keys(city)
    .map((k): [string, number] => [k, city[k]])
    .sort((x, y) => y[1] - x[1]);

  return (
    <>
      <div className="row btw" style={{ margin: '-6px 0 16px' }}>
        <SegControl
          value={range}
          options={[
            ['today', 'Today'],
            ['7', '7 days'],
            ['30', '30 days'],
            ['all', 'All time'],
          ]}
          onChange={onRangeChange}
        />
        <span className="xs mut">
          Period figures use the selected range. Backlog figures are right now.
        </span>
      </div>

      <div className="stack">
        <div>
          <h4 style={{ marginTop: 0 }}>Activity · {rl}</h4>
          <div className="kpis">
            <KpiCard
              label="Applications received"
              value={rec.length}
              href="review"
              sub="In this period"
              def="Applications whose submitted time falls in the selected period."
              onGo={onGo}
            />
            <KpiCard
              label="Decisions made"
              value={dec.length}
              href="review"
              sub="Approved or rejected"
              def="Applications approved or rejected in the selected period."
              onGo={onGo}
            />
            <KpiCard
              label="Median time to decision"
              value={med == null ? '–' : `${med}h`}
              href="review"
              sub={avg == null ? 'No decisions' : `Average ${avg}h`}
              def="From submission to approval or rejection, for decisions made in the period."
              onGo={onGo}
            />
            <KpiCard
              label="Enquiries received"
              value={lr.length}
              href="leads"
              sub="In this period"
              def="Brand enquiries whose received time falls in the period."
              onGo={onGo}
            />
          </div>
        </div>

        <div>
          <h4>Backlog · right now</h4>
          <div className="kpis">
            <KpiCard
              label="New applications"
              value={cnt('SUBMITTED')}
              href="review"
              sub="Not yet opened"
              def="Applications in Submitted status now."
              onGo={onGo}
            />
            <KpiCard
              label="Under review"
              value={cnt('UNDER_REVIEW')}
              href="review"
              sub="Assigned to a reviewer"
              def="Applications in Under review status now."
              onGo={onGo}
            />
            <KpiCard
              label="Awaiting creator info"
              value={cnt('INFO_REQUESTED')}
              href="review"
              sub="Waiting on applicants"
              def="Applications in Info requested status now."
              onGo={onGo}
            />
            <KpiCard
              label="Profile setup pending"
              value={C.filter((c) => c.status === 'DRAFT').length}
              href="creators"
              sub="Approved, profile not submitted"
              def="Approved creators whose profile is still a draft."
              onGo={onGo}
            />
            <KpiCard
              label="Profiles to check"
              value={C.filter((c) => c.status === 'IN_REVIEW' || c.edits.length > 0).length}
              href="profiles"
              sub="New or edited"
              def="Profiles in review plus published profiles edited since their last check."
              onGo={onGo}
            />
            <KpiCard
              label="Published profiles"
              value={C.filter((c) => c.status === 'PUBLISHED').length}
              href="creators"
              sub="Visible to the public"
              def="Profiles in Published status with an active account."
              onGo={onGo}
            />
            <KpiCard
              label="Suspended"
              value={C.filter((c) => c.user === 'SUSPENDED').length}
              href="creators"
              sub="Accounts"
              def="Creator accounts in Suspended state now."
              onGo={onGo}
            />
            <KpiCard
              label="Overdue follow-ups"
              value={od.length}
              href="leads"
              sub="Brand enquiries"
              def="Open enquiries whose follow-up date is before today."
              onGo={onGo}
            />
          </div>
        </div>

        <div className="g2">
          <section className="card">
            <h2>Needs attention</h2>
            {att.length ? (
              <ul className="list">
                {att.map((x) => (
                  <li key={x[0]}>
                    <Badge text={x[3] === 'bd' ? 'Urgent' : 'Soon'} cls={x[3]} />
                    <span className="grow sm">{x[0]}</span>
                    <a
                      className="btn sm"
                      href={`#${x[1]}`}
                      onClick={(e) => {
                        e.preventDefault();
                        onGo(x[1]);
                      }}
                    >
                      Open
                    </a>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState title="Nothing needs attention." />
            )}
          </section>

          <section className="card">
            <h2>Funnels · {rl}</h2>
            <p className="xs mut">Cohort: applications received in this period</p>
            <HBar
              rows={[
                ['Received', rec.length],
                ['Reviewed', reviewed.length],
                ['Approved', appr.length],
                ['Profile published', pubd.length],
              ]}
              max={rec.length}
            />
            <p className="xs mut mt">Cohort: enquiries received in this period</p>
            <HBar
              rows={[
                ['Received', lr.length],
                ['Contacted', reach('CONTACTED')],
                ['Qualified', reach('QUALIFIED')],
                ['Converted', reach('CONVERTED')],
              ]}
              max={lr.length}
              lime
            />
          </section>
        </div>

        <div className="g2">
          <section className="card flush">
            <div className="ch">
              <h2>Supply and demand by category</h2>
              <span className="xs mut">Demand: enquiries in period</span>
            </div>
            <DataTable
              headers={['Category', '#Published creators', '#Brand demand', '']}
              rows={cov.map((r) => ({
                key: r[0],
                cells: [r[0], r[1], r[2], r[2] > r[1] ? <Badge text="Gap" cls="wn" /> : ''],
              }))}
            />
          </section>

          <section className="card">
            <h2>Published creators by city</h2>
            <HBar rows={cr} max={cr.length ? cr[0][1] : 1} />
          </section>
        </div>
      </div>
    </>
  );
}
