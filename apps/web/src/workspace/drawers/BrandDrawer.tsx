import {
  brandEditSchema,
  CONTACT_CHANNELS,
  contactSchema,
  fmtDay,
  inr,
  invoiceBalance,
  invoicePaid,
  RELATIONSHIPS,
  SOURCES,
  sumBy,
  type Id,
} from '@grovyn/contracts';
import { useWs } from '../context';
import { useLegacyForm } from '../Modal';
import { Badge, DrawerHead, Options } from '../ui';
import { DealNewModal } from '../modals/deals';

export function BrandDrawer({ id }: { id: Id }) {
  const ws = useWs();
  const { S, M } = ws;
  const b = M.brand(id);
  if (!b) return null;
  const deals = S.deals.filter((d) => d.b === b.id);
  const cs = S.collabs.filter((c) => c.b === b.id);
  const invs = S.invoices.filter((i) => i.b === b.id);
  const logs = S.logs.filter((l) => l.b === b.id).sort((x, y) => y.at.getTime() - x.at.getTime());
  const outstanding = sumBy(invs, invoiceBalance);
  return (
    <>
      <DrawerHead
        kicker="BRAND"
        title={b.name}
        sub={[b.industry, b.city].filter(Boolean).join(' · ')}
        right={
          <button className="btn sm" type="button" onClick={() => ws.openModal(<DealNewModal brandId={b.id} />)}>
            New deal
          </button>
        }
        onClose={ws.closeDrawer}
      />
      <div className="row mt">
        <Badge text={'Paid you ' + inr(sumBy(invs, invoicePaid))} tone="ok" />
        <Badge text={'Outstanding ' + inr(outstanding)} tone={outstanding ? 'wn' : ''} />
      </div>
      <BrandForm key={b.id} id={b.id} />
      <h4>Contacts</h4>
      {b.contacts.length ? (
        <ul className="list">
          {b.contacts.map((c, i) => (
            <li className="sm" key={i}>
              <span className="grow">
                <b>{c.n}</b>
                <br />
                <span className="xs mut">
                  {c.ch}: {c.v}
                </span>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="sm mut">No contacts yet.</p>
      )}
      <ContactForm key={'c' + b.contacts.length} id={b.id} />
      <h4>Deals</h4>
      {deals.length ? (
        <ul className="list">
          {deals.map((d) => (
            <li
              className="sm"
              key={d.id}
              style={{ cursor: 'pointer' }}
              onClick={() => ws.openDrawer({ kind: 'deal', id: d.id })}
            >
              <span className="grow">{d.title}</span>
              <Badge text={d.stage} tone={d.stage === 'Won' ? 'ok' : ''} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="sm mut">No deals yet.</p>
      )}
      <h4>Collaborations</h4>
      {cs.length ? (
        <ul className="list">
          {cs.map((c) => (
            <li
              className="sm"
              key={c.id}
              style={{ cursor: 'pointer' }}
              onClick={() => ws.openDrawer({ kind: 'collab', id: c.id }, 'overview')}
            >
              <span className="grow">{c.title}</span>
              <Badge text={c.status} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="sm mut">None yet.</p>
      )}
      <h4>History</h4>
      {logs.length ? (
        <ul className="list">
          {logs.map((l, i) => (
            <li className="sm" key={i}>
              <span className="grow">
                <Badge text={l.type} /> {l.t}
              </span>
              <span className="xs mut">{fmtDay(l.at)}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="sm mut">Nothing logged yet.</p>
      )}
    </>
  );
}

function BrandForm({ id }: { id: Id }) {
  const ws = useWs();
  const b = ws.M.brand(id)!;
  const f = useLegacyForm(brandEditSchema, {
    rel: b.rel,
    source: b.source,
    industry: b.industry,
    city: b.city,
    notes: b.notes,
  });
  return (
    <form
      noValidate
      onSubmit={f.handleSubmit(async (v) => {
        await ws.act({ type: 'brand.update', id, ...v });
        ws.toast('Saved.');
      })}
    >
      <div className="f2">
        <div>
          <label className="lbl" htmlFor="b1">
            Relationship
          </label>
          <select className="in" id="b1" {...f.register('rel')}>
            <Options list={RELATIONSHIPS} />
          </select>
        </div>
        <div>
          <label className="lbl" htmlFor="b2">
            How you met
          </label>
          <select className="in" id="b2" {...f.register('source')}>
            <Options list={SOURCES} />
          </select>
        </div>
        <div>
          <label className="lbl" htmlFor="b3">
            Industry
          </label>
          <input className="in" id="b3" {...f.register('industry')} />
        </div>
        <div>
          <label className="lbl" htmlFor="b4">
            City
          </label>
          <input className="in" id="b4" {...f.register('city')} />
        </div>
      </div>
      <label className="lbl" htmlFor="b5">
        Notes (private)
      </label>
      <textarea className="in" id="b5" {...f.register('notes')} />
      <div className="row mt">
        <button className="btn pri" type="submit">
          Save
        </button>
      </div>
    </form>
  );
}

function ContactForm({ id }: { id: Id }) {
  const ws = useWs();
  const f = useLegacyForm(contactSchema, { n: '', ch: 'WhatsApp', v: '' });
  return (
    <form
      className="row"
      noValidate
      onSubmit={f.handleSubmit(
        (v) => ws.act({ type: 'brand.addContact', id, n: v.n, ch: v.ch, v: v.v }).then(() => undefined),
        (e) => ws.toast(String(Object.values(e)[0]?.message ?? ''), true)
      )}
    >
      <input className="in grow" placeholder="Name and role" aria-label="Contact name" {...f.register('n')} />
      <select className="in sm" aria-label="Channel" {...f.register('ch')}>
        <Options list={CONTACT_CHANNELS} />
      </select>
      <input
        className="in grow"
        placeholder="Number, email or handle"
        aria-label="Contact detail"
        {...f.register('v')}
      />
      <button className="btn sm" type="submit">
        Add
      </button>
    </form>
  );
}
