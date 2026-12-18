// Overview (legacy vOverview) on GET /admin/overview: every figure is counted live by the server for the range.
import { useState } from 'react';
import type { AdminOverview } from '@grovyn/api-client';
import type { RangeKey, RouteKey } from '../types';
import { RANGE } from '../utils/helpers';
import { Badge, DataTable, EmptyState, HBar, SegControl } from '../components/Primitives';
import { client, errorMessage, keys, useApi } from '../api';
import { useConsole } from '../console';

type Figure = [label: string, value: string | number, href: RouteKey, definition: string];

/** One compact list of counts; each row opens the screen behind it and explains itself on hover. */
function Figures({ title, rows, onGo }: { title: string; rows: Figure[]; onGo: (r: RouteKey) => void }) {
  return (
    <section className="card figures">
      <h2>{title}</h2>
      {rows.map(([label, value, href, definition]) => (
        <a
          key={label}
          href={`#${href}`}
          title={definition}
          onClick={(e) => {
            e.preventDefault();
            onGo(href);
          }}
        >
          <span>{label}</span>
          <b>{value}</b>
        </a>
      ))}
    </section>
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
        <div className="g2">
          <Figures
            title={`Activity · ${rl}`}
            onGo={onGo}
            rows={[
              [
                'Applications received',
                o.activity.applicationsReceived,
                'review',
                'Applications whose submitted time falls in the selected period.',
              ],
              [
                'Decisions made',
                o.activity.decisionsMade,
                'review',
                'Applications approved or rejected in the selected period.',
              ],
              [
                'Median time to decision',
                med == null ? '–' : `${Math.round(med)}h`,
                'review',
                'From submission to approval or rejection, for decisions made in the period.',
              ],
              [
                'Enquiries received',
                o.activity.enquiriesReceived,
                'leads',
                'Brand enquiries whose received time falls in the period.',
              ],
            ]}
          />
          <Figures
            title="Backlog · right now"
            onGo={onGo}
            rows={[
              ['New applications', o.backlog.newApplications, 'review', 'Applications in Submitted status now.'],
              ['Under review', o.backlog.underReview, 'review', 'Applications in Under review status now.'],
              [
                'Awaiting creator info',
                o.backlog.awaitingCreatorInfo,
                'review',
                "Applications waiting for the applicant's answer now.",
              ],
              [
                'Profile setup pending',
                o.backlog.profileSetupPending,
                'creators',
                'Approved creators whose profile is still a draft.',
              ],
              [
                'Profiles to check',
                o.backlog.profilesToCheck,
                'profiles',
                'Profiles in review plus published profiles edited since their last check.',
              ],
              [
                'Published profiles',
                o.backlog.publishedProfiles,
                'creators',
                'Profiles in Published status with an active account.',
              ],
              ['Suspended', o.backlog.suspended, 'creators', 'Creator accounts in Suspended state now.'],
              [
                'Overdue follow-ups',
                o.backlog.overdueFollowUps,
                'leads',
                'Open enquiries whose follow-up date is before today.',
              ],
            ]}
          />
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
