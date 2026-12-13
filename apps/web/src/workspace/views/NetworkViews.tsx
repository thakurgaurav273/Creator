import { Link } from 'react-router';
import { relDay, uniqSorted, type Person } from '@grovyn/contracts';
import { Icon } from '@grovyn/ui';
import { useWs, type WorkspaceUi } from '../context';
import { ConfirmModal } from '../Modal';
import { Badge, Empty, Head, Seg } from '../ui';
import { ConnectButton } from '../drawers/PersonDrawer';
import { AcceptCollabRequestModal, CollabRequestModal } from '../modals/network';

function PersonCard({ p }: { p: Person }) {
  const ws = useWs();
  const saved = ws.M.isSaved(p.id);
  return (
    <article className="card pc">
      <div className="cv" style={{ background: p.c }} />
      <div className="b">
        <div className="row btw" style={{ alignItems: 'flex-end' }}>
          <div className="av" style={{ background: 'var(--ink)' }}>
            {p.ini}
          </div>
          <button
            className="btn sm gh"
            type="button"
            aria-pressed={saved}
            aria-label={(saved ? 'Unsave ' : 'Save ') + p.name}
            onClick={async () => {
              const r = await ws.act({ type: 'saved.toggle', person: p.id });
              ws.toast(r.saved ? 'Saved.' : 'Removed from saved.');
            }}
          >
            {saved ? '★ Saved' : '☆ Save'}
          </button>
        </div>
        <h3 style={{ marginTop: 4 }}>{p.name}</h3>
        <p className="xs mut" style={{ margin: 0 }}>
          {p.cat} · {p.city}
          {p.state !== 'Chhattisgarh' ? ', ' + p.state : ''}
        </p>
        <p className="sm" style={{ margin: 0 }}>
          {p.headline}
        </p>
        <div className="row">
          {p.plat.map((x) => (
            <Badge key={x} text={x} />
          ))}
          {p.open ? <Badge text="Open to collaborations" tone="ok" /> : null}
        </div>
        <div className="row" style={{ marginTop: 'auto', paddingTop: 8 }}>
          <ConnectButton p={p} />
          <button className="btn sm" type="button" onClick={() => ws.openDrawer({ kind: 'person', id: p.id })}>
            View
          </button>
        </div>
      </div>
    </article>
  );
}

export function DiscoverView() {
  const ws = useWs();
  const { S, ui } = ws;
  const all = S.people;
  const q = ui.dq.trim().toLowerCase();
  let l = S.people.filter((p) => !S.conn.blocked.includes(p.id));
  if (q)
    l = l.filter((p) =>
      (p.name + ' ' + p.slug + ' ' + p.cat + ' ' + p.headline + ' ' + p.city).toLowerCase().includes(q)
    );
  if (ui.dcat) l = l.filter((p) => p.cat === ui.dcat);
  if (ui.dcity) l = l.filter((p) => p.city === ui.dcity);
  if (ui.dlang) l = l.filter((p) => p.langs.includes(ui.dlang));
  if (ui.dplat) l = l.filter((p) => p.plat.includes(ui.dplat));
  if (ui.dopen) l = l.filter((p) => p.open);
  l = l
    .slice()
    .sort((a, b) => (ui.dsort === 'name' ? a.name.localeCompare(b.name) : b.joined.getTime() - a.joined.getTime()));
  const shown = l.slice(0, ui.dshow);
  const sel = (key: 'dcat' | 'dcity' | 'dlang' | 'dplat', label: string, list: string[]) => (
    <select
      className="in sm"
      aria-label={label}
      value={ui[key]}
      onChange={(e) => ws.setUi({ [key]: e.target.value, dshow: 6 })}
    >
      <option value="">{label}</option>
      {list.map((x) => (
        <option key={x} value={x}>
          {x}
        </option>
      ))}
    </select>
  );
  const chips = (['dcat', 'dcity', 'dlang', 'dplat'] as const).filter((k) => ui[k]);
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
            onChange={(e) => ws.setUi({ dq: e.target.value, dshow: 6 })}
          />
        </div>
        <div className="row mt">
          {sel('dcat', 'Any category', uniqSorted(all.map((p) => p.cat)))}
          {sel('dcity', 'Any city', uniqSorted(all.map((p) => p.city)))}
          {sel('dlang', 'Any language', uniqSorted(all.flatMap((p) => p.langs)))}
          {sel('dplat', 'Any platform', uniqSorted(all.flatMap((p) => p.plat)))}
          <label className="row sm" style={{ gap: 6 }}>
            <input
              type="checkbox"
              checked={ui.dopen}
              onChange={(e) => ws.setUi({ dopen: e.target.checked, dshow: 6 })}
              style={{ accentColor: 'var(--ink)' }}
            />{' '}
            Open to collaborations
          </label>
        </div>
        {chips.length || ui.dopen ? (
          <div className="chips">
            {chips.map((k) => (
              <span className="chip" key={k}>
                {ui[k]}
                <button
                  type="button"
                  aria-label={'Remove filter ' + ui[k]}
                  onClick={() => ws.setUi({ [k]: '', dshow: 6 })}
                >
                  <Icon name="x" size={11} />
                </button>
              </span>
            ))}
            {ui.dopen ? (
              <span className="chip">
                Open to collaborations
                <button type="button" aria-label="Remove filter" onClick={() => ws.setUi({ dopen: false, dshow: 6 })}>
                  <Icon name="x" size={11} />
                </button>
              </span>
            ) : null}
            <button
              className="btn sm gh"
              type="button"
              onClick={() => ws.setUi({ dq: '', dcat: '', dcity: '', dlang: '', dplat: '', dopen: false, dshow: 6 })}
            >
              Clear all
            </button>
          </div>
        ) : null}
      </section>
      <div className="row btw" style={{ marginBottom: 10 }}>
        <span className="sm">
          <b>{l.length}</b> creator{l.length === 1 ? '' : 's'}
        </span>
        <select
          className="in sm"
          aria-label="Sort"
          value={ui.dsort}
          onChange={(e) => ws.setUi({ dsort: e.target.value as WorkspaceUi['dsort'], dshow: 6 })}
        >
          <option value="new">Recently joined</option>
          <option value="name">Name A to Z</option>
        </select>
      </div>
      {shown.length ? (
        <>
          <div className="gc">
            {shown.map((p) => (
              <PersonCard key={p.id} p={p} />
            ))}
          </div>
          {l.length > shown.length ? (
            <div className="row mt" style={{ justifyContent: 'center' }}>
              <button className="btn" type="button" onClick={() => ws.setUi({ dshow: ui.dshow + 6 })}>
                Show more ({l.length - shown.length} more)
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
              <button
                className="btn"
                type="button"
                onClick={() => ws.setUi({ dq: '', dcat: '', dcity: '', dlang: '', dplat: '', dopen: false, dshow: 6 })}
              >
                Clear filters
              </button>
            }
          />
        </div>
      )}
      <p className="xs mut mt">
        In the live product, search and filters run on the server and only show approved, published profiles.
      </p>
    </>
  );
}

export function NetworkView() {
  const ws = useWs();
  const { S, M, ui, now } = ws;
  const t = ui.ntab;
  const people = (ids: number[]) => ids.map((id) => M.person(id)).filter((p): p is Person => !!p);
  let body;
  if (t === 'conn') {
    const l = people(S.conn.connected);
    body = l.length ? (
      <ul className="list">
        {l.map((p) => (
          <li key={p.id}>
            <div className="av" style={{ background: 'var(--ink)' }}>
              {p.ini}
            </div>
            <div className="grow">
              <b className="sm">{p.name}</b>
              <div className="xs mut">
                {p.cat} · {p.city}
              </div>
            </div>
            <button className="btn sm" type="button" onClick={() => ws.openDrawer({ kind: 'person', id: p.id })}>
              View
            </button>
            {p.open ? (
              <button className="btn sm" type="button" onClick={() => ws.openModal(<CollabRequestModal id={p.id} />)}>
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
                    onConfirm={() => ws.act({ type: 'connection.remove', person: p.id }).then(() => undefined)}
                  />
                )
              }
            >
              Remove
            </button>
          </li>
        ))}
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
        {S.conn.incoming.length ? (
          <ul className="list">
            {S.conn.incoming.map((r) => {
              const p = M.person(r.from)!;
              return (
                <li key={r.id}>
                  <div className="av" style={{ background: 'var(--ink)' }}>
                    {p.ini}
                  </div>
                  <div className="grow">
                    <b className="sm">{p.name}</b>
                    <div className="xs mut">
                      {p.cat} · {relDay(r.at, now)}
                    </div>
                    {r.note ? <div className="sm">&quot;{r.note}&quot;</div> : null}
                  </div>
                  <button
                    className="btn sm acc"
                    type="button"
                    onClick={async () => {
                      const res = await ws.act({ type: 'connection.accept', id: r.id });
                      ws.toast('Connected with ' + (res.personName ?? p.name) + '.');
                    }}
                  >
                    Accept
                  </button>
                  <button
                    className="btn sm"
                    type="button"
                    onClick={async () => {
                      await ws.act({ type: 'connection.decline', id: r.id });
                      ws.toast('Declined. They are not told.');
                    }}
                  >
                    Decline
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="sm mut">No requests waiting.</p>
        )}
        <h4>Sent</h4>
        {S.conn.outgoing.length ? (
          <ul className="list">
            {S.conn.outgoing.map((r) => {
              const p = M.person(r.to)!;
              return (
                <li key={r.id}>
                  <div className="av" style={{ background: 'var(--ink)' }}>
                    {p.ini}
                  </div>
                  <div className="grow">
                    <b className="sm">{p.name}</b>
                    <div className="xs mut">Sent {relDay(r.at, now).toLowerCase()}</div>
                  </div>
                  <button
                    className="btn sm"
                    type="button"
                    onClick={async () => {
                      await ws.act({ type: 'connection.withdraw', id: r.id });
                      ws.toast('Request cancelled.');
                    }}
                  >
                    Cancel
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="sm mut">Nothing sent.</p>
        )}
      </>
    );
  } else if (t === 'saved') {
    const l = people(S.conn.saved);
    body = l.length ? (
      <div className="gc">
        {l.map((p) => (
          <PersonCard key={p.id} p={p} />
        ))}
      </div>
    ) : (
      <Empty title="No saved creators." sub="Save creators you might want to work with later." />
    );
  } else {
    const l = people(S.conn.blocked);
    body = l.length ? (
      <ul className="list">
        {l.map((p) => (
          <li key={p.id}>
            <span className="grow sm">
              <b>{p.name}</b>
            </span>
            <button className="btn sm" type="button" onClick={() => ws.act({ type: 'block.remove', person: p.id })}>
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
            ['conn', 'Connections ' + S.conn.connected.length],
            ['req', 'Requests ' + S.conn.incoming.length],
            ['saved', 'Saved ' + S.conn.saved.length],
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
  const { S, M, ui, now } = ws;
  const t = ui.rtab;
  const l = S.creq.filter((r) => r.dir === t);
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
            ['in', 'Received ' + S.creq.filter((r) => r.dir === 'in' && r.status === 'Pending').length],
            ['out', 'Sent'],
          ]}
          onChange={(v) => ws.setUi({ rtab: v })}
        />
      </div>
      {l.length ? (
        <div className="stack">
          {l.map((r) => {
            const p = M.person(r.who)!;
            return (
              <section className="card" key={r.id}>
                <div className="row btw">
                  <div className="row">
                    <div className="av" style={{ background: 'var(--ink)' }}>
                      {p.ini}
                    </div>
                    <div>
                      <b>{p.name}</b>
                      <div className="xs mut">
                        {p.cat} · {p.city} · {relDay(r.at, now)}
                      </div>
                    </div>
                  </div>
                  <Badge
                    text={r.status}
                    tone={r.status === 'Accepted' ? 'ok' : r.status === 'Pending' ? 'if' : 'dash'}
                  />
                </div>
                <dl className="kv mt">
                  <dt>Type</dt>
                  <dd>{r.type}</dd>
                  <dt>Idea</dt>
                  <dd>{r.idea}</dd>
                  <dt>When</dt>
                  <dd>{r.when}</dd>
                  <dt>Budget</dt>
                  <dd>{r.budget}</dd>
                </dl>
                <div className="row mt">
                  {r.dir === 'in' && r.status === 'Pending' ? (
                    <>
                      <button
                        className="btn acc"
                        type="button"
                        onClick={() => ws.openModal(<AcceptCollabRequestModal id={r.id} />)}
                      >
                        Accept
                      </button>
                      <button
                        className="btn"
                        type="button"
                        onClick={async () => {
                          await ws.act({ type: 'collabRequest.decline', id: r.id });
                          ws.toast('Declined.');
                        }}
                      >
                        Decline
                      </button>
                    </>
                  ) : null}
                  {r.dir === 'out' && r.status === 'Pending' ? (
                    <button
                      className="btn"
                      type="button"
                      onClick={async () => {
                        await ws.act({ type: 'collabRequest.withdraw', id: r.id });
                        ws.toast('Request cancelled.');
                      }}
                    >
                      Cancel request
                    </button>
                  ) : null}
                  {r.status === 'Accepted' && !r.collab ? (
                    <button
                      className="btn"
                      type="button"
                      onClick={async () => {
                        const res = await ws.act({ type: 'collabRequest.track', id: r.id });
                        if (res.collabId) ws.openDrawer({ kind: 'collab', id: res.collabId }, 'dels');
                      }}
                    >
                      Track as a collaboration
                    </button>
                  ) : null}
                  {r.collab ? (
                    <button
                      className="btn"
                      type="button"
                      onClick={() => ws.openDrawer({ kind: 'collab', id: r.collab! }, 'overview')}
                    >
                      Open collaboration
                    </button>
                  ) : null}
                  <button className="btn gh" type="button" onClick={() => ws.openDrawer({ kind: 'person', id: p.id })}>
                    View profile
                  </button>
                </div>
                <p className="xs mut mt">
                  Exchange contact details only when you are comfortable. Grovyn never shares your phone or email.
                </p>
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
