import { useState } from 'react';
import type { MailRecord } from '../types';
import { DAY, fD, fDT, TPL, W } from '../utils/helpers';
import { DataTable, SegControl, StatusBadge } from '../components/Primitives';

export function EmailView({
  mail,
  now,
  tab,
  filter,
  canAdmin,
  onTabChange,
  onFilterChange,
  onRetry,
  onPreviewTemplate,
  onSendTestTemplate,
}: {
  mail: MailRecord[];
  now: Date;
  tab: 'log' | 'tpl';
  filter: 'all' | 'problems' | 'SENT' | 'SKIPPED';
  canAdmin: boolean;
  onTabChange: (t: 'log' | 'tpl') => void;
  onFilterChange: (f: 'all' | 'problems' | 'SENT' | 'SKIPPED') => void;
  onRetry: (id: number) => void;
  onPreviewTemplate: (tpl: string) => void;
  onSendTestTemplate: (tpl: string) => void;
}) {
  const [retryingIds, setRetryingIds] = useState<number[]>([]);

  const handleRetry = (id: number) => {
    setRetryingIds((prev) => [...prev, id]);
    window.setTimeout(() => {
      onRetry(id);
      setRetryingIds((prev) => prev.filter((x) => x !== id));
    }, 500);
  };

  const filtered = mail.filter((m) => {
    if (filter === 'all') return true;
    if (filter === 'problems') return ['FAILED', 'BOUNCED', 'COMPLAINED'].includes(m.status);
    return m.status === filter;
  });

  return (
    <>
      <div style={{ margin: '-6px 0 14px' }}>
        <SegControl
          value={tab}
          options={[
            ['log', 'Delivery log'],
            ['tpl', 'Templates'],
          ]}
          onChange={onTabChange}
        />
      </div>

      {tab === 'tpl' ? (
        <>
          <section className="card flush">
            <DataTable
              headers={['Template', 'Version', 'Updated', 'By', '']}
              rows={TPL.map(([tpl, ver], i) => ({
                key: tpl,
                cells: [
                  <span key="t">
                    <b>{W(tpl)}</b>
                    <br />
                    <span className="xs mut">{tpl}</span>
                  </span>,
                  `v${ver}`,
                  fD(new Date(now.getTime() - (i + 2) * 6 * DAY)),
                  'Neha',
                  <div className="row" style={{ flexWrap: 'nowrap' }} key="act">
                    <button
                      className="btn sm"
                      type="button"
                      onClick={() => onPreviewTemplate(tpl)}
                    >
                      Preview
                    </button>
                    <button
                      className="btn sm"
                      type="button"
                      disabled={!canAdmin}
                      onClick={() => onSendTestTemplate(tpl)}
                    >
                      Send test to me
                    </button>
                  </div>,
                ],
              }))}
            />
          </section>
          <p className="xs mut mt">
            Wording changes go through code review and create a new version. Old versions stay
            linked to the emails they sent.
          </p>
        </>
      ) : (
        <>
          <div style={{ marginBottom: 12 }}>
            <SegControl
              value={filter}
              options={[
                ['all', 'All'],
                ['problems', 'Problems'],
                ['SENT', 'Sent'],
                ['SKIPPED', 'Skipped'],
              ]}
              onChange={onFilterChange}
            />
          </div>
          <section className="card flush">
            <DataTable
              headers={[
                'When',
                'Template',
                'To',
                'Linked record',
                'Status',
                '#Attempts',
                'Detail',
                '',
              ]}
              rows={filtered.map((m) => {
                const busy = retryingIds.includes(m.id);
                return {
                  key: m.id,
                  cells: [
                    fDT(m.at),
                    <span key="tpl">
                      {W(m.tpl)} <span className="xs mut">v{m.v}</span>
                    </span>,
                    <span className="sm" key="to">
                      {m.to}
                    </span>,
                    m.rec || 'Internal',
                    <StatusBadge status={m.status} key="st" />,
                    m.att,
                    <span className="sm" key="err">
                      {m.err || '–'}
                    </span>,
                    m.status === 'FAILED' && canAdmin ? (
                      <button
                        className={`btn sm${busy ? ' busy' : ''}`}
                        type="button"
                        onClick={() => handleRetry(m.id)}
                      >
                        {busy ? 'Retrying…' : 'Retry'}
                      </button>
                    ) : (
                      ''
                    ),
                  ],
                };
              })}
            />
          </section>
          <p className="xs mut mt">
            A failed email never loses the application or enquiry. Records are saved first; emails
            retry 5 times with back-off. Bounced and spam-reported addresses are not retried
            automatically.
          </p>
        </>
      )}
    </>
  );
}
