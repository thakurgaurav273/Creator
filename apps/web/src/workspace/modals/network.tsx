// Network modals (legacy connModal, creqModal, acceptCreq; WS L1556–1600) on /me/connection-requests and
// /me/collab-requests. Requests go to a creator by profile slug.
import type { CollabRequest } from '@grovyn/api-client';
import {
  COLLAB_BUDGET_LABELS,
  COLLAB_BUDGETS,
  COLLAB_REQUEST_BUDGETS,
  COLLAB_REQUEST_KIND_LABELS,
  COLLAB_REQUEST_KINDS,
  COLLAB_REQUEST_TYPES,
  collabRequestSchema,
  connectSchema,
} from '@grovyn/contracts';
import { z } from 'zod';
import { client } from '../../api';
import { useWs } from '../context';
import { CancelButton, FormError, Modal, useLegacyForm } from '../Modal';
import { Options } from '../ui';
import { orNull } from '../data/server';

export interface PersonRef {
  slug: string;
  displayName: string;
}

export function ConnectModal({ p }: { p: PersonRef }) {
  const ws = useWs();
  const f = useLegacyForm(connectSchema, { note: '' });
  return (
    <Modal
      title={'Connect with ' + p.displayName}
      onSubmit={f.handleSubmit(async (v) => {
        try {
          await ws.run(() => client.sendConnectionRequest({ body: { slug: p.slug, note: orNull(v.note) } }));
          ws.toast('Request sent to ' + p.displayName + '.');
          ws.closeModal();
        } catch {
          /* the toast says why */
        }
      })}
      footer={
        <>
          <CancelButton />
          <button className="btn pri" type="submit">
            Send request
          </button>
        </>
      }
    >
      <p className="sm mut">
        Connections help you find people to work with. {p.displayName.split(' ')[0]} can accept or decline.
      </p>
      <label className="lbl" htmlFor="cm1">
        Add a note (optional)
      </label>
      <textarea
        className="in"
        id="cm1"
        maxLength={200}
        placeholder="Say why you would like to connect."
        {...f.register('note')}
      />
    </Modal>
  );
}

export function CollabRequestModal({ p }: { p: PersonRef }) {
  const ws = useWs();
  const f = useLegacyForm(collabRequestSchema, {
    type: COLLAB_REQUEST_TYPES[0],
    idea: '',
    when: '',
    budget: COLLAB_REQUEST_BUDGETS[0],
  });
  return (
    <Modal
      title={'Collaboration request to ' + p.displayName}
      onSubmit={f.handleSubmit(async (v) => {
        try {
          await ws.run(() =>
            client.sendCollabRequest({
              body: {
                slug: p.slug,
                kind: COLLAB_REQUEST_KINDS.find((k) => COLLAB_REQUEST_KIND_LABELS[k] === v.type),
                idea: v.idea.trim(),
                timing: orNull(v.when),
                budget: COLLAB_BUDGETS.find((k) => COLLAB_BUDGET_LABELS[k] === v.budget),
              },
            })
          );
          ws.toast('Collaboration request sent.');
          ws.closeModal();
        } catch {
          /* the toast says why */
        }
      })}
      footer={
        <>
          <CancelButton />
          <button className="btn pri" type="submit">
            Send request
          </button>
        </>
      }
    >
      <label className="lbl" htmlFor="cq1">
        What kind of collaboration?
      </label>
      <select className="in" id="cq1" {...f.register('type')}>
        <Options list={COLLAB_REQUEST_TYPES} />
      </select>
      <label className="lbl" htmlFor="cq2">
        Your idea
      </label>
      <textarea className="in" id="cq2" maxLength={600} {...f.register('idea')} />
      <div className="f2">
        <div>
          <label className="lbl" htmlFor="cq3">
            When
          </label>
          <input className="in" id="cq3" placeholder="e.g. Next month" {...f.register('when')} />
        </div>
        <div>
          <label className="lbl" htmlFor="cq4">
            Budget
          </label>
          <select className="in" id="cq4" {...f.register('budget')}>
            <Options list={COLLAB_REQUEST_BUDGETS} />
          </select>
        </div>
      </div>
      <FormError msg={f.error} />
    </Modal>
  );
}

export function AcceptCollabRequestModal({ r }: { r: CollabRequest }) {
  const ws = useWs();
  const f = useLegacyForm(z.object({ track: z.boolean() }), { track: true });
  return (
    <Modal
      title={'Accept ' + r.person.displayName + "'s idea"}
      onSubmit={f.handleSubmit(async (v) => {
        try {
          const res = await ws.run(() => client.acceptCollabRequest({ id: r.id, body: { track: v.track } }));
          ws.closeModal();
          if (res.collaborationId) {
            ws.toast('Accepted. Collaboration created.');
            ws.openDrawer({ kind: 'collab', id: res.collaborationId }, 'dels');
          } else ws.toast('Accepted.');
        } catch {
          /* the toast says why */
        }
      })}
      footer={
        <>
          <CancelButton />
          <button className="btn acc" type="submit">
            Accept
          </button>
        </>
      }
    >
      <p className="sm">{r.idea}</p>
      <label className="row sm mt">
        <input type="checkbox" style={{ accentColor: 'var(--ink)' }} {...f.register('track')} /> Track it as a
        collaboration in my workspace
      </label>
      <p className="xs mut mt">
        {r.person.displayName.split(' ')[0]} will be told you accepted. Exchange contact details when you are ready.
      </p>
    </Modal>
  );
}
