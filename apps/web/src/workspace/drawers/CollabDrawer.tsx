// Collaboration drawer (legacy openCollab, WS L1322–1470) on /me/collaborations/{id} and its invoices. Money,
// rights status and deliverable counts are the server's; writes send the collaboration's version where it has one.
import { CampaignMetrics, RemoveButton } from '../modals/manage';
import { useState } from 'react';
import type { CollaborationDetail, Deliverable } from '@grovyn/api-client';
import {
  barterSchema,
  COLLAB_STATUSES,
  collabOverviewSchema,
  CONTENT_PLATFORMS,
  CONTRACT_STATUSES,
  DELIVERABLE_STATUSES,
  deliverableAddSchema,
  fmtDay,
  fmtDayLong,
  HTTP_OR_HTTPS,
  INVOICE_DISPLAY_LABELS,
  isoDate,
  termsSchema,
} from '@grovyn/contracts';
import { Icon } from '@grovyn/ui';
import { client, keys, useApi } from '../../api';
import { useWs, type WorkspaceUi } from '../context';
import { useLegacyForm } from '../Modal';
import { Badge, confetti, DrawerHead, DTabs, Kpi, Options } from '../ui';
import { ChangeRequestModal } from '../modals/collabs';
import { InvoiceNewModal, IssueButton, PaymentModal } from '../modals/money';
import { CollabSteps, RIGHTS_STATUS } from '../views/WorkViews';
import { COLLAB_STATUS, CONTENT_PLATFORM, CONTRACT_STATUS, DELIVERABLE_STATUS } from '../data/labels';
import { at, day, money, orNull, paiseOf, rupeesOf } from '../data/server';

type C = CollaborationDetail;
const quiet = () => undefined;

export const INVOICE_TONE: Record<string, string> = {
  DRAFT: 'dash',
  DUE: '',
  PART_PAID: 'wn',
  OVERDUE: 'bd',
  PAID: 'ok',
  VOID: 'dash',
};

export function CollabDrawer({ id }: { id: string }) {
  const ws = useWs();
  const q = useApi(keys.of('getCollaboration', id), () => client.getCollaboration({ id }));
  const c = q.data;
  if (!c)
    return (
      <DrawerHead
        kicker="COLLABORATION"
        title={q.isError ? 'This collaboration is not available.' : 'Loading…'}
        onClose={ws.closeDrawer}
      />
    );
  const t = ws.ui.ctab;
  return (
    <>
      <DrawerHead
        kicker={'COLLABORATION · ' + c.with.name}
        title={c.title}
        right={
          c.with.brandId ? (
            <button
              className="btn sm"
              type="button"
              onClick={() => ws.openDrawer({ kind: 'brand', id: c.with.brandId! })}
            >
              Brand
            </button>
          ) : c.with.partnerSlug ? (
            <button
              className="btn sm"
              type="button"
              onClick={() => ws.openDrawer({ kind: 'person', slug: c.with.partnerSlug! })}
            >
              Creator
            </button>
          ) : undefined
        }
        onClose={ws.closeDrawer}
      />
      <div className="mt">
        <CollabSteps c={c} />
      </div>
      <DTabs<WorkspaceUi['ctab']>
        value={t}
        options={[
          ['overview', 'Brief'],
          ['dels', 'Deliverables'],
          ['terms', 'Rights and terms'],
          ['money', 'Money and barter'],
        ]}
        onChange={(v) => ws.setUi({ ctab: v })}
      />
      <div className="mt">
        {t === 'overview' ? <BriefTab key={c.id + c.version} c={c} /> : null}
        {t === 'overview' ? <CampaignMetrics collabId={c.id} /> : null}
        {t === 'dels' ? <DeliverablesTab c={c} /> : null}
        {t === 'terms' ? <TermsTab key={c.id + c.version + JSON.stringify(c.usageRights)} c={c} /> : null}
        {t === 'money' ? <MoneyTab c={c} /> : null}
      </div>
    </>
  );
}

function BriefTab({ c }: { c: C }) {
  const ws = useWs();
  const [rn, setRn] = useState('');
  const [ru, setRu] = useState('');
  const f = useLegacyForm(collabOverviewSchema, {
    brief: c.brief ?? '',
    cst: CONTRACT_STATUS.label(c.contractStatus) as (typeof CONTRACT_STATUSES)[number],
    clink: c.contractLink ?? '',
  });
  return (
    <>
      <div className="f2">
        <div>
          <label className="lbl" htmlFor="co0">
            Status
          </label>
          <select
            className="in"
            id="co0"
            value={COLLAB_STATUS.label(c.status)}
            onChange={(e) => {
              const status = COLLAB_STATUS.code(e.target.value);
              if (!status) return;
              ws.run(() => client.setCollaborationStatus({ id: c.id, body: { version: c.version, status } }))
                .then(() => {
                  if (status === 'COMPLETED') {
                    confetti();
                    ws.toast('Collaboration complete. Well done!');
                  } else ws.toast('Status updated.');
                })
                .catch(quiet);
            }}
          >
            <Options list={COLLAB_STATUSES} />
          </select>
        </div>
        <div>
          <label className="lbl">Fee</label>
          <p style={{ margin: '8px 0 0' }}>
            <b>{c.agreedFeePaise ? money(c.agreedFeePaise) : 'No fee'}</b>
            {c.barter ? (
              <>
                {' '}
                <span className="sm mut">+ {c.barter.item}</span>
              </>
            ) : null}
          </p>
        </div>
      </div>
      <form
        noValidate
        onSubmit={f.handleSubmit(async (v) => {
          await ws
            .run(() =>
              client.updateCollaboration({
                id: c.id,
                body: {
                  version: c.version,
                  brief: orNull(v.brief),
                  contractStatus: CONTRACT_STATUS.code(v.cst),
                  contractLink: orNull(v.clink),
                },
              })
            )
            .then(() => ws.toast('Saved.'))
            .catch(quiet);
        })}
      >
        <label className="lbl" htmlFor="co1">
          Brief
        </label>
        <textarea className="in" id="co1" {...f.register('brief')} />
        <div className="f2">
          <div>
            <label className="lbl" htmlFor="co2">
              Agreement
            </label>
            <select className="in" id="co2" {...f.register('cst')}>
              <Options list={CONTRACT_STATUSES} />
            </select>
          </div>
          <div>
            <label className="lbl" htmlFor="co3">
              Agreement link
            </label>
            <input className="in" id="co3" placeholder="https://" {...f.register('clink')} />
          </div>
        </div>
        <div className="row mt">
          <button className="btn pri" type="submit">
            Save
          </button>
        </div>
      </form>
      <h4>References</h4>
      {c.references.length ? (
        <ul className="list">
          {c.references.map((r, i) => (
            <li className="sm" key={i}>
              <Icon name="link" size={15} />
              <a className="grow" href={r.url} target="_blank" rel="noopener noreferrer">
                {r.name}
              </a>
            </li>
          ))}
        </ul>
      ) : (
        <p className="sm mut">No references yet.</p>
      )}
      <div className="row">
        <input
          className="in grow"
          id="cr-n"
          placeholder="Name"
          aria-label="Reference name"
          value={rn}
          onChange={(e) => setRn(e.target.value)}
        />
        <input
          className="in grow"
          id="cr-u"
          placeholder="https://"
          aria-label="Reference link"
          value={ru}
          onChange={(e) => setRu(e.target.value)}
        />
        <button
          className="btn sm"
          type="button"
          onClick={async () => {
            if (!rn.trim() || !HTTP_OR_HTTPS.test(ru.trim())) {
              ws.toast('Add a name and a full link starting with https://', true);
              return;
            }
            await ws
              .run(() =>
                client.updateCollaboration({
                  id: c.id,
                  body: { version: c.version, references: [...c.references, { name: rn.trim(), url: ru.trim() }] },
                })
              )
              .then(() => {
                setRn('');
                setRu('');
              })
              .catch(quiet);
          }}
        >
          Add
        </button>
      </div>
    </>
  );
}

function DeliverablesTab({ c }: { c: C }) {
  const ws = useWs();
  const f = useLegacyForm(deliverableAddSchema, {
    t: '',
    qty: '1',
    due: '',
    pub: '',
    pl: 'Instagram',
    rmax: String(c.defaultRevisionLimit),
  });
  return (
    <>
      {c.deliverables.map((x) => (
        <DeliverableRow key={x.id + (x.liveUrl ?? '')} c={c} x={x} />
      ))}
      <h4>Add a deliverable</h4>
      <form
        noValidate
        onSubmit={f.handleSubmit(
          async (v) => {
            await ws
              .run(() =>
                client.createDeliverable({
                  id: c.id,
                  body: {
                    title: v.t.trim(),
                    quantity: Number(v.qty) || 1,
                    dueOn: v.due || null,
                    publishByOn: v.pub || null,
                    platform: CONTENT_PLATFORM.code(v.pl),
                    revisionLimit: Number(v.rmax) || 0,
                  },
                })
              )
              .then(() => {
                ws.toast('Added.');
                f.reset();
              })
              .catch(quiet);
          },
          (e) => ws.toast(String(Object.values(e)[0]?.message ?? ''), true)
        )}
      >
        <div className="f2">
          <div>
            <label className="lbl" htmlFor="da1">
              What
            </label>
            <input className="in" id="da1" {...f.register('t')} />
          </div>
          <div>
            <label className="lbl" htmlFor="da2">
              How many
            </label>
            <input className="in" id="da2" type="number" min={1} {...f.register('qty')} />
          </div>
          <div>
            <label className="lbl" htmlFor="da3">
              Submit by
            </label>
            <input className="in" id="da3" type="date" {...f.register('due')} />
          </div>
          <div>
            <label className="lbl" htmlFor="da4">
              Publish on
            </label>
            <input className="in" id="da4" type="date" {...f.register('pub')} />
          </div>
          <div>
            <label className="lbl" htmlFor="da5">
              Platform
            </label>
            <select className="in" id="da5" {...f.register('pl')}>
              <Options list={CONTENT_PLATFORMS} />
            </select>
          </div>
          <div>
            <label className="lbl" htmlFor="da6">
              Revisions included
            </label>
            <input className="in" id="da6" type="number" min={0} {...f.register('rmax')} />
          </div>
        </div>
        <div className="row mt">
          <button className="btn" type="submit">
            Add deliverable
          </button>
        </div>
      </form>
    </>
  );
}

function DeliverableRow({ c, x }: { c: C; x: Deliverable }) {
  const ws = useWs();
  const [link, setLink] = useState(x.liveUrl ?? '');
  return (
    <div className="dl">
      <div className="row btw">
        <b className="sm">{x.title + (x.quantity > 1 ? ' ×' + x.quantity : '')}</b>
        <select
          className="in sm"
          aria-label={'Status of ' + x.title}
          value={DELIVERABLE_STATUS.label(x.status)}
          onChange={(e) => {
            const status = DELIVERABLE_STATUS.code(e.target.value);
            if (!status) return;
            ws.run(async () => {
              await client.setDeliverableStatus({ id: x.id, body: { status } });
              return client.getCollaboration({ id: c.id });
            })
              .then((after) => {
                const n = after.deliverableCounts;
                ws.toast(
                  n.total > 0 && n.published === n.total ? 'All published. Time to invoice the balance.' : 'Updated.'
                );
              })
              .catch(quiet);
          }}
        >
          <Options list={DELIVERABLE_STATUSES} />
        </select>
      </div>
      <div className="xs mut" style={{ margin: '4px 0 8px' }}>
        {CONTENT_PLATFORM.label(x.platform)} · submit {x.dueOn ? fmtDay(day(x.dueOn)) : '–'} · publish{' '}
        {x.publishByOn ? fmtDay(day(x.publishByOn)) : '–'} · revisions {x.revisionsUsed} of {x.revisionLimit}
        {x.overLimit ? (
          <>
            {' '}
            <Badge text="Over the agreed limit" tone="bd" />
          </>
        ) : null}
      </div>
      {x.revisions.length ? (
        <ul className="list">
          {x.revisions.map((n) => (
            <li className="xs" key={n.id}>
              <span className="grow">Change requested: {n.note}</span>
              <span className="mut">{fmtDay(at(n.requestedAt))}</span>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="row">
        <input
          className="in grow"
          id={'lk-' + x.id}
          value={link}
          onChange={(e) => setLink(e.target.value)}
          placeholder="Link to draft or published post"
          aria-label="Content link"
        />
        <button
          className="btn sm"
          type="button"
          onClick={async () => {
            const val = link.trim();
            if (val && !HTTP_OR_HTTPS.test(val)) {
              ws.toast('Use a full link starting with https://', true);
              return;
            }
            await ws
              .run(() => client.updateDeliverable({ id: x.id, body: { liveUrl: val || null } }))
              .then(() => ws.toast('Link saved.'))
              .catch(quiet);
          }}
        >
          Save link
        </button>
        <button className="btn sm" type="button" onClick={() => ws.openModal(<ChangeRequestModal x={x} />)}>
          Log change request
        </button>
        <RemoveButton
          label="Remove deliverable"
          ask="Remove this deliverable from the collaboration?"
          done="Deliverable removed."
          write={() => client.deleteDeliverable({ id: x.id })}
        />
      </div>
    </div>
  );
}

function TermsTab({ c }: { c: C }) {
  const ws = useWs();
  const u = c.usageRights;
  const ex = c.exclusivity;
  const f = useLegacyForm(termsSchema, {
    scope: u?.scopeText ?? '',
    start: u?.startsOn ?? isoDate(ws.now),
    months: String(u?.months ?? 0),
    excl: ex?.text ?? '',
    exclUntil: ex?.endsOn ?? '',
    adv: String(c.advancePct),
    days: String(c.payWithinDays),
  });
  return (
    <form
      noValidate
      onSubmit={f.handleSubmit(async (v) => {
        await ws
          .run(async () => {
            if (v.scope.trim() && v.start)
              await client.putUsageRights({
                id: c.id,
                body: { scopeText: v.scope.trim(), startsOn: v.start, months: Number(v.months) || 0 },
              });
            if (v.excl.trim())
              await client.putExclusivity({ id: c.id, body: { text: v.excl.trim(), endsOn: v.exclUntil || null } });
            else if (ex) await client.deleteExclusivity({ id: c.id });
            const adv = Number(v.adv);
            const days = Number(v.days);
            if (adv !== c.advancePct || days !== c.payWithinDays)
              await client.putCollaborationTerms({
                id: c.id,
                body: { version: c.version, advancePct: adv, payWithinDays: days },
              });
          })
          .then(() => ws.toast('Saved.'))
          .catch(quiet);
      })}
    >
      <label className="lbl" htmlFor="ct1">
        What the brand can use the content for
      </label>
      <input className="in" id="ct1" {...f.register('scope')} />
      <div className="f2">
        <div>
          <label className="lbl" htmlFor="ct2">
            Rights start
          </label>
          <input className="in" id="ct2" type="date" {...f.register('start')} />
        </div>
        <div>
          <label className="lbl" htmlFor="ct3">
            Months
          </label>
          <input className="in" id="ct3" type="number" min={0} max={120} {...f.register('months')} />
        </div>
        <div>
          <label className="lbl" htmlFor="ct4">
            Exclusivity
          </label>
          <input className="in" id="ct4" {...f.register('excl')} />
        </div>
        <div>
          <label className="lbl" htmlFor="ct5">
            Exclusive until
          </label>
          <input className="in" id="ct5" type="date" {...f.register('exclUntil')} />
        </div>
        <div>
          <label className="lbl" htmlFor="ct6">
            Advance (%)
          </label>
          <input className="in" id="ct6" type="number" min={0} max={100} {...f.register('adv')} />
        </div>
        <div>
          <label className="lbl" htmlFor="ct7">
            Pay within (days)
          </label>
          <input className="in" id="ct7" type="number" min={0} {...f.register('days')} />
        </div>
      </div>
      {u ? (
        <p className="sm mt">
          Rights end <b>{fmtDayLong(day(u.endsOn))}</b>{' '}
          <Badge text={RIGHTS_STATUS[u.status][0]} tone={RIGHTS_STATUS[u.status][1]} />
        </p>
      ) : (
        <p className="sm mut mt">No usage rights recorded yet.</p>
      )}
      {ex?.endingSoon ? <p className="sm">Exclusivity ends soon.</p> : null}
      <div className="row mt">
        <button className="btn pri" type="submit">
          Save
        </button>
      </div>
    </form>
  );
}

function MoneyTab({ c }: { c: C }) {
  const ws = useWs();
  const invs = useApi(keys.of('listInvoices', 'collab', c.id), () =>
    client.listInvoices({ query: { filter: 'all', collaborationId: c.id, limit: 100 } })
  );
  const list = (invs.data?.items ?? []).filter((i) => i.status !== 'VOID');
  const hasAdvance = list.some((i) => i.kind === 'ADVANCE');
  return (
    <>
      <div className="kpis" style={{ gridTemplateColumns: 'repeat(2,1fr)' }}>
        <Kpi label="Agreed fee" value={money(c.agreedFeePaise)} sub="Before GST" />
        <Kpi
          label="Invoiced"
          value={money(c.money.invoicedPaise)}
          sub={money(c.money.uninvoicedPaise) + ' not invoiced'}
        />
        <Kpi label="Received" value={money(c.money.receivedPaise)} sub="After TDS" />
        <Kpi
          label="Barter"
          value={c.barter ? money(c.barter.valuePaise) : '–'}
          sub={c.barter ? (c.barter.received ? 'Received' : 'Not received yet') : 'None recorded'}
        />
      </div>
      <div className="row mt">
        {c.advancePct > 0 && c.agreedFeePaise > 0 && invs.data && !hasAdvance ? (
          <button
            className="btn"
            type="button"
            onClick={() => ws.openModal(<InvoiceNewModal collabId={c.id} kind="ADVANCE" />)}
          >
            Invoice the {c.advancePct}% advance
          </button>
        ) : null}
        {c.money.uninvoicedPaise > 0 ? (
          <button className="btn pri" type="button" onClick={() => ws.openModal(<InvoiceNewModal collabId={c.id} />)}>
            Invoice {money(c.money.uninvoicedPaise)}
          </button>
        ) : null}
      </div>
      <h4>Invoices</h4>
      {list.length ? (
        <ul className="list">
          {list.map((i) => (
            <li className="sm" key={i.id}>
              <span className="grow">
                <b>{i.number ?? 'Draft'}</b> · {i.description}
                <br />
                <span className="xs mut">
                  Due {fmtDay(day(i.dueDate))} · received {money(i.receivedPaise)} of {money(i.totalPaise)}
                </span>
              </span>
              <Badge text={INVOICE_DISPLAY_LABELS[i.displayStatus]} tone={INVOICE_TONE[i.displayStatus]} />
              {i.status === 'DRAFT' ? <IssueButton id={i.id} version={i.version} /> : null}
              {i.balancePaise > 0 && i.status !== 'DRAFT' ? (
                <button className="btn sm" type="button" onClick={() => ws.openModal(<PaymentModal id={i.id} />)}>
                  Record payment
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="sm mut">{invs.isPending ? 'Loading…' : 'No invoices yet.'}</p>
      )}
      <BarterForm key={JSON.stringify(c.barter)} c={c} />
    </>
  );
}

function BarterForm({ c }: { c: C }) {
  const ws = useWs();
  const b = c.barter;
  const f = useLegacyForm(barterSchema, {
    item: b ? b.item : '',
    value: b ? rupeesOf(b.valuePaise) : '',
    rec: !!(b && b.received),
  });
  return (
    <>
      <h4>Barter or products received</h4>
      <form
        noValidate
        onSubmit={f.handleSubmit(
          async (v) => {
            await ws
              .run(() =>
                client.putBarter({
                  id: c.id,
                  body: {
                    item: v.item.trim(),
                    valuePaise: paiseOf(v.value) ?? 0,
                    received: !!v.rec,
                    receivedOn: v.rec ? (b?.receivedOn ?? isoDate(ws.now)) : null,
                  },
                })
              )
              .then(() => ws.toast('Barter saved.'))
              .catch(quiet);
          },
          (e) => ws.toast(String(Object.values(e)[0]?.message ?? ''), true)
        )}
      >
        <div className="f2">
          <div>
            <label className="lbl" htmlFor="bt1">
              What you received
            </label>
            <input className="in" id="bt1" placeholder="e.g. Weekend stay for two" {...f.register('item')} />
          </div>
          <div>
            <label className="lbl" htmlFor="bt2">
              Approximate value (₹)
            </label>
            <input className="in" id="bt2" type="number" min={0} {...f.register('value')} />
          </div>
        </div>
        <label className="row sm mt">
          <input type="checkbox" style={{ accentColor: 'var(--ink)' }} {...f.register('rec')} /> I have received it
        </label>
        <p className="xs mut">Barter can count as income for tax. Check with your CA.</p>
        <div className="row mt">
          <button className="btn" type="submit">
            Save barter
          </button>
          {b ? (
            <button
              className="btn gh"
              type="button"
              onClick={() =>
                void ws
                  .run(() => client.deleteBarter({ id: c.id }))
                  .then(() => ws.toast('Barter removed.'))
                  .catch(quiet)
              }
            >
              Remove
            </button>
          ) : null}
        </div>
      </form>
    </>
  );
}
