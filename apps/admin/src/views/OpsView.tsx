// Waiting room on GET /admin/admission-settings, /admin/admission/summary and /admin/health: registration switches,
// admission limits (every change carries a reason), emergency pause, release next batch, and real health checks.
import { useState } from 'react';
import type { AdmissionSettings, AdmissionSettingsPatchRequest } from '@grovyn/api-client';
import { Icon } from '../components/Icon';
import { Badge, DataTable, EmptyState, ModalShell } from '../components/Primitives';
import { InviteCodes } from '../components/InviteCodes';
import { Foot, ReasonModal, useSubmit } from '../components/Shared';
import { client, errorMessage, keys, useApi } from '../api';
import { useConsole } from '../console';
import { fDT } from '../utils/helpers';

const SWITCHES = [
  ['applicationsOpen', 'New creator applications', 'When off, the landing page shows a short pause message.'],
  ['onboardingOpen', 'Profile setup for approved creators', 'When off, approved creators wait with their place kept.'],
  ['waitingRoomOn', 'Waiting room', 'Admit creators in batches when busy.'],
] as const;
type SwitchKey = (typeof SWITCHES)[number][0];

const HEALTH_TONE = { OK: 'ok', DEGRADED: 'wn', DOWN: 'bd', UNKNOWN: 'dash' } as const;

export function OpsView() {
  const c = useConsole();
  const settings = useApi(keys.of('getAdmissionSettings'), () => client.getAdmissionSettings({}));
  const summary = useApi(keys.of('getAdmissionSummary'), () => client.getAdmissionSummary({}), { refetchInterval: 30_000 });
  const health = useApi(keys.of('getAdminHealth'), () => client.getAdminHealth({}), { refetchInterval: 60_000 });
  const s = settings.data;
  if (settings.isPending) return <p className="sm mut">Loading…</p>;
  if (!s) return <EmptyState title="We couldn't load the waiting room settings." sub={errorMessage(settings.error)} />;
  const sum = summary.data;
  return (
    <>
      <div className="flag w">
        <Icon name="alert" />
        <span>
          The waiting room controls how many approved creators set up their profile at once. It is about server capacity, not
          review. The limits below are starting values, not tested capacity. Run a load test before relying on them.
        </span>
      </div>
      <div className="stack">
        <div className="kpis">
          {(
            [
              ['Waiting', sum?.waiting],
              ['Setting up now', sum?.settingUpNow],
              ['Admitted, last hour', sum?.admittedLastHour],
              ['Expired, last hour', sum?.expiredLastHour],
            ] as const
          ).map(([label, val]) => (
            <div className="card kpi" key={label}>
              <span className="l">{label}</span>
              <b>{val ?? '–'}</b>
            </div>
          ))}
        </div>

        <div className="g2">
          <section className="card">
            <h2>Registration switches</h2>
            {SWITCHES.map(([k, title, sub]) => (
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
                  disabled={!c.can('admin')}
                  checked={s[k]}
                  onChange={(e) => c.openModal(<SwitchModal s={s} k={k} title={title} on={e.target.checked} />)}
                />
              </div>
            ))}
            {c.can('admin') ? (
              <div className="row mt">
                <button className="btn dng" type="button" onClick={() => c.openModal(<PauseModal />)}>
                  Emergency pause
                </button>
              </div>
            ) : null}
          </section>
          <Limits key={s.version} s={s} />
        </div>

        <InviteCodes />

        <section className="card flush">
          <div className="ch">
            <h2>System health</h2>
            <span className="xs mut">Unknown means not measured. Values are never estimated.</span>
          </div>
          {health.data ? (
            <DataTable
              headers={['Component', 'State', 'Detail']}
              rows={health.data.checks.map((h) => ({
                key: h.name,
                cells: [
                  <b key="n">{h.name}</b>,
                  <Badge key="s" text={h.status.toLowerCase().replace(/^./, (x) => x.toUpperCase())} cls={HEALTH_TONE[h.status]} />,
                  <span className="sm" key="d">
                    {h.detail}
                  </span>,
                ],
              }))}
            />
          ) : (
            <p className="sm mut" style={{ padding: 16 }}>
              {health.isPending ? 'Checking…' : errorMessage(health.error)}
            </p>
          )}
          {health.data ? <p className="xs mut" style={{ padding: '0 16px 12px' }}>Checked {fDT(new Date(health.data.checkedAt))}</p> : null}
        </section>
      </div>
    </>
  );
}

function SwitchModal({ s, k, title, on }: { s: AdmissionSettings; k: SwitchKey; title: string; on: boolean }) {
  return (
    <ReasonModal
      title={`${on ? 'Turn on' : 'Turn off'}: ${title}`}
      intro="The reason is recorded in the audit log."
      label="Reason"
      action={on ? 'Turn on' : 'Turn off'}
      cls={on ? 'pri' : 'dng'}
      ok="Setting saved."
      write={(reason) => client.updateAdmissionSettings({ body: { version: s.version, reason, [k]: on } })}
    />
  );
}

function PauseModal() {
  return (
    <ReasonModal
      title="Emergency pause"
      intro="Stops new applications and profile setup at once. Approved creators keep their place."
      label="Reason"
      action="Pause everything"
      cls="dng"
      ok="Registration paused."
      write={(reason) => client.pauseAdmission({ body: { reason } })}
    />
  );
}

function Limits({ s }: { s: AdmissionSettings }) {
  const c = useConsole();
  const [v, setV] = useState({
    maxActiveOnboarding: String(s.maxActiveOnboarding),
    perMinute: String(s.perMinute),
    perHour: String(s.perHour),
    batch: String(s.batch),
  });
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const field = (k: keyof typeof v, label: string) => (
    <div>
      <label className="lbl" htmlFor={'o-' + k}>
        {label}
      </label>
      <input className="in" id={'o-' + k} type="number" min={1} value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} />
    </div>
  );
  const save = async () => {
    if (reason.trim().length < 5) return c.toast('Give a reason for the change.');
    const body: AdmissionSettingsPatchRequest = { version: s.version, reason: reason.trim() };
    for (const k of ['maxActiveOnboarding', 'perMinute', 'perHour', 'batch'] as const) {
      const n = Math.round(Number(v[k]));
      if (!Number.isFinite(n) || n < 1) return c.toast('Limits must be whole numbers of at least 1.');
      if (n !== s[k]) body[k] = n;
    }
    if (Object.keys(body).length === 2) return c.toast('Nothing changed.');
    setBusy(true);
    try {
      await c.run(() => client.updateAdmissionSettings({ body }));
      c.toast('Limits saved.');
    } catch {
      setBusy(false);
    }
  };
  return (
    <section className="card">
      <h2>Admission limits</h2>
      <div className="g2-form">
        {field('maxActiveOnboarding', 'Max creators setting up at once')}
        {field('perMinute', 'Admissions per minute')}
        {field('perHour', 'Admissions per hour')}
        {field('batch', 'Batch size')}
      </div>
      <label className="lbl" htmlFor="o-r">
        Reason for change
      </label>
      <input className="in" id="o-r" placeholder="Required" value={reason} onChange={(e) => setReason(e.target.value)} />
      <div className="row mt">
        <button className="btn pri" type="button" disabled={busy || !c.can('admin')} onClick={() => void save()}>
          {busy ? 'Saving…' : 'Save limits'}
        </button>
        <button className="btn" type="button" disabled={!c.can('admin')} onClick={() => c.openModal(<ReleaseModal />)}>
          Release next batch
        </button>
      </div>
    </section>
  );
}

function ReleaseModal() {
  const c = useConsole();
  const s = useSubmit(async () => {
    const r = await client.releaseAdmissionBatch({});
    c.toast(`Admitted ${r.admitted}. ${r.stillWaiting} still waiting.`);
  }, 'Batch released.');
  return (
    <ModalShell
      title="Release the next batch"
      onClose={c.closeModal}
      onSubmit={() => void s.submit()}
      body={<p className="sm">Admits the next creators from the waiting list now, up to the batch size.</p>}
      footer={<Foot busy={s.busy} label="Release" />}
    />
  );
}
