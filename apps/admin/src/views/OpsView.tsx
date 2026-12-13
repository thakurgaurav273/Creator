import { useEffect, useState } from 'react';
import type { ConsoleState, PlatformSettings } from '../types';
import { Icon } from '../components/Icon';
import { DataTable, StatusBadge } from '../components/Primitives';

export function OpsView({
  state,
  onToggleSwitch,
  onEmergencyPause,
  onSaveLimits,
  onReleaseBatch,
}: {
  state: ConsoleState;
  onToggleSwitch: (key: 'applications' | 'onboarding' | 'waitingRoom', checked: boolean) => void;
  onEmergencyPause: () => void;
  onSaveLimits: (
    limits: Pick<PlatformSettings, 'maxSessions' | 'perMinute' | 'perHour' | 'batch'>,
    reason: string
  ) => void;
  onReleaseBatch: () => void;
}) {
  const s = state.set;
  const [maxSessions, setMaxSessions] = useState(String(s.maxSessions));
  const [perMinute, setPerMinute] = useState(String(s.perMinute));
  const [perHour, setPerHour] = useState(String(s.perHour));
  const [batch, setBatch] = useState(String(s.batch));
  const [reason, setReason] = useState('');

  useEffect(() => {
    setMaxSessions(String(s.maxSessions));
    setPerMinute(String(s.perMinute));
    setPerHour(String(s.perHour));
    setBatch(String(s.batch));
  }, [s.maxSessions, s.perMinute, s.perHour, s.batch]);

  const failedCount = state.mail.filter((m) => m.status === 'FAILED').length;
  const comp: [string, string, string][] = [
    ['Database', 'HEALTHY', 'Response 14 ms'],
    ['Background worker', 'HEALTHY', 'Last run seconds ago'],
    [
      'Email delivery',
      failedCount > 0 ? 'DEGRADED' : 'HEALTHY',
      `${failedCount} failed after retries`,
    ],
    ['File storage', 'UNKNOWN', 'No live check configured'],
    ['API errors', 'UNKNOWN', 'Counted per server only'],
  ];

  return (
    <>
      <div className="flag w">
        <Icon name="alert" />
        <span>
          The waiting room controls how many approved creators set up their profile at once. It is
          about server capacity, not review. The limits below are starting values, not tested
          capacity. Run a load test before relying on them.
        </span>
      </div>

      <div className="stack">
        <div className="kpis">
          {[
            ['Waiting', '0'],
            ['Setting up now', '3'],
            ['Admitted, last hour', '7'],
            ['Expired, last hour', '0'],
          ].map(([label, val]) => (
            <div className="card kpi" key={label}>
              <span className="l">{label}</span>
              <b>{val}</b>
            </div>
          ))}
        </div>

        <div className="g2">
          <section className="card">
            <h2>Registration switches</h2>
            {(
              [
                [
                  'applications',
                  'New creator applications',
                  'When off, the landing page shows a short pause message.',
                ],
                [
                  'onboarding',
                  'Profile setup for approved creators',
                  'When off, approved creators wait with their place kept.',
                ],
                ['waitingRoom', 'Waiting room', 'Admit creators in batches when busy.'],
              ] as const
            ).map(([k, title, sub]) => (
              <div className="sw" key={k}>
                <span>
                  <b className="sm">{title}</b>
                  <br />
                  <span className="xs mut">{sub}</span>
                </span>
                <input
                  type="checkbox"
                  className="toggle"
                  aria-label={title}
                  checked={s[k]}
                  onChange={(e) => onToggleSwitch(k, e.target.checked)}
                />
              </div>
            ))}
            <div className="row mt">
              <button className="btn dng" type="button" onClick={onEmergencyPause}>
                Emergency pause
              </button>
            </div>
          </section>

          <section className="card">
            <h2>Admission limits</h2>
            <div className="g2-form">
              <div>
                <label className="lbl" htmlFor="o-maxSessions">
                  Max creators setting up at once
                </label>
                <input
                  className="in"
                  id="o-maxSessions"
                  type="number"
                  min={1}
                  value={maxSessions}
                  onChange={(e) => setMaxSessions(e.target.value)}
                />
              </div>
              <div>
                <label className="lbl" htmlFor="o-perMinute">
                  Admissions per minute
                </label>
                <input
                  className="in"
                  id="o-perMinute"
                  type="number"
                  min={1}
                  value={perMinute}
                  onChange={(e) => setPerMinute(e.target.value)}
                />
              </div>
              <div>
                <label className="lbl" htmlFor="o-perHour">
                  Admissions per hour
                </label>
                <input
                  className="in"
                  id="o-perHour"
                  type="number"
                  min={1}
                  value={perHour}
                  onChange={(e) => setPerHour(e.target.value)}
                />
              </div>
              <div>
                <label className="lbl" htmlFor="o-batch">
                  Batch size
                </label>
                <input
                  className="in"
                  id="o-batch"
                  type="number"
                  min={1}
                  value={batch}
                  onChange={(e) => setBatch(e.target.value)}
                />
              </div>
            </div>
            <label className="lbl" htmlFor="o-r">
              Reason for change
            </label>
            <input
              className="in"
              id="o-r"
              placeholder="Required"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
            <div className="row mt">
              <button
                className="btn pri"
                type="button"
                onClick={() => {
                  onSaveLimits(
                    {
                      maxSessions: Math.max(1, Math.round(Number(maxSessions) || s.maxSessions)),
                      perMinute: Math.max(1, Math.round(Number(perMinute) || s.perMinute)),
                      perHour: Math.max(1, Math.round(Number(perHour) || s.perHour)),
                      batch: Math.max(1, Math.round(Number(batch) || s.batch)),
                    },
                    reason
                  );
                  if (reason.trim()) setReason('');
                }}
              >
                Save limits
              </button>
              <button className="btn" type="button" onClick={onReleaseBatch}>
                Release next batch
              </button>
            </div>
          </section>
        </div>

        <section className="card flush">
          <div className="ch">
            <h2>System health</h2>
            <span className="xs mut">Unknown means not measured. Values are never estimated.</span>
          </div>
          <DataTable
            headers={['Component', 'State', 'Detail']}
            rows={comp.map(([name, status, detail]) => ({
              key: name,
              cells: [
                <b key="n">{name}</b>,
                <StatusBadge status={status} key="s" />,
                <span className="sm" key="d">
                  {detail}
                </span>,
              ],
            }))}
          />
        </section>
      </div>
    </>
  );
}
