// What creators send in from the workspace: feedback, setup-call requests and "Notify me" sign-ups.
import { useState } from 'react';
import { DataTable, EmptyState, SubTabs } from '../components/Primitives';
import { client, errorMessage, keys, useApi } from '../api';
import { fDT } from '../utils/helpers';

type Tab = 'feedback' | 'calls' | 'interest';

const FEATURES = {
  OPPORTUNITIES: 'Opportunities',
  INSTAGRAM_AUTOMATIONS: 'Instagram automations',
  CONNECTED_INSTAGRAM: 'Connected Instagram',
} as const;

export function InboxView() {
  const [tab, setTab] = useState<Tab>('feedback');
  return (
    <>
      <SubTabs<Tab>
        value={tab}
        options={[
          ['feedback', 'Feedback'],
          ['calls', 'Setup calls'],
          ['interest', 'Notify me'],
        ]}
        onChange={setTab}
      />
      <div className="stack mt">
        {tab === 'feedback' ? <Feedback /> : tab === 'calls' ? <Calls /> : <Interest />}
      </div>
    </>
  );
}

function Gate({ q, what }: { q: { isPending: boolean; error: unknown }; what: string }) {
  return q.isPending ? (
    <p className="sm mut">Loading…</p>
  ) : (
    <EmptyState title={`We couldn't load ${what}.`} sub={errorMessage(q.error)} />
  );
}

// Each list shows the newest page (the API's default size).
function Feedback() {
  const q = useApi(keys.of('listFeedback'), () => client.listFeedback({}));
  if (!q.data) return <Gate q={q} what="feedback" />;
  if (!q.data.items.length) return <EmptyState title="No feedback yet." sub="Creators send it from their workspace." />;
  return (
    <section className="card flush">
      <DataTable
        headers={['From', 'Kind', 'Message', 'Reply to', 'Screen', 'Received']}
        rows={q.data.items.map((f) => ({
          key: f.id,
          cells: [
            f.creator?.displayName ?? 'Visitor',
            f.kindLabel,
            f.message,
            f.email ?? '–',
            f.route ?? '–',
            fDT(new Date(f.createdAt)),
          ],
        }))}
      />
    </section>
  );
}

function Calls() {
  const q = useApi(keys.of('listSetupCallRequests'), () => client.listSetupCallRequests({}));
  if (!q.data) return <Gate q={q} what="setup call requests" />;
  if (!q.data.items.length) return <EmptyState title="No setup calls requested." sub="Creators ask from the Today screen." />;
  return (
    <section className="card flush">
      <DataTable
        headers={['Creator', 'How', 'When', 'Phone', 'Note', 'Requested']}
        rows={q.data.items.map((r) => ({
          key: r.id,
          cells: [r.creator.displayName, r.mode, r.time, r.phone, r.note ?? '–', fDT(new Date(r.createdAt))],
        }))}
      />
    </section>
  );
}

function Interest() {
  const q = useApi(keys.of('listFeatureInterestAdmin'), () => client.listFeatureInterestAdmin({}));
  if (!q.data) return <Gate q={q} what="sign-ups" />;
  if (!q.data.items.length) return <EmptyState title="Nobody has asked to be told yet." sub="Sign-ups appear here." />;
  return (
    <>
      {q.data.items.map((x) => (
        <section className="card" key={x.feature}>
          <h2>
            {FEATURES[x.feature]} · {x.count}
          </h2>
          {x.options.map((o) => (
            <p className="sm" key={o.option}>
              {o.option}: {o.count}
            </p>
          ))}
          {x.notes.map((n) => (
            <p className="sm mut" key={n.creator.id + n.at}>
              {n.creator.displayName}: {n.note}
            </p>
          ))}
        </section>
      ))}
    </>
  );
}
