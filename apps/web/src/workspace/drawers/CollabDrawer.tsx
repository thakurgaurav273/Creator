import { useState } from 'react';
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
  inr,
  invoiceBalance,
  invoiceNet,
  invoicePaid,
  invoiceTone,
  isoDate,
  sumBy,
  termsSchema,
  usageEnd,
  usageStatus,
  type Collab,
  type CollabStatus,
  type DeliverableStatus,
  type Id,
} from '@grovyn/contracts';
import { Icon } from '@grovyn/ui';
import { useWs, type WorkspaceUi } from '../context';
import { useLegacyForm } from '../Modal';
import { Badge, confetti, DrawerHead, DTabs, Kpi, Options } from '../ui';
import { ChangeRequestModal } from '../modals/collabs';
import { InvoiceNewModal, PaymentModal } from '../modals/money';

/** Step tracker (legacy cSteps, WS L976). */
export function CollabSteps({ c }: { c: Collab }) {
  const { M } = useWs();
  const allIn = c.dels.length && c.dels.every((x) => x.st !== 'To do' && x.st !== 'In progress');
  const allOk = c.dels.length && c.dels.every((x) => x.st === 'Approved' || x.st === 'Published');
  const allPub = c.dels.length && c.dels.every((x) => x.st === 'Published');
  const invoiced = c.value === 0 || M.collabInvoiced(c) >= c.value;
  const paid = c.value === 0 || (invoiced && sumBy(M.collabInvoices(c), invoiceBalance) === 0);
  let next = false;
  const steps: [string, boolean][] = [
    ['Submitted', !!allIn],
    ['Approved', !!allOk],
    ['Published', !!allPub],
    ['Invoiced', invoiced],
    ['Paid', paid],
  ];
  return (
    <div className="steps">
      {steps.map((s) => {
        let cls = '';
        if (s[1]) cls = 'd';
        else if (!next) {
          next = true;
          cls = 'n';
        }
        return (
          <span className={cls} key={s[0]}>
            {(s[1] ? '✓ ' : '') + s[0]}
          </span>
        );
      })}
    </div>
  );
}

export function CollabDrawer({ id }: { id: Id }) {
  const ws = useWs();
  const { M, ui } = ws;
  const c = M.collab(id);
  if (!c) return null;
  const t = ui.ctab;
  return (
    <>
      <DrawerHead
        kicker={'COLLABORATION · ' + M.collabName(c)}
        title={c.title}
        right={
          c.b ? (
            <button className="btn sm" type="button" onClick={() => ws.openDrawer({ kind: 'brand', id: c.b! })}>
              Brand
            </button>
          ) : c.p ? (
            <button className="btn sm" type="button" onClick={() => ws.openDrawer({ kind: 'person', id: c.p! })}>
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
        {t === 'overview' ? <BriefTab c={c} /> : null}
        {t === 'dels' ? <DeliverablesTab c={c} /> : null}
        {t === 'terms' ? <TermsTab key={c.id + JSON.stringify(c.usage) + JSON.stringify(c.terms)} c={c} /> : null}
        {t === 'money' ? <MoneyTab c={c} /> : null}
      </div>
    </>
  );
}

function BriefTab({ c }: { c: Collab }) {
  const ws = useWs();
  const [rn, setRn] = useState('');
  const [ru, setRu] = useState('');
  const f = useLegacyForm(collabOverviewSchema, { brief: c.brief, cst: c.contract.st, clink: c.contract.link });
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
            value={c.status}
            onChange={async (e) => {
              const r = await ws.act({ type: 'collab.setStatus', id: c.id, status: e.target.value as CollabStatus });
              if (r.completed) {
                confetti();
                ws.toast('Collaboration complete. Well done!');
              } else ws.toast('Status updated.');
            }}
          >
            <Options list={COLLAB_STATUSES} />
          </select>
        </div>
        <div>
          <label className="lbl">Fee</label>
          <p style={{ margin: '8px 0 0' }}>
            <b>{c.value ? inr(c.value) : 'No fee'}</b>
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
          await ws.act({ type: 'collab.updateOverview', id: c.id, ...v });
          ws.toast('Saved.');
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
      {c.refs.length ? (
        <ul className="list">
          {c.refs.map((r, i) => (
            <li className="sm" key={i}>
              <Icon name="link" size={15} />
              <a className="grow" href={r.u} target="_blank" rel="noopener noreferrer">
                {r.n}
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
            await ws.act({ type: 'collab.addReference', id: c.id, n: rn, u: ru });
            setRn('');
            setRu('');
          }}
        >
          Add
        </button>
      </div>
    </>
  );
}

function DeliverablesTab({ c }: { c: Collab }) {
  const ws = useWs();
  const f = useLegacyForm(deliverableAddSchema, { t: '', qty: '1', due: '', pub: '', pl: 'Instagram', rmax: '1' });
  return (
    <>
      {c.dels.map((x) => (
        <DeliverableRow key={x.id} c={c} id={x.id} />
      ))}
      <h4>Add a deliverable</h4>
      <form
        noValidate
        onSubmit={f.handleSubmit(
          async (v) => {
            await ws.act({ type: 'deliverable.add', collab: c.id, ...v });
            ws.toast('Added.');
            f.reset();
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

function DeliverableRow({ c, id }: { c: Collab; id: Id }) {
  const ws = useWs();
  const x = c.dels.find((d) => d.id === id)!;
  const [link, setLink] = useState(x.link);
  return (
    <div className="dl">
      <div className="row btw">
        <b className="sm">{x.t + (x.qty > 1 ? ' ×' + x.qty : '')}</b>
        <select
          className="in sm"
          aria-label={'Status of ' + x.t}
          value={x.st}
          onChange={async (e) => {
            const r = await ws.act({
              type: 'deliverable.setStatus',
              collab: c.id,
              id: x.id,
              st: e.target.value as DeliverableStatus,
            });
            ws.toast(r.allPublished ? 'All published. Time to invoice the balance.' : 'Updated.');
          }}
        >
          <Options list={DELIVERABLE_STATUSES} />
        </select>
      </div>
      <div className="xs mut" style={{ margin: '4px 0 8px' }}>
        {x.pl} · submit {x.due ? fmtDay(x.due) : '–'} · publish {x.pub ? fmtDay(x.pub) : '–'} · revisions {x.rev} of{' '}
        {x.rmax}
        {x.rev > x.rmax ? (
          <>
            {' '}
            <Badge text="Over the agreed limit" tone="bd" />
          </>
        ) : null}
      </div>
      {x.notes.length ? (
        <ul className="list">
          {x.notes.map((n, i) => (
            <li className="xs" key={i}>
              <span className="grow">Change requested: {n.t}</span>
              <span className="mut">{fmtDay(n.at)}</span>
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
            await ws.act({ type: 'deliverable.setLink', collab: c.id, id: x.id, link: val });
            ws.toast('Link saved.');
          }}
        >
          Save link
        </button>
        <button
          className="btn sm"
          type="button"
          onClick={() => ws.openModal(<ChangeRequestModal collab={c.id} id={x.id} />)}
        >
          Log change request
        </button>
      </div>
    </div>
  );
}

function TermsTab({ c }: { c: Collab }) {
  const ws = useWs();
  const s = usageStatus(c.usage, ws.now);
  const f = useLegacyForm(termsSchema, {
    scope: c.usage.scope,
    start: isoDate(c.usage.start),
    months: String(c.usage.months),
    excl: c.usage.excl,
    exclUntil: isoDate(c.usage.exclUntil),
    adv: String(c.terms.adv),
    days: String(c.terms.days),
  });
  return (
    <form
      noValidate
      onSubmit={f.handleSubmit(async (v) => {
        await ws.act({ type: 'collab.updateTerms', id: c.id, ...v });
        ws.toast('Saved.');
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
      <p className="sm mt">
        Rights end <b>{fmtDayLong(usageEnd(c.usage))}</b> <Badge text={s[0]} tone={s[1]} />
      </p>
      <div className="row mt">
        <button className="btn pri" type="submit">
          Save
        </button>
      </div>
    </form>
  );
}

function MoneyTab({ c }: { c: Collab }) {
  const ws = useWs();
  const { M } = ws;
  const invs = M.collabInvoices(c);
  return (
    <>
      <div className="kpis" style={{ gridTemplateColumns: 'repeat(2,1fr)' }}>
        <Kpi label="Agreed fee" value={inr(c.value)} sub="Before GST" />
        <Kpi label="Invoiced" value={inr(M.collabInvoiced(c))} sub={inr(M.collabUninvoiced(c)) + ' not invoiced'} />
        <Kpi label="Received" value={inr(M.collabPaid(c))} sub="After TDS" />
        <Kpi
          label="Barter"
          value={c.barter ? inr(c.barter.value) : '–'}
          sub={c.barter ? (c.barter.received ? 'Received' : 'Not received yet') : 'None recorded'}
        />
      </div>
      <div className="row mt">
        {c.terms.adv > 0 && c.value > 0 && !invs.some((i) => /advance/i.test(i.desc)) ? (
          <button
            className="btn"
            type="button"
            onClick={async () => {
              const r = await ws.act({ type: 'collab.invoiceAdvance', id: c.id });
              ws.toast('Invoice ' + r.invoiceNo + ' created.');
            }}
          >
            Invoice the {c.terms.adv}% advance
          </button>
        ) : null}
        {M.collabUninvoiced(c) > 0 ? (
          <button className="btn pri" type="button" onClick={() => ws.openModal(<InvoiceNewModal collabId={c.id} />)}>
            Invoice {inr(M.collabUninvoiced(c))}
          </button>
        ) : null}
      </div>
      <h4>Invoices</h4>
      {invs.length ? (
        <ul className="list">
          {invs.map((i) => (
            <li className="sm" key={i.id}>
              <span className="grow">
                <b>{i.no}</b> · {i.desc}
                <br />
                <span className="xs mut">
                  Due {fmtDay(i.due)} · received {inr(invoicePaid(i))} of {inr(invoiceNet(i))}
                </span>
              </span>
              <Badge text={M.status(i)} tone={invoiceTone(M.status(i))} />
              {invoiceBalance(i) > 0 ? (
                <button className="btn sm" type="button" onClick={() => ws.openModal(<PaymentModal id={i.id} />)}>
                  Record payment
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="sm mut">No invoices yet.</p>
      )}
      <BarterForm key={JSON.stringify(c.barter)} c={c} />
    </>
  );
}

function BarterForm({ c }: { c: Collab }) {
  const ws = useWs();
  const b = c.barter;
  const f = useLegacyForm(barterSchema, {
    item: b ? b.item : '',
    value: b ? String(b.value) : '',
    rec: !!(b && b.received),
  });
  return (
    <>
      <h4>Barter or products received</h4>
      <form
        noValidate
        onSubmit={f.handleSubmit(
          async (v) => {
            await ws.act({ type: 'collab.saveBarter', id: c.id, item: v.item, value: v.value, rec: v.rec });
            ws.toast('Barter saved.');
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
              onClick={async () => {
                await ws.act({ type: 'collab.clearBarter', id: c.id });
                ws.toast('Barter removed.');
              }}
            >
              Remove
            </button>
          ) : null}
        </div>
      </form>
    </>
  );
}
