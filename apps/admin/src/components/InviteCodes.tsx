// Invite codes for the closed beta (ADR-020), shown in the Waiting room. Staff create single-use codes (the plain
// codes appear once, in the creation window), see their status, and revoke unused ones. The server enforces who may.
import { useState } from 'react';
import type { InviteCodesCreated } from '@grovyn/api-client';
import { Badge, DataTable, ModalShell } from './Primitives';
import { Foot, useSubmit } from './Shared';
import { client, errorMessage, keys, useApi } from '../api';
import { useConsole } from '../console';
import { fDT } from '../utils/helpers';

const TONE = { ACTIVE: 'ok', USED: 'dash', EXPIRED: 'dash', REVOKED: 'dash' } as const;
const FILTERS = [
  ['', 'All'],
  ['ACTIVE', 'Active'],
  ['USED', 'Used'],
  ['EXPIRED', 'Expired'],
  ['REVOKED', 'Revoked'],
] as const;
type Filter = (typeof FILTERS)[number][0];

export function InviteCodes() {
  const c = useConsole();
  const [status, setStatus] = useState<Filter>('');
  const list = useApi(keys.of('listInviteCodes', status), () =>
    client.listInviteCodes({ query: { limit: 50, ...(status ? { status } : {}) } })
  );
  return (
    <section className="card flush">
      <div className="ch">
        <h2>Invite codes</h2>
        <span className="xs mut">
          Single use. A valid code lets someone apply while applications are paused. The code is shown once, when you create it.
        </span>
        <div className="row" style={{ gap: 8 }}>
          <select className="in" aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value as Filter)}>
            {FILTERS.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
          {c.can('admin') ? (
            <button className="btn pri sm" type="button" onClick={() => c.openModal(<CreateModal />)}>
              Create codes
            </button>
          ) : null}
        </div>
      </div>
      {list.isPending ? (
        <p className="sm mut" style={{ padding: 16 }}>
          Loading…
        </p>
      ) : list.isError ? (
        <p className="sm mut" style={{ padding: 16 }}>
          {errorMessage(list.error)}
        </p>
      ) : (
        <DataTable
          headers={['Code', 'Label', 'Status', 'Expires', 'Used by', '']}
          rows={list.data.items.map((i) => ({
            key: i.id,
            cells: [
              <span className="mono" key="c">
                GRV-•••••-•{i.hint}
              </span>,
              <span key="l">
                {i.label} <span className="xs mut">{i.cohort}</span>
              </span>,
              <Badge key="s" text={i.status.charAt(0) + i.status.slice(1).toLowerCase()} cls={TONE[i.status]} />,
              <span className="sm" key="e">
                {fDT(new Date(i.expiresAt))}
              </span>,
              <span className="sm" key="u">
                {i.usedByReference ?? '–'}
              </span>,
              c.can('admin') && i.status === 'ACTIVE' ? (
                <button
                  key="r"
                  className="btn sm dng"
                  type="button"
                  onClick={() => c.openModal(<RevokeModal id={i.id} label={i.label} />)}
                >
                  Revoke
                </button>
              ) : (
                ''
              ),
            ],
          }))}
        />
      )}
    </section>
  );
}

function CreateModal() {
  const c = useConsole();
  const [label, setLabel] = useState('');
  const [count, setCount] = useState(1);
  const [days, setDays] = useState(14);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [made, setMade] = useState<InviteCodesCreated | null>(null);

  if (made)
    return (
      <ModalShell
        title="Invite codes created"
        onClose={c.closeModal}
        body={
          <>
            <p className="sm">
              Copy these now. For safety only a fingerprint is kept, so they cannot be shown again. They expire {fDT(new Date(made.expiresAt))}.
            </p>
            <textarea
              className="in mono"
              aria-label="Invite codes"
              readOnly
              rows={Math.min(made.codes.length, 10) + 1}
              value={made.codes.map((x) => x.code).join('\n')}
              onFocus={(e) => e.currentTarget.select()}
            />
          </>
        }
        footer={
          <>
            <button
              className="btn"
              type="button"
              onClick={() => void navigator.clipboard?.writeText(made.codes.map((x) => x.code).join('\n')).then(() => c.toast('Copied.'))}
            >
              Copy
            </button>
            <button className="btn pri" type="button" onClick={c.closeModal}>
              Done
            </button>
          </>
        }
      />
    );

  return (
    <ModalShell
      title="Create invite codes"
      onClose={c.closeModal}
      onSubmit={async (e) => {
        e.preventDefault();
        if (!label.trim()) return setErr('Add a label, for example the batch or person.');
        setBusy(true);
        setErr('');
        try {
          setMade(
            await c.run(() => client.createInviteCodes({ body: { label: label.trim(), count, expiresInDays: days, cohort: 'BETA' } }))
          );
        } catch (x) {
          setErr(errorMessage(x));
        } finally {
          setBusy(false);
        }
      }}
      body={
        <>
          <label className="lbl" htmlFor="ic1">
            Label
          </label>
          <input className="in" id="ic1" value={label} maxLength={80} onChange={(e) => setLabel(e.target.value)} placeholder="Beta batch 1" />
          <div className="g2">
            <div>
              <label className="lbl" htmlFor="ic2">
                How many
              </label>
              <input className="in" id="ic2" type="number" min={1} max={25} value={count} onChange={(e) => setCount(Number(e.target.value) || 1)} />
            </div>
            <div>
              <label className="lbl" htmlFor="ic3">
                Valid for (days)
              </label>
              <input className="in" id="ic3" type="number" min={1} max={90} value={days} onChange={(e) => setDays(Number(e.target.value) || 14)} />
            </div>
          </div>
          {err ? <p className="err">{err}</p> : null}
        </>
      }
      footer={
        <>
          <button className="btn" type="button" onClick={c.closeModal}>
            Cancel
          </button>
          <button className="btn pri" type="submit" disabled={busy}>
            {busy ? 'Creating…' : 'Create'}
          </button>
        </>
      }
    />
  );
}

function RevokeModal({ id, label }: { id: string; label: string }) {
  const c = useConsole();
  const { busy, submit } = useSubmit(() => client.revokeInviteCode({ id }), 'Code revoked.');
  return (
    <ModalShell
      title={`Revoke the code for “${label}”`}
      onClose={c.closeModal}
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
      body={<p className="sm">It stops working at once. Codes that were already used cannot be revoked. This is recorded in the audit log.</p>}
      footer={<Foot busy={busy} label="Revoke" cls="dng" />}
    />
  );
}
