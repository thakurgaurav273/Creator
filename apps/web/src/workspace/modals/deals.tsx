import { useState } from 'react';
import type { Deal } from '@grovyn/api-client';
import {
  ACTIVE_STAGES,
  addDays,
  ENQUIRY_DECLINE_REASONS,
  isoDate,
  LOST_REASONS,
  brandNewSchema,
  dealNewSchema,
  wonSchema,
} from '@grovyn/contracts';
import { z } from 'zod';
import { client, keys, newKey, useApi } from '../../api';
import { useWs } from '../context';
import { CancelButton, FormError, Modal, useLegacyForm } from '../Modal';
import { confetti, Options } from '../ui';
import { useSetupCelebration } from './common';
import { CREATOR_SOURCE_LABELS, DECLINE_REASON, LOST_REASON, SOURCE, STAGE } from '../data/labels';
import { orNull, paiseOf, rupeesOf } from '../data/server';

/** The creator's settings (follow-up and payment defaults). */
export function useSettings() {
  return useApi(keys.of('getSettings'), () => client.getSettings({}));
}

export function EnquiryDeclineModal({ id }: { id: string }) {
  const ws = useWs();
  const inbox = useApi(keys.of('listInbox', 'NEW'), () => client.listInbox({ query: { status: 'NEW' } }));
  const r = inbox.data?.items.find((x) => x.id === id);
  const f = useLegacyForm(z.object({ r: z.string() }), { r: 'Not available on those dates' });
  return (
    <Modal
      title={'Decline ' + (r?.brand ?? 'this enquiry')}
      onSubmit={f.handleSubmit(async (v) => {
        await ws.run(() => client.declineEnquiry({ id, body: { reason: DECLINE_REASON.code(v.r) } }));
        ws.toast('Declined.');
        ws.closeModal();
      })}
      footer={
        <>
          <CancelButton />
          <button className="btn pri" type="submit">
            Decline
          </button>
        </>
      }
    >
      <p className="sm">
        The brand will not see your contact details. Telling us why helps us send you better matches.
      </p>
      <label className="lbl" htmlFor="ed1">
        Reason (optional, private)
      </label>
      <select className="in" id="ed1" {...f.register('r')}>
        <Options list={ENQUIRY_DECLINE_REASONS} />
      </select>
    </Modal>
  );
}

export function DealNewModal({ brandId }: { brandId: string | null }) {
  const settings = useSettings();
  const brand = useApi(keys.of('getBrand', brandId), () => client.getBrand({ id: brandId! }), { enabled: !!brandId });
  if (!settings.data || (brandId && !brand.data)) return null;
  return <DealNewForm brandName={brand.data?.name ?? ''} brandId={brandId} followDays={settings.data.followUpDays} />;
}

function DealNewForm({
  brandName,
  brandId,
  followDays,
}: {
  brandName: string;
  brandId: string | null;
  followDays: number;
}) {
  const ws = useWs();
  const celebrate = useSetupCelebration();
  const f = useLegacyForm(dealNewSchema, {
    brand: brandName,
    stage: 'Lead',
    next: isoDate(addDays(ws.now, followDays)),
    title: '',
    value: '',
  });
  return (
    <Modal
      title="New deal"
      onSubmit={f.handleSubmit(async (v) => {
        const sameBrand = brandId && v.brand.trim().toLowerCase() === brandName.trim().toLowerCase();
        await ws.run(() =>
          client.createDeal({
            body: {
              ...(sameBrand ? { brandId: brandId! } : { brandName: v.brand.trim() }),
              title: v.title.trim(),
              stage: STAGE.code(v.stage) as 'LEAD',
              nextFollowUpOn: v.next || null,
              valuePaise: paiseOf(v.value),
            },
          })
        );
        ws.toast('Deal added.');
        await celebrate();
        ws.closeModal();
        ws.closeDrawer();
        ws.go('deals');
      })}
      footer={
        <>
          <CancelButton />
          <button className="btn pri" type="submit">
            Add deal
          </button>
        </>
      }
    >
      <label className="lbl" htmlFor="nd1">
        Brand
      </label>
      <input className="in" id="nd1" list="brandlist" autoComplete="off" {...f.register('brand')} />
      <div className="f2">
        <div>
          <label className="lbl" htmlFor="nd2">
            Stage
          </label>
          <select className="in" id="nd2" {...f.register('stage')}>
            <Options list={ACTIVE_STAGES} />
          </select>
        </div>
        <div>
          <label className="lbl" htmlFor="nd3">
            Follow up on
          </label>
          <input className="in" id="nd3" type="date" {...f.register('next')} />
        </div>
        <div>
          <label className="lbl" htmlFor="nd4">
            Deal or idea
          </label>
          <input className="in" id="nd4" {...f.register('title')} />
        </div>
        <div>
          <label className="lbl" htmlFor="nd5">
            Value (₹, optional)
          </label>
          <input className="in" id="nd5" type="number" min={0} {...f.register('value')} />
        </div>
      </div>
      <FormError msg={f.error} />
    </Modal>
  );
}

export function WonModal({ id }: { id: string }) {
  const settings = useSettings();
  const deal = useApi(keys.of('getDeal', id), () => client.getDeal({ id }));
  if (!settings.data || !deal.data) return null;
  return <WonForm d={deal.data} payDays={settings.data.payWithinDays} />;
}

function WonForm({ d, payDays }: { d: Deal; payDays: number }) {
  const ws = useWs();
  const key = useState(newKey)[0];
  const f = useLegacyForm(wonSchema, {
    value: rupeesOf(d.valuePaise),
    title: d.title,
    dels: (d.servicesText || '')
      .split(/,| and /)
      .map((s) => s.trim())
      .filter(Boolean)
      .join('\n'),
    due: isoDate(addDays(ws.now, 7)),
    pub: '',
    adv: '50',
    days: String(payDays),
    scope: 'Organic on their pages',
    months: '3',
    bitem: '',
    bval: '',
    advinv: true,
  });
  return (
    <Modal
      title={'Confirm the deal: ' + d.brand.name}
      onSubmit={f.handleSubmit(async (v) => {
        const r = await ws.run(() =>
          client.winDeal({
            id: d.id,
            idempotencyKey: key,
            body: {
              version: d.version,
              agreedFeePaise: paiseOf(v.value) ?? 0,
              collaborationTitle: v.title.trim(),
              deliverables: v.dels,
              firstDueOn: v.due || null,
              publishByOn: v.pub || null,
              advancePct: Number(v.adv),
              payWithinDays: Number(v.days),
              usageScope: v.scope.trim(),
              usageMonths: Number(v.months),
              barterItem: orNull(v.bitem),
              barterValuePaise: paiseOf(v.bval),
              createAdvanceInvoice: !!v.advinv && Number(v.adv) > 0,
            },
          })
        );
        confetti();
        ws.toast('Deal won! Collaboration created.');
        ws.closeModal();
        ws.openDrawer({ kind: 'collab', id: r.collaboration.id }, 'dels');
      })}
      footer={
        <>
          <CancelButton />
          <button className="btn acc" type="submit">
            Confirm and start
          </button>
        </>
      }
    >
      <p className="sm mut">
        Write down what was agreed. Grovyn turns this into a collaboration with deliverables, payment tracking and usage
        rights.
      </p>
      <div className="f2">
        <div>
          <label className="lbl" htmlFor="w1">
            Agreed fee (₹, before GST)
          </label>
          <input className="in" id="w1" type="number" min={0} {...f.register('value')} />
        </div>
        <div>
          <label className="lbl" htmlFor="w2">
            Collaboration name
          </label>
          <input className="in" id="w2" {...f.register('title')} />
        </div>
      </div>
      <label className="lbl" htmlFor="w3">
        Deliverables, one per line (e.g. &quot;2 x Reel&quot;)
      </label>
      <textarea className="in" id="w3" {...f.register('dels')} />
      <div className="f2">
        <div>
          <label className="lbl" htmlFor="w4">
            First submission due
          </label>
          <input className="in" id="w4" type="date" {...f.register('due')} />
        </div>
        <div>
          <label className="lbl" htmlFor="w5">
            Publish by (optional)
          </label>
          <input className="in" id="w5" type="date" {...f.register('pub')} />
        </div>
        <div>
          <label className="lbl" htmlFor="w6">
            Advance
          </label>
          <select className="in" id="w6" {...f.register('adv')}>
            <option value="0">No advance</option>
            <option value="25">25%</option>
            <option value="50">50%</option>
            <option value="100">100% upfront</option>
          </select>
        </div>
        <div>
          <label className="lbl" htmlFor="w7">
            Pay within (days)
          </label>
          <input className="in" id="w7" type="number" min={0} {...f.register('days')} />
        </div>
        <div>
          <label className="lbl" htmlFor="w8">
            Usage rights
          </label>
          <input className="in" id="w8" {...f.register('scope')} />
        </div>
        <div>
          <label className="lbl" htmlFor="w9">
            For how many months
          </label>
          <input className="in" id="w9" type="number" min={0} {...f.register('months')} />
        </div>
        <div>
          <label className="lbl" htmlFor="w10">
            Barter or products, if any
          </label>
          <input className="in" id="w10" placeholder="e.g. Weekend stay for two" {...f.register('bitem')} />
        </div>
        <div>
          <label className="lbl" htmlFor="w11">
            Approximate barter value (₹)
          </label>
          <input className="in" id="w11" type="number" min={0} {...f.register('bval')} />
        </div>
      </div>
      <label className="row sm mt">
        <input type="checkbox" style={{ accentColor: 'var(--ink)' }} {...f.register('advinv')} /> Create the advance
        invoice now
      </label>
      <FormError msg={f.error} />
    </Modal>
  );
}

export function LostModal({ id, version }: { id: string; version: number }) {
  const ws = useWs();
  const f = useLegacyForm(z.object({ r: z.string() }), { r: 'No reply' });
  return (
    <Modal
      title="Mark as lost"
      onSubmit={f.handleSubmit(async (v) => {
        await ws.run(() => client.loseDeal({ id, body: { version, reason: LOST_REASON.code(v.r) } }));
        ws.closeModal();
      })}
      footer={
        <>
          <CancelButton />
          <button className="btn pri" type="submit">
            Mark as lost
          </button>
        </>
      }
    >
      <label className="lbl" htmlFor="lr">
        Why? (private)
      </label>
      <select className="in" id="lr" {...f.register('r')}>
        <Options list={LOST_REASONS} />
      </select>
    </Modal>
  );
}

export function BrandNewModal() {
  const ws = useWs();
  // A duplicate name is refused by the server (409), which the toast reports.
  const f = useLegacyForm(brandNewSchema, { n: '', i: '', c: '', s: 'My pitch' });
  return (
    <Modal
      title="Add a brand"
      onSubmit={f.handleSubmit(async (v) => {
        await ws.run(() =>
          client.createBrand({
            body: {
              name: v.n.trim(),
              industry: orNull(v.i),
              city: orNull(v.c),
              source: SOURCE.code(v.s) as never,
            },
          })
        );
        ws.toast('Brand added.');
        ws.closeModal();
        ws.go('brands');
      })}
      footer={
        <>
          <CancelButton />
          <button className="btn pri" type="submit">
            Add brand
          </button>
        </>
      }
    >
      <label className="lbl" htmlFor="nb1">
        Brand
      </label>
      <input className="in" id="nb1" {...f.register('n')} />
      <div className="f2">
        <div>
          <label className="lbl" htmlFor="nb2">
            Industry
          </label>
          <input className="in" id="nb2" {...f.register('i')} />
        </div>
        <div>
          <label className="lbl" htmlFor="nb3">
            City
          </label>
          <input className="in" id="nb3" {...f.register('c')} />
        </div>
      </div>
      <label className="lbl" htmlFor="nb4">
        How you met
      </label>
      <select className="in" id="nb4" {...f.register('s')}>
        <Options list={CREATOR_SOURCE_LABELS} />
      </select>
      <FormError msg={f.error} />
    </Modal>
  );
}
