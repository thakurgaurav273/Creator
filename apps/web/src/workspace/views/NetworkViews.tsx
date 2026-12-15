// Discover creators, My network and Collaboration requests (legacy WS L1112–1240) on /me/network/discover,
// /me/connections, /me/connection-requests, /me/saved, /me/blocks and /me/collab-requests. Search and filters run
// on the server and only show approved, published profiles.
import { Link } from 'react-router';
import { useInfiniteQuery } from '@tanstack/react-query';
import type { DiscoverCard, NetworkPerson } from '@grovyn/api-client';
import { relDay } from '@grovyn/contracts';
import { Icon } from '@grovyn/ui';
import { client, errorMessage, keys, useApi } from '../../api';
import { useWs, type WorkspaceUi } from '../context';
import { ConfirmModal } from '../Modal';
import { Badge, Empty, Head, Seg } from '../ui';
import { Avatar, ConnectButton, placeOf, useNetwork, type Relationship } from '../drawers/PersonDrawer';
import { AcceptCollabRequestModal, CollabRequestModal } from '../modals/network';
import { allPages, at } from '../data/server';

const PAGE = 12;
const OPEN_TYPE = 'creator-collaborations';

/** A creator card: from Discover (with relationship) or from a network list (relationship given by the list). */
function PersonCard({
  p,
  rel,
  incomingId,
  saved,
}: {
  p: Pick<DiscoverCard, 'slug' | 'displayName' | 'headline' | 'category' | 'location' | 'avatar' | 'availability'> & {
    id: string;
    platforms?: string[];
    allows: { connections: boolean; collabRequests: boolean };
  };
  rel: Relationship;
  incomingId: string | null;
  saved: boolean;
}) {
  const ws = useWs();
  const ref = { slug: p.slug, displayName: p.displayName };
  return (
    <article className="card pc">
      <div className="cv" style={{ background: 'var(--sf2, #efe9dc)' }} />
      <div className="b">
        <div className="row btw" style={{ alignItems: 'flex-end' }}>
          <Avatar name={p.displayName} avatar={p.avatar} />
          <button
            className="btn sm gh"
            type="button"
            aria-pressed={saved}
            aria-label={(saved ? 'Unsave ' : 'Save ') + p.displayName}
            onClick={() =>
              void ws
                .run(async () => {
                  if (saved) await client.unsaveCreator({ id: p.id });
                  else await client.saveCreator({ body: { slug: p.slug } });
                })
                .then(() => ws.toast(saved ? 'Removed from saved.' : 'Saved.'))
                .catch(() => undefined)
            }
          >
            {saved ? '★ Saved' : '☆ Save'}
          </button>
        </div>
        <h3 style={{ marginTop: 4 }}>{p.displayName}</h3>
        <p className="xs mut" style={{ margin: 0 }}>
          {[p.category?.label, placeOf(p.location)].filter(Boolean).join(' · ')}
        </p>
        {p.headline ? (
          <p className="sm" style={{ margin: 0 }}>
            {p.headline}
          </p>
        ) : null}
        <div className="row">
          {(p.platforms ?? []).map((x) => (
            <Badge key={x} text={x} />
          ))}
          {p.allows.collabRequests ? <Badge text="Open to collaborations" tone="ok" /> : null}
        </div>
        <div className="row" style={{ marginTop: 'auto', paddingTop: 8 }}>
          <ConnectButton p={ref} rel={rel} incomingId={incomingId} canConnect={p.allows.connections} />
          <button className="btn sm" type="button" onClick={() => ws.openDrawer({ kind: 'person', slug: p.slug })}>
            View
          </button>
        </div>
      </div>
    </article>
  );
}

export function DiscoverView() {
  const ws = useWs();
  const { ui } = ws;
  const query: Record<string, string> = {};
  if (ui.dq.trim()) query.q = ui.dq.trim();
  if (ui.dcat) query.cat = ui.dcat;
  if (ui.dcity) query.city = ui.dcity;
  if (ui.dlang) query.lang = ui.dlang;
  if (ui.dplat) query.plat = ui.dplat;
  if (ui.dopen) query.type = OPEN_TYPE;
  const sort = ui.dsort === 'name' ? 'name' : query.q ? 'relevance' : 'new';
  const qKey = JSON.stringify(query) + sort;
  const list = useInfiniteQuery({
    queryKey: ['discoverCreators', qKey],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      client.discoverCreators({ query: { ...query, sort, limit: PAGE, ...(pageParam ? { cursor: pageParam } : {}) } as never }),
    getNextPageParam: (p) => p.nextCursor ?? undefined,
  });
  const facets = useApi(keys.of('getDirectoryFacets', 'workspace'), () => client.getDirectoryFacets({}), {
    staleTime: 300_000,
  });
  const F = facets.data;
  const items = list.data?.pages.flatMap((p) => p.items) ?? [];
  const labelOf = (key: 'dcat' | 'dcity' | 'dlang' | 'dplat', v: string) => {
    const opts =
      key === 'dcat' ? F?.categories : key === 'dcity' ? F?.cities : key === 'dlang' ? F?.languages : F?.platforms;
    return opts?.find((o) => o.value === v)?.label ?? v;
  };
  const sel = (key: 'dcat' | 'dcity' | 'dlang' | 'dplat', label: string, opts: { value: string; label: string }[]) => (
    <select className="in sm" aria-label={label} value={ui[key]} onChange={(e) => ws.setUi({ [key]: e.target.value })}>
      <option value="">{label}</option>
      {opts.map((x) => (
        <option key={x.value} value={x.value}>
          {x.label}
        </option>
      ))}
    </select>
  );
  const chips = (['dcat', 'dcity', 'dlang', 'dplat'] as const).filter((k) => ui[k]);
  const clear = () => ws.setUi({ dq: '', dcat: '', dcity: '', dlang: '', dplat: '', dopen: false });
  return (
    <>
      <Head
        title="Discover creators"
        desc="Find creators, photographers, editors and other creative people to work with, across Chhattisgarh and India."
        actions={
          <Link className="btn" to="/creators">
            Open the public directory
          </Link>
        }
      />
      <section className="card" style={{ marginBottom: 14 }}>
        <div className="row">
          <input
            className="in grow"
            id="dq"
            type="search"
            placeholder="Search by name, niche, city or handle"
            value={ui.dq}
            aria-label="Search creators"
            onChange={(e) => ws.setUi({ dq: e.target.value })}
          />
        </div>
        <div className="row mt">
          {sel('dcat', 'Any category', F?.categories ?? [])}
          {sel('dcity', 'Any city', F?.cities ?? [])}
          {sel('dlang', 'Any language', F?.languages ?? [])}
          {sel('dplat', 'Any platform', F?.platforms ?? [])}
          <label className="row sm" style={{ gap: 6 }}>
            <input
              type="checkbox"
              checked={ui.dopen}
              onChange={(e) => ws.setUi({ dopen: e.target.checked })}
              style={{ accentColor: 'var(--ink)' }}
            />{' '}
            Open to collaborations
          </label>
        </div>
        {chips.length || ui.dopen ? (
          <div className="chips">
            {chips.map((k) => (
              <span className="chip" key={k}>
                {labelOf(k, ui[k])}
                <button type="button" aria-label={'Remove filter ' + labelOf(k, ui[k])} onClick={() => ws.setUi({ [k]: '' })}>
                  <Icon name="x" size={11} />
                </button>
              </span>
            ))}
            {ui.dopen ? (
              <span className="chip">
                Open to collaborations
                <button type="button" aria-label="Remove filter" onClick={() => ws.setUi({ dopen: false })}>
                  <Icon name="x" size={11} />
                </button>
              </span>
            ) : null}
            <button className="btn sm gh" type="button" onClick={clear}>
              Clear all
            </button>
          </div>
        ) : null}
      </section>
      <div className="row btw" style={{ marginBottom: 10 }}>
        <span className="sm">
          {list.hasNextPage ? (
            <>Showing {items.length}</>
          ) : (
            <>
              <b>{items.length}</b> creator{items.length === 1 ? '' : 's'}
            </>
          )}
        </span>
        <select
          className="in sm"
          aria-label="Sort"
          value={ui.dsort}
          onChange={(e) => ws.setUi({ dsort: e.target.value as WorkspaceUi['dsort'] })}
        >
          <option value="new">{query.q ? 'Best match' : 'Recently joined'}</option>
          <option value="name">Name A to Z</option>
        </select>
      </div>
      {list.isError ? (
        <div className="card">
          <Empty title="We couldn't load creators." sub={errorMessage(list.error)} />
        </div>
      ) : list.isPending ? (
        <p className="sm mut">Loading…</p>
      ) : items.length ? (
        <>
          <div className="gc">
            {items.map((p) => (
              <PersonCard
                key={p.slug}
                p={p}
                rel={p.relationship}
                incomingId={p.relationship === 'INCOMING' ? p.connectionRequestId : null}
                saved={p.saved}
              />
            ))}
          </div>
          {list.hasNextPage ? (
            <div className="row mt" style={{ justifyContent: 'center' }}>
              <button
                className="btn"
                type="button"
                disabled={list.isFetchingNextPage}
                onClick={() => void list.fetchNextPage()}
              >
                {list.isFetchingNextPage ? 'Loading…' : 'Show more'}
              </button>
            </div>
          ) : null}
        </>
      ) : (
        <div className="card">
          <Empty
            title="No creators match these filters."
            sub="Try fewer filters, or invite a creator you know."
            action={
              <button className="btn" type="button" onClick={clear}>
                Clear filters
              </button>
            }
          />
        </div>
      )}
      <p className="xs mut mt">Only approved, published profiles appear here. Blocked creators never do.</p>
    </>
  );
}

/** A network list row's person as a card. */
const asCard = (p: NetworkPerson) => ({ ...p, platforms: [] as string[] });

export function NetworkView() {
  const ws = useWs();
  const { ui, now } = ws;
  const net = useNetwork();
  const t = ui.ntab;
  let body;
  if (!net.ready) body = <p className="sm mut">Loading…</p>;
  else if (t === 'conn') {
    body = net.connections.length ? (
      <ul className="list">
        {net.connections.map((c) => {
          const p = c.person;
          return (
            <li key={c.id}>
              <Avatar name={p.displayName} avatar={p.avatar} />
              <div className="grow">
                <b className="sm">{p.displayName}</b>
                <div className="xs mut">{[p.category?.label, placeOf(p.location)].filter(Boolean).join(' · ')}</div>
              </div>
              <button className="btn sm" type="button" onClick={() => ws.openDrawer({ kind: 'person', slug: p.slug })}>
                View
              </button>
              {p.allows.collabRequests ? (
                <button
                  className="btn sm"
                  type="button"
                  onClick={() => ws.openModal(<CollabRequestModal p={{ slug: p.slug, displayName: p.displayName }} />)}
                >
                  Collaborate
                </button>
              ) : null}
              <button
                className="btn sm gh"
                type="button"
                onClick={() =>
                  ws.openModal(
                    <ConfirmModal
                      message="Remove this connection?"
                      onConfirm={async () => {
                        await ws.run(() => client.removeConnection({ id: c.id }));
                        ws.toast('Connection removed.');
                      }}
                    />
                  )
                }
              >
                Remove
              </button>
            </li>
          );
        })}
      </ul>
    ) : (
      <Empty
        title="No connections yet."
        sub="Find creators to connect with."
        action={
          <Link className="btn" to="/app/discover">
            Discover creators
          </Link>
        }
      />
    );
  } else if (t === 'req') {
    body = (
      <>
        <h4 style={{ marginTop: 0 }}>Received</h4>
        {net.incoming.length ? (
          <ul className="list">
            {net.incoming.map((r) => (
              <li key={r.id}>
                <Avatar name={r.person.displayName} avatar={r.person.avatar} />
                <div className="grow">
                  <b className="sm">{r.person.displayName}</b>
                  <div className="xs mut">
                    {[r.person.category?.label, relDay(at(r.createdAt), now)].filter(Boolean).join(' · ')}
                  </div>
                  {r.note ? <div className="sm">&quot;{r.note}&quot;</div> : null}
                </div>
                <button
                  className="btn sm acc"
                  type="button"
                  onClick={() =>
                    void ws
                      .run(() => client.acceptConnectionRequest({ id: r.id }))
                      .then(() => ws.toast('Connected with ' + r.person.displayName + '.'))
                      .catch(() => undefined)
                  }
                >
                  Accept
                </button>
                <button
                  className="btn sm"
                  type="button"
                  onClick={() =>
                    void ws
                      .run(() => client.declineConnectionRequest({ id: r.id }))
                      .then(() => ws.toast('Declined. They are not told.'))
                      .catch(() => undefined)
                  }
                >
                  Decline
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="sm mut">No requests waiting.</p>
        )}
        <h4>Sent</h4>
        {net.outgoing.length ? (
          <ul className="list">
            {net.outgoing.map((r) => (
              <li key={r.id}>
                <Avatar name={r.person.displayName} avatar={r.person.avatar} />
                <div className="grow">
                  <b className="sm">{r.person.displayName}</b>
                  <div className="xs mut">Sent {relDay(at(r.createdAt), now).toLowerCase()}</div>
                </div>
                <button
                  className="btn sm"
                  type="button"
                  onClick={() =>
                    void ws
                      .run(() => client.withdrawConnectionRequest({ id: r.id }))
                      .then(() => ws.toast('Request cancelled.'))
                      .catch(() => undefined)
                  }
                >
                  Cancel
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="sm mut">Nothing sent.</p>
        )}
      </>
    );
  } else if (t === 'saved') {
    body = net.saved.length ? (
      <div className="gc">
        {net.saved.map((s) => {
          const st = net.of(s.person.slug);
          const rel: Relationship = st.connection
            ? 'CONNECTED'
            : st.outgoing
              ? 'REQUESTED'
              : st.incoming
                ? 'INCOMING'
                : 'NONE';
          return (
            <PersonCard
              key={s.person.id}
              p={asCard(s.person)}
              rel={rel}
              incomingId={st.incoming?.id ?? null}
              saved
            />
          );
        })}
      </div>
    ) : (
      <Empty title="No saved creators." sub="Save creators you might want to work with later." />
    );
  } else {
    body = net.blocked.length ? (
      <ul className="list">
        {net.blocked.map((b) => (
          <li key={b.person.id}>
            <span className="grow sm">
              <b>{b.person.displayName}</b>
            </span>
            <button
              className="btn sm"
              type="button"
              onClick={() =>
                void ws
                  .run(() => client.unblockCreator({ id: b.person.id }))
                  .then(() => ws.toast('Unblocked.'))
                  .catch(() => undefined)
              }
            >
              Unblock
            </button>
          </li>
        ))}
      </ul>
    ) : (
      <p className="sm mut">
        You have not blocked anyone. Blocked people cannot see your requests or send you new ones.
      </p>
    );
  }
  return (
    <>
      <Head title="My network" desc="Your connections, requests and saved creators." />
      <div style={{ marginBottom: 14 }}>
        <Seg<WorkspaceUi['ntab']>
          value={t}
          options={[
            ['conn', 'Connections ' + net.connections.length],
            ['req', 'Requests ' + net.incoming.length],
            ['saved', 'Saved ' + net.saved.length],
            ['blocked', 'Blocked'],
          ]}
          onChange={(v) => ws.setUi({ ntab: v })}
        />
      </div>
      <section className="card">{body}</section>
    </>
  );
}

export function RequestsView() {
  const ws = useWs();
  const { ui, now } = ws;
  const t = ui.rtab;
  const direction = t === 'in' ? 'incoming' : 'outgoing';
  const q = useApi(keys.of('listCollabRequests', direction), () =>
    allPages((cursor) =>
      client.listCollabRequests({ query: { direction, status: 'all', limit: 100, ...(cursor ? { cursor } : {}) } })
    )
  );
  const pendingIn = useApi(keys.of('listCollabRequests', 'incoming', 'pending'), () =>
    client.listCollabRequests({ query: { direction: 'incoming', status: 'pending', limit: 100 } })
  );
  const l = q.data ?? [];
  return (
    <>
      <Head
        title="Collaboration requests"
        desc="Ideas to make something together with other creators. Accept one to track it as a collaboration."
      />
      <div style={{ marginBottom: 14 }}>
        <Seg<WorkspaceUi['rtab']>
          value={t}
          options={[
            ['in', 'Received ' + (pendingIn.data?.items.length ?? 0)],
            ['out', 'Sent'],
          ]}
          onChange={(v) => ws.setUi({ rtab: v })}
        />
      </div>
      {q.isPending ? (
        <p className="sm mut">Loading…</p>
      ) : l.length ? (
        <div className="stack">
          {l.map((r) => {
            const p = r.person;
            return (
              <section className="card" key={r.id}>
                <div className="row btw">
                  <div className="row">
                    <Avatar name={p.displayName} avatar={p.avatar} />
                    <div>
                      <b>{p.displayName}</b>
                      <div className="xs mut">
                        {[p.category?.label, placeOf(p.location), relDay(at(r.createdAt), now)]
                          .filter(Boolean)
                          .join(' · ')}
                      </div>
                    </div>
                  </div>
                  <Badge
                    text={r.statusLabel}
                    tone={r.status === 'ACCEPTED' ? 'ok' : r.status === 'PENDING' ? 'if' : 'dash'}
                  />
                </div>
                <dl className="kv mt">
                  <dt>Type</dt>
                  <dd>{r.kindLabel}</dd>
                  <dt>Idea</dt>
                  <dd>{r.idea}</dd>
                  <dt>When</dt>
                  <dd>{r.timing}</dd>
                  <dt>Budget</dt>
                  <dd>{r.budgetLabel}</dd>
                </dl>
                <div className="row mt">
                  {r.direction === 'INCOMING' && r.status === 'PENDING' ? (
                    <>
                      <button
                        className="btn acc"
                        type="button"
                        onClick={() => ws.openModal(<AcceptCollabRequestModal r={r} />)}
                      >
                        Accept
                      </button>
                      <button
                        className="btn"
                        type="button"
                        onClick={() =>
                          void ws
                            .run(() => client.declineCollabRequest({ id: r.id }))
                            .then(() => ws.toast('Declined.'))
                            .catch(() => undefined)
                        }
                      >
                        Decline
                      </button>
                    </>
                  ) : null}
                  {r.direction === 'OUTGOING' && r.status === 'PENDING' ? (
                    <button
                      className="btn"
                      type="button"
                      onClick={() =>
                        void ws
                          .run(() => client.withdrawCollabRequest({ id: r.id }))
                          .then(() => ws.toast('Request cancelled.'))
                          .catch(() => undefined)
                      }
                    >
                      Cancel request
                    </button>
                  ) : null}
                  {r.status === 'ACCEPTED' && !r.collaborationId ? (
                    <button
                      className="btn"
                      type="button"
                      onClick={() =>
                        void ws
                          .run(() => client.trackCollabRequest({ id: r.id }))
                          .then((res) => {
                            if (res.collaborationId)
                              ws.openDrawer({ kind: 'collab', id: res.collaborationId }, 'dels');
                          })
                          .catch(() => undefined)
                      }
                    >
                      Track as a collaboration
                    </button>
                  ) : null}
                  {r.collaborationId ? (
                    <button
                      className="btn"
                      type="button"
                      onClick={() => ws.openDrawer({ kind: 'collab', id: r.collaborationId! }, 'overview')}
                    >
                      Open collaboration
                    </button>
                  ) : null}
                  <button
                    className="btn gh"
                    type="button"
                    onClick={() => ws.openDrawer({ kind: 'person', slug: p.slug })}
                  >
                    View profile
                  </button>
                </div>
                <p className="xs mut mt">{r.footer}</p>
              </section>
            );
          })}
        </div>
      ) : (
        <section className="card">
          <Empty
            title={t === 'in' ? 'No requests received.' : 'You have not sent any requests.'}
            sub="Find creators in Discover and send a collaboration idea."
            action={
              <Link className="btn" to="/app/discover">
                Discover creators
              </Link>
            }
          />
        </section>
      )}
    </>
  );
}
