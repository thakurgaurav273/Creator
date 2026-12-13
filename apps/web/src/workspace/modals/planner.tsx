import { CONTENT_PLATFORMS, isoDate, PLAN_STAGES, planSchema, type Id } from '@grovyn/contracts';
import { Icon } from '@grovyn/ui';
import { useWs } from '../context';
import { CancelButton, FormError, Modal, useLegacyForm } from '../Modal';
import { Options } from '../ui';

export function PlanModal({ id }: { id: Id | null }) {
  const ws = useWs();
  const { S } = ws;
  const existing = id ? S.plan.find((x) => x.id === id) : undefined;
  const isNew = !existing;
  const it = existing ?? {
    id: 0,
    t: '',
    st: 'Ideas',
    pl: 'Instagram',
    date: null,
    cap: '',
    ref: '',
    c: null,
    inPortfolio: false,
  };
  const cs = S.collabs.filter((c) => c.status !== 'Cancelled');
  const f = useLegacyForm(planSchema, {
    t: it.t,
    st: it.st,
    pl: it.pl,
    date: isoDate(it.date),
    c: it.c ? String(it.c) : '',
    cap: it.cap,
    ref: it.ref,
  });
  return (
    <Modal
      title={isNew ? 'New idea' : 'Edit content'}
      onSubmit={f.handleSubmit(async (v) => {
        const r = await ws.act({ type: 'plan.save', id: existing ? existing.id : null, ...v });
        ws.toast(r.publishedNow ? 'Published! Open it to add it to your portfolio.' : 'Saved.');
        ws.closeModal();
      })}
      footer={
        <>
          {isNew ? null : (
            <button
              className="btn dng"
              type="button"
              style={{ marginRight: 'auto' }}
              onClick={async () => {
                await ws.act({ type: 'plan.delete', id: it.id });
                ws.closeModal();
              }}
            >
              Delete
            </button>
          )}
          <CancelButton />
          <button className="btn pri" type="submit">
            Save
          </button>
        </>
      }
    >
      <label className="lbl" htmlFor="pl1">
        Title
      </label>
      <input className="in" id="pl1" {...f.register('t')} />
      <div className="f2">
        <div>
          <label className="lbl" htmlFor="pl2">
            Stage
          </label>
          <select className="in" id="pl2" {...f.register('st')}>
            <Options list={PLAN_STAGES} />
          </select>
        </div>
        <div>
          <label className="lbl" htmlFor="pl3">
            Platform
          </label>
          <select className="in" id="pl3" {...f.register('pl')}>
            <Options list={CONTENT_PLATFORMS} />
          </select>
        </div>
        <div>
          <label className="lbl" htmlFor="pl4">
            Publish date
          </label>
          <input className="in" id="pl4" type="date" {...f.register('date')} />
        </div>
        <div>
          <label className="lbl" htmlFor="pl5">
            For a brand collaboration (optional)
          </label>
          <select className="in" id="pl5" {...f.register('c')}>
            <option value="">None</option>
            {cs.map((c) => (
              <option key={c.id} value={String(c.id)}>
                {c.title}
              </option>
            ))}
          </select>
        </div>
      </div>
      <label className="lbl" htmlFor="pl6">
        Caption draft
      </label>
      <textarea className="in" id="pl6" {...f.register('cap')} />
      <label className="lbl" htmlFor="pl7">
        Reference link
      </label>
      <input className="in" id="pl7" placeholder="Inspiration, script, drive folder" {...f.register('ref')} />
      {!isNew && it.st === 'Published' && !it.inPortfolio ? (
        <div className="phase mt" style={{ marginBottom: 0 }}>
          <Icon name="star" />
          <span className="grow">Published. Show it off on your profile.</span>
          <button
            className="btn sm acc"
            type="button"
            onClick={async () => {
              await ws.act({ type: 'plan.toPortfolio', id: it.id });
              ws.closeModal();
              ws.toast('Added to your portfolio. Feature it to show it first.');
            }}
          >
            Add to portfolio
          </button>
        </div>
      ) : null}
      <FormError msg={f.error} />
    </Modal>
  );
}
