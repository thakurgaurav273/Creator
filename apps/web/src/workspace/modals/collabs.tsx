import type { Deliverable } from '@grovyn/api-client';
import { changeRequestSchema } from '@grovyn/contracts';
import { client } from '../../api';
import { useWs } from '../context';
import { CancelButton, FormError, Modal, useLegacyForm } from '../Modal';

/** Logs a brand's change request on a deliverable (POST /me/deliverables/{id}/revisions). */
export function ChangeRequestModal({ x }: { x: Deliverable }) {
  const ws = useWs();
  const f = useLegacyForm(changeRequestSchema, { t: '' });
  return (
    <Modal
      title={'Log a change request: ' + x.title}
      onSubmit={f.handleSubmit(async (v) => {
        try {
          await ws.run(() => client.requestDeliverableChanges({ id: x.id, body: { note: v.t.trim() } }));
          ws.closeModal();
        } catch {
          /* the toast says why */
        }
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
        Revisions used: {x.revisionsUsed} of {x.revisionLimit} agreed.
        {x.revisionsUsed >= x.revisionLimit
          ? ' This one is beyond what was agreed. You can ask to be paid for it.'
          : ''}
      </p>
      <label className="lbl" htmlFor="rv1">
        What did they ask for?
      </label>
      <textarea className="in" id="rv1" {...f.register('t')} />
      <FormError msg={f.error} />
    </Modal>
  );
}
