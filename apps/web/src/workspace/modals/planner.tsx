// Content idea editor (legacy planModal, WS L1478) on /me/content-plan. Saves send the item's version.
import type { PlanItem } from '@grovyn/api-client';
import { CONTENT_PLATFORMS, PLAN_STAGES, planSchema } from '@grovyn/contracts';
import { Icon } from '@grovyn/ui';
import { client, keys, useApi } from '../../api';
import { useWs } from '../context';
import { CancelButton, FormError, Modal, useLegacyForm } from '../Modal';
import { Options } from '../ui';
import { CONTENT_PLATFORM, PLAN_STAGE } from '../data/labels';
import { allPages, orNull } from '../data/server';

export function PlanModal({ id }: { id: string | null }) {
  const items = useApi(keys.of('listPlanItems'), () => client.listPlanItems({}));
  const collabs = useApi(keys.of('listCollaborations', 'active'), () =>
    allPages((cursor) =>
      client.listCollaborations({ query: { filter: 'active', limit: 100, ...(cursor ? { cursor } : {}) } })
    )
  );
  if (!items.data || !collabs.data) return null;
  const existing = id ? items.data.items.find((x) => x.id === id) : undefined;
  if (id && !existing) return null;
  return (
    <PlanForm
      it={existing ?? null}
      collabs={collabs.data.filter((c) => c.status !== 'CANCELLED').map((c) => ({ id: c.id, title: c.title }))}
    />
  );
}

function PlanForm({ it, collabs }: { it: PlanItem | null; collabs: { id: string; title: string }[] }) {
  const ws = useWs();
  const f = useLegacyForm(planSchema, {
    t: it?.title ?? '',
    st: (it ? PLAN_STAGE.label(it.stage) : 'Ideas') as (typeof PLAN_STAGES)[number],
    pl: (it ? CONTENT_PLATFORM.label(it.platform) : 'Instagram') as (typeof CONTENT_PLATFORMS)[number],
    date: it?.plannedOn ?? '',
    c: it?.collaboration?.id ?? '',
    cap: it?.caption ?? '',
    ref: it?.referenceUrl ?? '',
  });
  // A linked collaboration that is no longer active still shows, so saving does not silently unlink it.
  const options =
    it?.collaboration && !collabs.some((c) => c.id === it.collaboration!.id) ? [...collabs, it.collaboration] : collabs;
  return (
    <Modal
      title={it ? 'Edit content' : 'New idea'}
      onSubmit={f.handleSubmit(async (v) => {
        const body = {
          title: v.t.trim(),
          stage: PLAN_STAGE.code(v.st),
          platform: CONTENT_PLATFORM.code(v.pl),
          plannedOn: v.date || null,
          caption: orNull(v.cap),
          referenceUrl: orNull(v.ref),
          collaborationId: v.c || null,
        };
        try {
          const r = await ws.run(() =>
            it
              ? client.updatePlanItem({ id: it.id, body: { version: it.version, ...body } })
              : client.createPlanItem({ body })
          );
          const publishedNow = r.stage === 'PUBLISHED' && it?.stage !== 'PUBLISHED';
          ws.toast(publishedNow ? 'Published! Open it to add it to your portfolio.' : 'Saved.');
          ws.closeModal();
        } catch {
          /* the toast says why */
        }
      })}
      footer={
        <>
          {it ? (
            <button
              className="btn dng"
              type="button"
              style={{ marginRight: 'auto' }}
              onClick={async () => {
                try {
                  await ws.run(() => client.deletePlanItem({ id: it.id }));
                  ws.toast('Deleted.');
                  ws.closeModal();
                } catch {
                  /* the toast says why */
                }
              }}
            >
              Delete
            </button>
          ) : null}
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
            {options.map((c) => (
              <option key={c.id} value={c.id}>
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
      {it && it.stage === 'PUBLISHED' && !it.portfolioItemId ? (
        <div className="phase mt" style={{ marginBottom: 0 }}>
          <Icon name="star" />
          <span className="grow">Published. Show it off on your profile.</span>
          <button
            className="btn sm acc"
            type="button"
            onClick={async () => {
              try {
                await ws.run(() => client.planItemToPortfolio({ id: it.id, body: {} }));
                ws.closeModal();
                ws.toast('Added to your portfolio. Feature it to show it first.');
              } catch {
                /* the toast says why */
              }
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
