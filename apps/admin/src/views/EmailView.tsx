// Emails on GET /admin/email-log and /admin/email-templates: the delivery log with a retry for failures, template
// preview (rendered in a sandboxed frame) and "send a test to me".
import { useState } from 'react';
import { DataTable, EmptyState, ModalShell, SegControl, StatusBadge } from '../components/Primitives';
import { client, errorMessage, keys, useApi } from '../api';
import { useConsole } from '../console';
import { fDT, W } from '../utils/helpers';

type Tab = 'log' | 'tpl';
type Filter = 'all' | 'problems' | 'sent' | 'skipped';

export function EmailView() {
  const c = useConsole();
  const [tab, setTab] = useState<Tab>('log');
  return (
    <>
      <div style={{ margin: '-6px 0 14px' }}>
        <SegControl<Tab>
          value={tab}
          options={[
            ['log', 'Delivery log'],
            ['tpl', 'Templates'],
          ]}
          onChange={setTab}
        />
      </div>
      {tab === 'log' ? <Log canAdmin={c.can('admin')} /> : <Templates canAdmin={c.can('admin')} />}
    </>
  );
}

function Log({ canAdmin }: { canAdmin: boolean }) {
  const c = useConsole();
  const [filter, setFilter] = useState<Filter>('all');
  const [retrying, setRetrying] = useState<string | null>(null);
  const q = useApi(keys.of('listEmailLog', filter), () => client.listEmailLog({ query: { filter, limit: 100 } }));
  const retry = async (id: string) => {
    setRetrying(id);
    try {
      await c.run(() => client.retryEmail({ id }));
      c.toast('Queued to send again.');
    } catch {
      /* the console already told the staff member */
    } finally {
      setRetrying(null);
    }
  };
  return (
    <>
      <div style={{ marginBottom: 12 }}>
        <SegControl<Filter>
          value={filter}
          options={[
            ['all', 'All'],
            ['problems', 'Problems'],
            ['sent', 'Sent'],
            ['skipped', 'Skipped'],
          ]}
          onChange={setFilter}
        />
      </div>
      <section className="card flush">
        {q.isPending ? (
          <p className="sm mut" style={{ padding: 16 }}>
            Loading…
          </p>
        ) : !q.data ? (
          <EmptyState title="We couldn't load the email log." sub={errorMessage(q.error)} />
        ) : (
          <DataTable
            headers={['When', 'Template', 'To', 'Linked record', 'Status', '#Attempts', 'Detail', '']}
            rows={q.data.items.map((m) => ({
              key: m.id,
              cells: [
                fDT(new Date(m.sentAt ?? m.createdAt)),
                <span key="tpl">
                  {W(m.template)} <span className="xs mut">v{m.version}</span>
                </span>,
                <span className="sm" key="to">
                  {m.to}
                </span>,
                m.related ? `${W(m.related.type)}` : 'Internal',
                <StatusBadge status={m.status} key="st" />,
                m.attempts,
                <span className="sm" key="err">
                  {m.error ?? '–'}
                </span>,
                m.status === 'FAILED' && canAdmin ? (
                  <button key="r" className="btn sm" type="button" disabled={retrying === m.id} onClick={() => void retry(m.id)}>
                    {retrying === m.id ? 'Retrying…' : 'Retry'}
                  </button>
                ) : (
                  ''
                ),
              ],
            }))}
          />
        )}
      </section>
      <p className="xs mut mt">
        A failed email never loses the application or enquiry. Records are saved first; emails retry 5 times with back-off. Bounced
        and spam-reported addresses are not retried automatically.
      </p>
    </>
  );
}

function Templates({ canAdmin }: { canAdmin: boolean }) {
  const c = useConsole();
  const q = useApi(keys.of('listEmailTemplates'), () => client.listEmailTemplates({}), { staleTime: 60_000 });
  const test = async (key: string) => {
    try {
      await c.run(() => client.sendTestEmail({ key }));
      c.toast('Test email queued to your address.');
    } catch {
      /* the console already told the staff member */
    }
  };
  if (q.isPending) return <p className="sm mut">Loading…</p>;
  if (!q.data) return <EmptyState title="We couldn't load the templates." sub={errorMessage(q.error)} />;
  return (
    <>
      <section className="card flush">
        <DataTable
          headers={['Template', 'Version', 'Subject', '']}
          rows={q.data.items.map((t) => ({
            key: t.key,
            cells: [
              <span key="t">
                <b>{W(t.key)}</b>
                <br />
                <span className="xs mut">{t.key}</span>
              </span>,
              `v${t.version}`,
              <span className="sm" key="s">
                {t.subject}
              </span>,
              <div className="row" style={{ flexWrap: 'nowrap' }} key="act">
                <button className="btn sm" type="button" onClick={() => c.openModal(<PreviewModal tpl={t.key} />)}>
                  Preview
                </button>
                <button className="btn sm" type="button" disabled={!canAdmin} onClick={() => void test(t.key)}>
                  Send test to me
                </button>
              </div>,
            ],
          }))}
        />
      </section>
      <p className="xs mut mt">
        Wording changes go through code review and create a new version. Old versions stay linked to the emails they sent.
      </p>
    </>
  );
}

function PreviewModal({ tpl }: { tpl: string }) {
  const c = useConsole();
  const q = useApi(keys.of('previewEmailTemplate', tpl), () => client.previewEmailTemplate({ key: tpl }));
  return (
    <ModalShell
      title={`Preview · ${W(tpl)}`}
      onClose={c.closeModal}
      body={
        q.data ? (
          <>
            <p className="sm">
              <b>Subject:</b> {q.data.subject}
            </p>
            {/* Sandboxed with no permissions: the template's markup cannot run scripts or reach this page. */}
            <iframe title="Email preview" sandbox="" srcDoc={q.data.html} style={{ width: '100%', height: 360, border: '1px solid var(--line, #ddd)' }} />
            <p className="xs mut">Sample values are used for names and links.</p>
          </>
        ) : (
          <p className="sm mut">{q.isPending ? 'Loading…' : errorMessage(q.error)}</p>
        )
      }
      footer={
        <button className="btn" type="button" onClick={c.closeModal}>
          Close
        </button>
      }
    />
  );
}
