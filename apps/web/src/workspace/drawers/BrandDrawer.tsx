// Brand drawer (legacy openBrand, WS L1262–1320) on /me/brands/{id}, its summary, contacts, deals and
// collaborations. "Paid you" and "Outstanding" are the server's numbers (GET /me/brands/{id}/summary).
import type { Brand } from '@grovyn/api-client';
import { brandEditSchema, CONTACT_CHANNELS, contactSchema, fmtDay, RELATIONSHIPS } from '@grovyn/contracts';
import { client, keys, useApi } from '../../api';
import { ContactEditModal, RemoveButton } from '../modals/manage';
import { useWs } from '../context';
import { useLegacyForm } from '../Modal';
import { Badge, DrawerHead, Options } from '../ui';
import { DealNewModal } from '../modals/deals';
import {
  ACTIVITY,
  COLLAB_STATUS,
  CONTACT_CHANNEL,
  CREATOR_SOURCE_LABELS,
  RELATIONSHIP,
  SOURCE,
  STAGE,
} from '../data/labels';
import { allPages, at, money, orNull } from '../data/server';

export function BrandDrawer({ id }: { id: string }) {
  const ws = useWs();
  const q = useApi(keys.of('getBrand', id), () => client.getBrand({ id }));
  const sum = useApi(keys.of('getBrandSummary', id), () => client.getBrandSummary({ id }));
  const contacts = useApi(keys.of('listBrandContacts', id), () => client.listBrandContacts({ id }));
  const deals = useApi(keys.of('listDeals', 'brand', id), () =>
    allPages((cursor) =>
      client.listDeals({ query: { filter: 'all', brandId: id, limit: 100, ...(cursor ? { cursor } : {}) } })
    )
  );
  const collabs = useApi(keys.of('listCollaborations', 'brand', id), () =>
    allPages((cursor) =>
      client.listCollaborations({ query: { filter: 'all', brandId: id, limit: 100, ...(cursor ? { cursor } : {}) } })
    )
  );
  const dealIds = (deals.data ?? []).map((d) => d.id);
  const history = useApi(
    keys.of('listDealActivities', 'brand', id, dealIds),
    async () => {
      const lists = await Promise.all(dealIds.map((d) => client.listDealActivities({ id: d })));
      return lists
        .flatMap((l) => l.items)
        .filter((a) => a.body)
        .sort((x, y) => y.at.localeCompare(x.at))
        .slice(0, 30);
    },
    { enabled: !!deals.data }
  );
  const b = q.data;
  if (!b)
    return (
      <DrawerHead
        kicker="BRAND"
        title={q.isError ? 'This brand is not available.' : 'Loading…'}
        onClose={ws.closeDrawer}
      />
    );
  const s = sum.data;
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
      {s ? (
        <div className="row mt">
          <Badge text={'Paid you ' + money(s.paidPaise)} tone="ok" />
          <Badge text={'Outstanding ' + money(s.outstandingPaise)} tone={s.outstandingPaise ? 'wn' : ''} />
        </div>
      ) : null}
      <BrandForm key={b.id + b.version} b={b} />
      <div className="row">
        <RemoveButton
          label="Delete brand"
          ask={`Delete ${b.name}? A brand with deals or collaborations cannot be deleted.`}
          done="Brand deleted."
          write={() => client.deleteBrand({ id: b.id })}
          after={ws.closeDrawer}
        />
      </div>
      <h4>Contacts</h4>
      {contacts.data?.items.length ? (
        <ul className="list">
          {contacts.data.items.map((c) => (
            <li className="sm" key={c.id}>
              <span className="grow">
                <b>{c.name}</b>
                {c.role ? ' · ' + c.role : ''}
                <br />
                <span className="xs mut">
                  {CONTACT_CHANNEL.label(c.channel)}: {c.value}
                </span>
              </span>
              <button className="btn sm gh" type="button" onClick={() => ws.openModal(<ContactEditModal x={c} />)}>
                Edit
              </button>
              <RemoveButton
                ask={`Remove ${c.name} from this brand?`}
                done="Contact removed."
                write={() => client.deleteBrandContact({ id: c.id })}
              />
            </li>
          ))}
        </ul>
      ) : (
        <p className="sm mut">No contacts yet.</p>
      )}
      <ContactForm key={'c' + (contacts.data?.items.length ?? 0)} id={b.id} />
      <h4>Deals</h4>
      {deals.data?.length ? (
        <ul className="list">
          {deals.data.map((d) => (
            <li
              className="sm"
              key={d.id}
              style={{ cursor: 'pointer' }}
              onClick={() => ws.openDrawer({ kind: 'deal', id: d.id })}
            >
              <span className="grow">{d.title}</span>
              <Badge text={STAGE.label(d.stage)} tone={d.stage === 'WON' ? 'ok' : ''} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="sm mut">{deals.isPending ? 'Loading…' : 'No deals yet.'}</p>
      )}
      <h4>Collaborations</h4>
      {collabs.data?.length ? (
        <ul className="list">
          {collabs.data.map((c) => (
            <li
              className="sm"
              key={c.id}
              style={{ cursor: 'pointer' }}
              onClick={() => ws.openDrawer({ kind: 'collab', id: c.id }, 'overview')}
            >
              <span className="grow">{c.title}</span>
              <Badge text={COLLAB_STATUS.label(c.status)} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="sm mut">{collabs.isPending ? 'Loading…' : 'None yet.'}</p>
      )}
      <h4>History</h4>
      {history.data?.length ? (
        <ul className="list">
          {history.data.map((l) => (
            <li className="sm" key={l.id}>
              <span className="grow">
                <Badge text={ACTIVITY.label(l.kind)} /> {l.body}
              </span>
              <span className="xs mut">{fmtDay(at(l.at))}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="sm mut">Nothing logged yet.</p>
      )}
    </>
  );
}

function BrandForm({ b }: { b: Brand }) {
  const ws = useWs();
  const f = useLegacyForm(brandEditSchema, {
    rel: RELATIONSHIP.label(b.relationship) as (typeof RELATIONSHIPS)[number],
    source: SOURCE.label(b.source) as never,
    industry: b.industry ?? '',
    city: b.city ?? '',
    notes: b.notes ?? '',
  });
  return (
    <form
      noValidate
      onSubmit={f.handleSubmit(async (v) => {
        try {
          await ws.run(() =>
            client.updateBrand({
              id: b.id,
              body: {
                version: b.version,
                relationship: RELATIONSHIP.code(v.rel),
                ...(b.source === 'GROVYN_ENQUIRY' ? {} : { source: SOURCE.code(v.source) as never }),
                industry: orNull(v.industry),
                city: orNull(v.city),
                notes: orNull(v.notes),
              },
            })
          );
          ws.toast('Saved.');
        } catch {
          /* the toast says why */
        }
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
          <select className="in" id="b2" disabled={b.source === 'GROVYN_ENQUIRY'} {...f.register('source')}>
            <Options list={b.source === 'GROVYN_ENQUIRY' ? ['Grovyn enquiry'] : CREATOR_SOURCE_LABELS} />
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

function ContactForm({ id }: { id: string }) {
  const ws = useWs();
  const f = useLegacyForm(contactSchema, { n: '', ch: 'WhatsApp', v: '' });
  return (
    <form
      className="row"
      noValidate
      onSubmit={f.handleSubmit(
        async (v) => {
          try {
            await ws.run(() =>
              client.createBrandContact({
                id,
                body: { name: v.n.trim(), channel: CONTACT_CHANNEL.code(v.ch), value: v.v.trim() },
              })
            );
            ws.toast('Contact added.');
          } catch {
            /* the toast says why */
          }
        },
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
