// Profile checks on GET /admin/profiles: profiles in review, and published profiles edited since their last check.
// Publishing is the server's rule (the creator's consent and a reviewer), never a click-through here.
import type { ReactNode } from 'react';
import type { AdminProfileDetail, AdminProfileListItem } from '@grovyn/api-client';
import { Icon } from '../components/Icon';
import { Badge, DataTable, EmptyState, ModalShell } from '../components/Primitives';
import { Foot, ReasonModal, useSubmit } from '../components/Shared';
import { client, errorMessage, keys, useApi } from '../api';
import { useConsole } from '../console';
import { fD } from '../utils/helpers';

const PROFILE_CHECKS = [
  'Photo is appropriate and shows the creator or their brand mark',
  'No phone numbers or personal emails in the bio',
  'Social links match the person',
  'No misleading claims about verification or results',
];

const show = (v: unknown): string => (v == null || v === '' ? '–' : typeof v === 'string' ? v : JSON.stringify(v));
const when = (v: string | null): string => (v ? fD(new Date(v)) : '–');

export function ProfilesView() {
  const review = useApi(keys.of('listProfiles', 'IN_REVIEW'), () => client.listProfiles({ query: { status: 'IN_REVIEW', limit: 50 } }));
  const published = useApi(keys.of('listProfiles', 'PUBLISHED'), () => client.listProfiles({ query: { status: 'PUBLISHED', limit: 100 } }));
  if (review.isPending || published.isPending) return <p className="sm mut">Loading…</p>;
  if (!review.data || !published.data)
    return (
      <section className="card">
        <EmptyState title="We couldn't load the profile checks." sub={errorMessage(review.error ?? published.error)} />
      </section>
    );
  const list: AdminProfileListItem[] = [...review.data.items, ...published.data.items.filter((p) => p.unreviewedEdits > 0)];
  if (!list.length)
    return (
      <section className="card">
        <EmptyState title="No profiles waiting." />
      </section>
    );
  return (
    <>
      <div className="flag n">
        <Icon name="info" />
        <span>
          Approving an application and publishing a profile are separate steps. A profile goes public only after the creator
          consents and a reviewer checks it here.
        </span>
      </div>
      <div className="stack">
        {list.map((p) => (
          <ProfileCard key={p.id} item={p} />
        ))}
      </div>
    </>
  );
}

function ProfileCard({ item }: { item: AdminProfileListItem }) {
  const c = useConsole();
  const q = useApi(keys.of('getProfileForReview', item.id), () => client.getProfileForReview({ id: item.id }));
  const canDecide = c.can('decide');
  const d: AdminProfileDetail | undefined = q.data;
  const edited = item.unreviewedEdits > 0;
  const pending = d?.edits.filter((e) => !e.reviewedAt) ?? [];
  const p = d?.preview;
  return (
    <section className="card">
      <div className="g2">
        <div>
          <div className="mini">
            <div className="cv" />
            <div className="bd">
              <h3 style={{ marginTop: 6 }}>{item.displayName}</h3>
              <p className="xs mut">{[item.category, item.city].filter(Boolean).join(' · ') || 'No category or city yet'}</p>
              {p ? (
                <>
                  <p className="sm">{p.headline ?? 'No headline.'}</p>
                  <p className="xs mut">{p.about ?? ''}</p>
                  <div className="row" style={{ gap: 4 }}>
                    {p.socials.map((s) => (
                      <Badge key={s.url} text={`${s.platform} · ${s.handle ?? s.url}`} cls={s.ownership === 'OWNERSHIP_CHECKED' ? 'ok' : 'dash'} />
                    ))}
                  </div>
                </>
              ) : (
                <p className="sm mut">{q.isPending ? 'Loading the profile…' : errorMessage(q.error)}</p>
              )}
            </div>
          </div>
        </div>

        <div>
          <div className="row btw">
            <h2 style={{ margin: 0 }}>{item.displayName}</h2>
            {edited ? <Badge text="Edited after publishing" cls="wn" /> : <Badge text="In review" cls="in" />}
          </div>
          <p className="xs mut">{edited ? `Published ${when(item.publishedAt)}` : `Submitted ${when(item.submittedForReviewAt)}`}</p>

          {edited ? (
            <>
              <h4>What changed</h4>
              <DataTable
                headers={['Field', 'Before', 'After', 'When']}
                rows={pending.map((e) => ({
                  key: e.id,
                  cells: [
                    e.field,
                    <span className="mut" key="from">
                      {show(e.from)}
                    </span>,
                    <b key="to">{show(e.to)}</b>,
                    when(e.editedAt),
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
            {edited ? (
              <button className="btn acc" type="button" disabled={!canDecide || !d} onClick={() => c.openModal(<EditsFineModal id={item.id} name={item.displayName} />)}>
                Edits are fine
              </button>
            ) : (
              <button
                className="btn acc"
                type="button"
                disabled={!canDecide || !d}
                onClick={() => d && c.openModal(<PublishModal id={item.id} name={item.displayName} version={d.version} />)}
              >
                Publish profile
              </button>
            )}
            <button
              className="btn"
              type="button"
              disabled={!canDecide || !d}
              onClick={() => d && c.openModal(<ChangesModal id={item.id} name={item.displayName} version={d.version} />)}
            >
              Request changes
            </button>
            {item.status === 'PUBLISHED' && c.can('admin') && d ? (
              <button className="btn dng" type="button" onClick={() => c.openModal(<HideModal id={item.id} name={item.displayName} version={d.version} />)}>
                Unpublish
              </button>
            ) : null}
          </div>
        </div>
      </div>
    </section>
  );
}

function Confirm({ title, children, label, write, ok }: { title: string; children: ReactNode; label: string; write: () => Promise<unknown>; ok: string }) {
  const c = useConsole();
  const s = useSubmit(write, ok);
  return <ModalShell title={title} onClose={c.closeModal} onSubmit={() => void s.submit()} body={children} footer={<Foot busy={s.busy} label={label} cls="acc" />} />;
}

function PublishModal({ id, name, version }: { id: string; name: string; version: number }) {
  return (
    <Confirm title={`Publish ${name}'s profile`} label="Publish" ok={`${name}'s profile is public.`} write={() => client.approveProfile({ id, body: { version } })}>
      <p className="sm">The profile goes on the public directory and the creator is told.</p>
    </Confirm>
  );
}

function EditsFineModal({ id, name }: { id: string; name: string }) {
  return (
    <Confirm title={`Accept ${name}'s edits`} label="Edits are fine" ok="Edits marked as reviewed." write={() => client.markProfileEditsReviewed({ id })}>
      <p className="sm">The changes stay live. They are marked as checked and leave this list.</p>
    </Confirm>
  );
}

function ChangesModal({ id, name, version }: { id: string; name: string; version: number }) {
  return (
    <ReasonModal
      title={`Request changes from ${name}`}
      intro="The creator gets this message and edits the profile before sending it back."
      label="What needs to change"
      min={10}
      action="Send request"
      ok="Changes requested."
      write={(message) => client.requestProfileChanges({ id, body: { version, message } })}
    />
  );
}

function HideModal({ id, name, version }: { id: string; name: string; version: number }) {
  return (
    <ReasonModal
      title={`Unpublish ${name}'s profile`}
      intro="The profile leaves the public directory straight away. It is recorded in the audit log with your reason."
      label="Reason"
      action="Unpublish"
      cls="dng"
      ok="Profile unpublished."
      write={(reason) => client.hideProfile({ id, body: { version, reason } })}
    />
  );
}
