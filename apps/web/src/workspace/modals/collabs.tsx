import { changeRequestSchema, type Id } from '@grovyn/contracts';
import { useWs } from '../context';
import { CancelButton, FormError, Modal, useLegacyForm } from '../Modal';

export function ChangeRequestModal({ collab, id }: { collab: Id; id: Id }) {
  const ws = useWs();
  const c = ws.M.collab(collab);
  const x = c?.dels.find((d) => d.id === id);
  const f = useLegacyForm(changeRequestSchema, { t: '' });
  if (!c || !x) return null;
  return (
    <Modal
      title={'Log a change request: ' + x.t}
      onSubmit={f.handleSubmit(async (v) => {
        await ws.act({ type: 'deliverable.logRevision', collab, id, t: v.t });
        ws.closeModal();
      })}
      footer={
        <>
          <CancelButton />
          <button className="btn pri" type="submit">
            Log it
          </button>
        </>
      }
    >
      <p className="sm mut">
        Revisions used: {x.rev} of {x.rmax} agreed.
        {x.rev >= x.rmax ? ' This one is beyond what was agreed. You can ask to be paid for it.' : ''}
      </p>
      <label className="lbl" htmlFor="rv1">
        What did they ask for?
      </label>
      <textarea className="in" id="rv1" {...f.register('t')} />
      <FormError msg={f.error} />
    </Modal>
  );
}
