// Trust and safety on GET /admin/safety-cases and GET /admin/reports: the case list, the open reports waiting for a
// case (open one from a report, or dismiss it with a note), and the new-case form.
import { useState } from 'react';
import type { AdminReport, SafetyCaseCreateRequest } from '@grovyn/api-client';
import { Icon } from '../components/Icon';
import { Badge, DataTable, EmptyState, ModalShell, SegControl, StatusBadge } from '../components/Primitives';
import { Foot, ReasonModal, useSubmit } from '../components/Shared';
import { client, errorMessage, keys, useApi } from '../api';
import { useConsole } from '../console';
import { age, fDT } from '../utils/helpers';

type Filter = 'open' | 'closed' | 'all';

export function SafetyView() {
  const c = useConsole();
  const [filter, setFilter] = useState<Filter>('open');
  const cases = useApi(keys.of('listSafetyCases', filter), () => client.listSafetyCases({ query: { filter, limit: 100 } }));
  const reports = useApi(keys.of('listReports', 'OPEN'), () => client.listReports({ query: { status: 'OPEN', limit: 50 } }));
  const canSafety = c.can('safety');
  return (
    <>
      <div className="row btw" style={{ margin: '-6px 0 14px' }}>
        <SegControl<Filter>
          value={filter}
          options={[
            ['open', 'Open'],
            ['closed', 'Closed'],
            ['all', 'All'],
          ]}
          onChange={setFilter}
        />
        {canSafety ? (
          <button className="btn pri" type="button" onClick={() => c.openModal(<NewCaseModal />)}>
            <Icon name="plus" size={14} />
            New case
          </button>
        ) : null}
      </div>

      <div className="flag n">
        <Icon name="shield" />
        <span>
          Every enforcement decision needs a recorded reason. Suspensions need a fresh confirmation. AI may help sort cases later,
          but people make the decisions.
        </span>
      </div>

      <section className="card flush">
        {cases.isPending ? (
          <p className="sm mut" style={{ padding: 16 }}>
            Loading…
          </p>
        ) : !cases.data ? (
          <EmptyState title="We couldn't load the cases." sub={errorMessage(cases.error)} />
        ) : (
          <DataTable
            headers={['Case', 'Type', 'Severity', 'Subject', 'Owner', 'Status', 'Opened']}
            rows={cases.data.items.map((x) => ({
              key: x.id,
              cells: [
                <b key="ref">{x.reference}</b>,
                x.typeLabel,
                <StatusBadge status={x.severity} key="sev" />,
                x.subject.label,
                x.owner?.name ?? '–',
                <StatusBadge status={x.status} key="st" />,
                `${age(new Date(x.openedAt), c.now)} ago`,
              ],
            }))}
            onRowClick={(i) => c.openDrawer({ type: 'case', id: cases.data!.items[i]!.id })}
          />
        )}
      </section>

      {reports.data && reports.data.items.length > 0 ? (
        <>
          <h4>Open reports</h4>
          <section className="card flush">
            <DataTable
              headers={['Reported', 'Reason', 'Details', 'Reporter', 'Received', '']}
              rows={reports.data.items.map((r) => ({
                key: r.id,
                cells: [
                  <span key="t">
                    <b>{r.targetLabel}</b>
                    <br />
                    <span className="xs mut">{r.targetType.replace(/_/g, ' ').toLowerCase()}</span>
                  </span>,
                  r.reasonLabel,
                  r.details ?? '–',
                  r.reporter,
                  fDT(new Date(r.createdAt)),
                  canSafety ? (
                    <span className="row" key="a" style={{ flexWrap: 'nowrap' }}>
                      <button className="btn sm" type="button" onClick={() => c.openModal(<NewCaseModal report={r} />)}>
                        Open case
                      </button>
                      <button className="btn sm" type="button" onClick={() => c.openModal(<DismissModal r={r} />)}>
                        Dismiss
                      </button>
                    </span>
                  ) : (
                    <Badge key="a" text="View only" cls="dash" />
                  ),
                ],
              }))}
            />
          </section>
        </>
      ) : null}
    </>
  );
}

function DismissModal({ r }: { r: AdminReport }) {
  return (
    <ReasonModal
      title={`Dismiss the report on ${r.targetLabel}`}
      intro="The note is kept with the report. Nothing happens to the reported creator."
      label="Why it needs no action"
      action="Dismiss"
      ok="Report dismissed."
      write={(note) => client.dismissReport({ id: r.id, body: { note } })}
    />
  );
}

const TYPES: [SafetyCaseCreateRequest['type'], string][] = [
  ['IMPERSONATION', 'Impersonation'],
  ['STOLEN_CONTENT', 'Stolen content'],
  ['FAKE_PORTFOLIO_CLAIM', 'Fake portfolio claim'],
  ['INAPPROPRIATE_CONTENT', 'Inappropriate content'],
  ['HARASSMENT', 'Harassment'],
  ['SUSPICIOUS_ENQUIRY', 'Suspicious enquiry'],
  ['OTHER', 'Other'],
];

function NewCaseModal({ report }: { report?: AdminReport }) {
  const c = useConsole();
  const [type, setType] = useState<SafetyCaseCreateRequest['type']>('OTHER');
  const [severity, setSeverity] = useState<NonNullable<SafetyCaseCreateRequest['severity']>>('MEDIUM');
  const [subject, setSubject] = useState(report?.targetLabel ?? '');
  const [reporter, setReporter] = useState(report?.reporter ?? '');
  const [evidence, setEvidence] = useState(report?.details ?? '');
  const subjectType: SafetyCaseCreateRequest['subjectType'] =
    report?.targetType === 'CREATOR' ? 'CREATOR' : report?.targetType === 'BRAND_ENQUIRY' ? 'BRAND_ENQUIRY' : 'OTHER';
  const s = useSubmit(
    () =>
      client.createSafetyCase({
        body: {
          type,
          severity,
          subjectType,
          subjectId: report && subjectType !== 'OTHER' ? report.targetId : undefined,
          subjectLabel: subject.trim(),
          reporterLabel: reporter.trim() || undefined,
          evidence: evidence
            .split('\n')
            .map((l) => l.trim())
            .filter(Boolean),
          reportIds: report ? [report.id] : undefined,
        },
      }),
    'Case opened.'
  );
  return (
    <ModalShell
      title={report ? 'Open a case from this report' : 'New safety case'}
      onClose={c.closeModal}
      onSubmit={() => {
        if (subject.trim().length < 2) return c.toast('Say who or what the case is about.');
        void s.submit();
      }}
      body={
        <>
          <div className="g2-form">
            <div>
              <label className="lbl" htmlFor="nc1">
                Type
              </label>
              <select className="in" id="nc1" value={type} onChange={(e) => setType(e.target.value as typeof type)}>
                {TYPES.map(([k, l]) => (
                  <option key={k} value={k}>
                    {l}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="lbl" htmlFor="nc2">
                Severity
              </label>
              <select className="in" id="nc2" value={severity} onChange={(e) => setSeverity(e.target.value as typeof severity)}>
                <option value="LOW">Low</option>
                <option value="MEDIUM">Medium</option>
                <option value="HIGH">High</option>
              </select>
            </div>
          </div>
          <label className="lbl" htmlFor="nc3">
            Subject
          </label>
          <input className="in" id="nc3" value={subject} onChange={(e) => setSubject(e.target.value)} />
          <label className="lbl" htmlFor="nc4">
            Reported by (optional)
          </label>
          <input className="in" id="nc4" value={reporter} onChange={(e) => setReporter(e.target.value)} />
          <label className="lbl" htmlFor="nc5">
            Evidence, one link or line each (optional)
          </label>
          <textarea className="in" id="nc5" value={evidence} onChange={(e) => setEvidence(e.target.value)} />
        </>
      }
      footer={<Foot busy={s.busy} label="Open case" />}
    />
  );
}
