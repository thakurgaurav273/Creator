// Overview (legacy vOverview) on GET /admin/overview: every figure is counted live by the server for the range.
import { useState } from 'react';
import type { AdminOverview } from '@grovyn/api-client';
import type { RangeKey, RouteKey } from '../types';
import { RANGE } from '../utils/helpers';
import { Icon } from '../components/Icon';
import { Badge, DataTable, EmptyState, HBar, SegControl } from '../components/Primitives';
import { client, errorMessage, keys, useApi } from '../api';
import { useConsole } from '../console';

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

export function OverviewView() {
  const c = useConsole();
  const [range, setRange] = useState<RangeKey>('7');
  const q = useApi(keys.of('getAdminOverview', range), () => client.getAdminOverview({ query: { range } }));
  const onGo = (r: RouteKey) => c.go(r);
  const rl = RANGE[range][0];
  if (q.isPending) return <p className="sm mut">Loading…</p>;
  if (!q.data) return <EmptyState title="We couldn't load the overview." sub={errorMessage(q.error)} />;
  const o: AdminOverview = q.data;
  const med = o.activity.medianHoursToDecision;
  const f = o.funnels;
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
          onChange={setRange}
        />
        <span className="xs mut">Period figures use the selected range. Backlog figures are right now.</span>
      </div>

      <div className="stack">
        <div>
          <h4 style={{ marginTop: 0 }}>Activity · {rl}</h4>
          <div className="kpis">
            <KpiCard
              label="Applications received"
              value={o.activity.applicationsReceived}
              href="review"
              sub="In this period"
              def="Applications whose submitted time falls in the selected period."
              onGo={onGo}
            />
            <KpiCard
              label="Decisions made"
              value={o.activity.decisionsMade}
              href="review"
              sub="Approved or rejected"
              def="Applications approved or rejected in the selected period."
              onGo={onGo}
            />
            <KpiCard
              label="Median time to decision"
              value={med == null ? '–' : `${Math.round(med)}h`}
              href="review"
              sub={med == null ? 'No decisions' : 'Decisions in this period'}
              def="From submission to approval or rejection, for decisions made in the period."
              onGo={onGo}
            />
            <KpiCard
              label="Enquiries received"
              value={o.activity.enquiriesReceived}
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
            <KpiCard label="New applications" value={o.backlog.newApplications} href="review" sub="Not yet opened" def="Applications in Submitted status now." onGo={onGo} />
            <KpiCard label="Under review" value={o.backlog.underReview} href="review" sub="Assigned to a reviewer" def="Applications in Under review status now." onGo={onGo} />
            <KpiCard label="Awaiting creator info" value={o.backlog.awaitingCreatorInfo} href="review" sub="Waiting on applicants" def="Applications waiting for the applicant's answer now." onGo={onGo} />
            <KpiCard label="Profile setup pending" value={o.backlog.profileSetupPending} href="creators" sub="Approved, profile not submitted" def="Approved creators whose profile is still a draft." onGo={onGo} />
            <KpiCard label="Profiles to check" value={o.backlog.profilesToCheck} href="profiles" sub="New or edited" def="Profiles in review plus published profiles edited since their last check." onGo={onGo} />
            <KpiCard label="Published profiles" value={o.backlog.publishedProfiles} href="creators" sub="Visible to the public" def="Profiles in Published status with an active account." onGo={onGo} />
            <KpiCard label="Suspended" value={o.backlog.suspended} href="creators" sub="Accounts" def="Creator accounts in Suspended state now." onGo={onGo} />
            <KpiCard label="Overdue follow-ups" value={o.backlog.overdueFollowUps} href="leads" sub="Brand enquiries" def="Open enquiries whose follow-up date is before today." onGo={onGo} />
          </div>
        </div>

        <div className="g2">
          <section className="card">
            <h2>Needs attention</h2>
            {o.attention.length ? (
              <ul className="list">
                {o.attention.map((x) => (
                  <li key={x.key}>
                    <Badge text={x.urgent ? 'Urgent' : 'Soon'} cls={x.urgent ? 'bd' : 'wn'} />
                    <span className="grow sm">
                      {x.count} · {x.label}
                    </span>
                    <a
                      className="btn sm"
                      href={`#${x.route}`}
                      onClick={(e) => {
                        e.preventDefault();
                        onGo(x.route as RouteKey);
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
                ['Received', f.applications.received],
                ['Reviewed', f.applications.reviewed],
                ['Approved', f.applications.approved],
                ['Profile published', f.applications.published],
              ]}
              max={f.applications.received}
            />
            <p className="xs mut mt">Cohort: enquiries received in this period</p>
            <HBar
              rows={[
                ['Received', f.enquiries.received],
                ['Contacted', f.enquiries.contacted],
                ['Qualified', f.enquiries.qualified],
                ['Converted', f.enquiries.converted],
              ]}
              max={f.enquiries.received}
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
              rows={o.supplyDemand.map((r) => ({
                key: r.category,
                cells: [r.category, r.publishedCreators, r.enquiries, r.gap ? <Badge text="Gap" cls="wn" /> : ''],
              }))}
            />
          </section>

          <section className="card">
            <h2>Published creators by city</h2>
            {o.citySupply.length ? (
              <HBar
                rows={o.citySupply.map((x): [string, number] => [x.city, x.publishedCreators])}
                max={o.citySupply[0]!.publishedCreators}
              />
            ) : (
              <EmptyState title="No published creators yet." />
            )}
          </section>
        </div>
      </div>
    </>
  );
}
