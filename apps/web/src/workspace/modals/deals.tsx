import {
  ACTIVE_STAGES,
  ENQUIRY_DECLINE_REASONS,
  isoDate,
  LOST_REASONS,
  SOURCES,
  brandNewSchema,
  dealNewSchema,
  wonSchema,
  type Id,
} from '@grovyn/contracts';
import { z } from 'zod';
import { useWs } from '../context';
import { CancelButton, FormError, Modal, useLegacyForm } from '../Modal';
import { confetti, Options } from '../ui';
import { useSetupCelebration } from './common';

export function EnquiryDeclineModal({ id }: { id: Id }) {
  const ws = useWs();
  const r = ws.S.inbox.find((x) => x.id === id);
  const f = useLegacyForm(z.object({ r: z.string() }), { r: 'Not available on those dates' });
  if (!r) return null;
  return (
    <Modal
      title={'Decline ' + r.brand}
      onSubmit={f.handleSubmit(async (v) => {
        await ws.act({ type: 'enquiry.decline', id, reason: v.r });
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

export function DealNewModal({ brandId }: { brandId: Id | null }) {
  const ws = useWs();
  const celebrate = useSetupCelebration();
  const b = brandId ? ws.M.brand(brandId) : undefined;
  const f = useLegacyForm(dealNewSchema, {
    brand: b ? b.name : '',
    stage: 'Lead',
    next: isoDate(ws.M.addDays(ws.S.set.followDays)),
    title: '',
    value: '',
  });
  return (
    <Modal
      title="New deal"
      onSubmit={f.handleSubmit(async (v) => {
        const r = await ws.act({ type: 'deal.create', ...v });
        ws.toast('Deal added.');
        celebrate(r);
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

export function WonModal({ id }: { id: Id }) {
  const ws = useWs();
  const d = ws.M.deal(id)!;
  const f = useLegacyForm(wonSchema, {
    value: d.value ? String(d.value) : '',
    title: d.title,
    dels: (d.services || '')
      .split(/,| and /)
      .map((s) => s.trim())
      .filter(Boolean)
      .join('\n'),
    due: isoDate(ws.M.addDays(7)),
    pub: '',
    adv: '50',
    days: String(ws.S.set.payDays),
    scope: 'Organic on their pages',
    months: '3',
    bitem: '',
    bval: '',
    advinv: true,
  });
  return (
    <Modal
      title={'Confirm the deal: ' + ws.M.brandName(d.b)}
      onSubmit={f.handleSubmit(async (v) => {
        const r = await ws.act({ type: 'deal.win', id, ...v });
        confetti();
        ws.toast('Deal won! Collaboration created.');
        ws.closeModal();
        if (r.collabId) ws.openDrawer({ kind: 'collab', id: r.collabId }, 'dels');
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

export function LostModal({ id }: { id: Id }) {
  const ws = useWs();
  const f = useLegacyForm(z.object({ r: z.string() }), { r: 'No reply' });
  return (
    <Modal
      title="Mark as lost"
      onSubmit={f.handleSubmit(async (v) => {
        await ws.act({ type: 'deal.lose', id, reason: v.r });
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
  const f = useLegacyForm(
    brandNewSchema.refine((v) => !ws.S.brands.some((x) => x.name.toLowerCase() === v.n.trim().toLowerCase()), {
      path: ['n'],
      error: (iss) => 'You already have ' + String((iss.input as { n?: string })?.n ?? '').trim() + '.',
    }),
    { n: '', i: '', c: '', s: 'My pitch' }
  );
  return (
    <Modal
      title="Add a brand"
      onSubmit={f.handleSubmit(async (v) => {
        await ws.act({ type: 'brand.create', n: v.n, i: v.i, c: v.c, s: v.s });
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
        <Options list={SOURCES} />
      </select>
      <FormError msg={f.error} />
    </Modal>
  );
}
