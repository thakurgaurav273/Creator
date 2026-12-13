import {
  COLLAB_REQUEST_BUDGETS,
  COLLAB_REQUEST_TYPES,
  collabRequestSchema,
  connectSchema,
  type Id,
} from '@grovyn/contracts';
import { z } from 'zod';
import { useWs } from '../context';
import { CancelButton, FormError, Modal, useLegacyForm } from '../Modal';
import { Options } from '../ui';

export function ConnectModal({ id }: { id: Id }) {
  const ws = useWs();
  const p = ws.M.person(id)!;
  const f = useLegacyForm(connectSchema, { note: '' });
  return (
    <Modal
      title={'Connect with ' + p.name}
      onSubmit={f.handleSubmit(async (v) => {
        await ws.act({ type: 'connection.request', to: id, note: v.note });
        ws.toast('Request sent to ' + p.name + '.');
        ws.closeModal();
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
        Connections help you find people to work with. {p.name.split(' ')[0]} can accept or decline.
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
      <p className="xs mut">You can send up to 20 connection requests a day.</p>
    </Modal>
  );
}

export function CollabRequestModal({ id }: { id: Id }) {
  const ws = useWs();
  const p = ws.M.person(id)!;
  const f = useLegacyForm(collabRequestSchema, {
    type: COLLAB_REQUEST_TYPES[0],
    idea: '',
    when: '',
    budget: COLLAB_REQUEST_BUDGETS[0],
  });
  return (
    <Modal
      title={'Collaboration request to ' + p.name}
      onSubmit={f.handleSubmit(async (v) => {
        await ws.act({
          type: 'collabRequest.send',
          to: id,
          kind: v.type,
          idea: v.idea,
          when: v.when,
          budget: v.budget,
        });
        ws.toast('Collaboration request sent.');
        ws.closeModal();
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

export function AcceptCollabRequestModal({ id }: { id: Id }) {
  const ws = useWs();
  const r = ws.S.creq.find((x) => x.id === id)!;
  const p = ws.M.person(r.who)!;
  const f = useLegacyForm(z.object({ track: z.boolean() }), { track: true });
  return (
    <Modal
      title={'Accept ' + p.name + "'s idea"}
      onSubmit={f.handleSubmit(async (v) => {
        const res = await ws.act({ type: 'collabRequest.accept', id, track: v.track });
        ws.closeModal();
        if (res.collabId) {
          ws.toast('Accepted. Collaboration created.');
          ws.openDrawer({ kind: 'collab', id: res.collabId }, 'dels');
        } else ws.toast('Accepted.');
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
        {p.name.split(' ')[0]} will be told you accepted. Exchange contact details when you are ready.
      </p>
    </Modal>
  );
}
