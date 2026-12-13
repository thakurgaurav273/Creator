import type { ConsoleState, CreatorRecord } from '../types';
import { fD } from '../utils/helpers';
import { Icon } from '../components/Icon';
import {
  Badge,
  DataTable,
  EmptyState,
  MiniProfile,
  StatusBadge,
  VerTable,
} from '../components/Primitives';

const PROFILE_CHECKS = [
  'Photo is appropriate and shows the creator or their brand mark',
  'No phone numbers or personal emails in the bio',
  'Social links match the person',
  'No misleading claims about verification or results',
];

export function ProfilesView({
  state,
  canDecide,
  canAdmin,
  onPublish,
  onAcceptEdits,
  onRequestChanges,
  onUnpublish,
}: {
  state: ConsoleState;
  canDecide: boolean;
  canAdmin: boolean;
  onPublish: (c: CreatorRecord) => void;
  onAcceptEdits: (c: CreatorRecord) => void;
  onRequestChanges: (c: CreatorRecord) => void;
  onUnpublish: (c: CreatorRecord) => void;
}) {
  const list = state.creators.filter((c) => c.status === 'IN_REVIEW' || c.edits.length > 0);

  if (!list.length) {
    return (
      <section className="card">
        <EmptyState title="No profiles waiting." />
      </section>
    );
  }

  return (
    <>
      <div className="flag n">
        <Icon name="info" />
        <span>
          Approving an application and publishing a profile are separate steps. A profile goes
          public only after the creator consents and a reviewer checks it here.
        </span>
      </div>

      <div className="stack">
        {list.map((c) => (
          <section className="card" key={c.id}>
            <div className="g2">
              <div>
                <MiniProfile creator={c} />
                <h4>Verification states</h4>
                <VerTable creator={c} />
              </div>

              <div>
                <div className="row btw">
                  <h2 style={{ margin: 0 }}>{c.name}</h2>
                  {c.edits.length > 0 ? (
                    <Badge text="Edited after publishing" cls="wn" />
                  ) : (
                    <StatusBadge status={c.status} />
                  )}
                </div>

                {c.edits.length > 0 ? (
                  <>
                    <h4>What changed</h4>
                    <DataTable
                      headers={['Field', 'Before', 'After', 'When']}
                      rows={c.edits.map((e, i) => ({
                        key: i,
                        cells: [
                          e.f,
                          <span className="mut" key="from">
                            {e.from}
                          </span>,
                          <b key="to">{e.to}</b>,
                          fD(e.at),
                        ],
                      }))}
                    />
                  </>
                ) : (
                  <>
                    <h4>Check before publishing</h4>
                    <div className="rub">
                      {PROFILE_CHECKS.map((r) => (
                        <label key={r}>
                          <input type="checkbox" />
                          {r}
                        </label>
                      ))}
                    </div>
                  </>
                )}

                <div className="row mt">
                  {c.edits.length > 0 ? (
                    <button
                      className="btn acc"
                      type="button"
                      disabled={!canDecide}
                      onClick={() => onAcceptEdits(c)}
                    >
                      Edits are fine
                    </button>
                  ) : (
                    <button
                      className="btn acc"
                      type="button"
                      disabled={!canDecide}
                      onClick={() => onPublish(c)}
                    >
                      Publish profile
                    </button>
                  )}
                  <button
                    className="btn"
                    type="button"
                    disabled={!canDecide}
                    onClick={() => onRequestChanges(c)}
                  >
                    Request changes
                  </button>
                  {c.status === 'PUBLISHED' && canAdmin && (
                    <button
                      className="btn dng"
                      type="button"
                      onClick={() => onUnpublish(c)}
                    >
                      Unpublish
                    </button>
                  )}
                </div>
              </div>
            </div>
          </section>
        ))}
      </div>
    </>
  );
}
