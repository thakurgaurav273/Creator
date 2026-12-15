// Another creator, opened from Discover, My network, requests, search or a creator collaboration (legacy openPerson,
// WS L1240–1280). The profile is the public one (GET /public/creators/{slug}); the buttons follow the signed-in
// creator's own connections, requests, saved list and blocks.
import { Link } from 'react-router';
import type { Location, PublicMediaRef } from '@grovyn/api-client';
import { fmtDayLong } from '@grovyn/contracts';
import { Icon } from '@grovyn/ui';
import { client, keys, useApi } from '../../api';
import { useWs } from '../context';
import { ConfirmModal } from '../Modal';
import { DrawerHead } from '../ui';
import { ReportModal } from '../modals/common';
import { CollabRequestModal, ConnectModal, type PersonRef } from '../modals/network';
import { allPages, at, initials } from '../data/server';

/** The signed-in creator's network: who they are connected to, requests both ways, saved and blocked. */
export function useNetwork() {
  const page = <T,>(get: (c: string | undefined) => Promise<{ items: T[]; nextCursor: string | null }>) =>
    allPages(get);
  const connections = useApi(keys.of('listConnections'), () =>
    page((cursor) => client.listConnections({ query: { limit: 100, ...(cursor ? { cursor } : {}) } }))
  );
  const incoming = useApi(keys.of('listConnectionRequests', 'incoming'), () =>
    page((cursor) =>
      client.listConnectionRequests({
        query: { direction: 'incoming', status: 'pending', limit: 100, ...(cursor ? { cursor } : {}) },
      })
    )
  );
  const outgoing = useApi(keys.of('listConnectionRequests', 'outgoing'), () =>
    page((cursor) =>
      client.listConnectionRequests({
        query: { direction: 'outgoing', status: 'pending', limit: 100, ...(cursor ? { cursor } : {}) },
      })
    )
  );
  const saved = useApi(keys.of('listSavedCreators'), () =>
    page((cursor) => client.listSavedCreators({ query: { limit: 50, ...(cursor ? { cursor } : {}) } }))
  );
  const blocked = useApi(keys.of('listBlocks'), () =>
    page((cursor) => client.listBlocks({ query: { limit: 100, ...(cursor ? { cursor } : {}) } }))
  );
  const ready = !!(connections.data && incoming.data && outgoing.data && saved.data && blocked.data);
  return {
    ready,
    connections: connections.data ?? [],
    incoming: incoming.data ?? [],
    outgoing: outgoing.data ?? [],
    saved: saved.data ?? [],
    blocked: blocked.data ?? [],
    of(slug: string) {
      return {
        connection: connections.data?.find((c) => c.person.slug === slug) ?? null,
        incoming: incoming.data?.find((r) => r.person.slug === slug) ?? null,
        outgoing: outgoing.data?.find((r) => r.person.slug === slug) ?? null,
        saved: saved.data?.find((s) => s.person.slug === slug) ?? null,
        blocked: blocked.data?.find((b) => b.person.slug === slug) ?? null,
      };
    },
  };
}

export type Relationship = 'NONE' | 'REQUESTED' | 'INCOMING' | 'CONNECTED';

/** Connect button states (legacy connBtn, WS L1261). */
export function ConnectButton({
  p,
  rel,
  incomingId,
  canConnect,
}: {
  p: PersonRef;
  rel: Relationship;
  incomingId: string | null;
  canConnect: boolean;
}) {
  const ws = useWs();
  if (rel === 'CONNECTED')
    return (
      <button className="btn sm" type="button" disabled>
        <Icon name="check" size={13} />
        Connected
      </button>
    );
  if (rel === 'REQUESTED')
    return (
      <button className="btn sm" type="button" disabled>
        Requested
      </button>
    );
  if (rel === 'INCOMING' && incomingId)
    return (
      <button
        className="btn sm acc"
        type="button"
        onClick={() =>
          void ws
            .run(() => client.acceptConnectionRequest({ id: incomingId }))
            .then(() => ws.toast('Connected with ' + p.displayName + '.'))
            .catch(() => undefined)
        }
      >
        Accept request
      </button>
    );
  if (!canConnect) return null;
  return (
    <button className="btn sm pri" type="button" onClick={() => ws.openModal(<ConnectModal p={p} />)}>
      Connect
    </button>
  );
}

export function useBlockPerson() {
  const ws = useWs();
  return (p: PersonRef) =>
    ws.openModal(
      <ConfirmModal
        message={'Block ' + p.displayName + '? They will not be able to send you requests.'}
        onConfirm={async () => {
          await ws.run(() => client.blockCreator({ body: { slug: p.slug } }));
          ws.closeDrawer();
          ws.toast('Blocked.');
        }}
      />
    );
}

/** One line of place: city (or district), then state outside Chhattisgarh. */
export function placeOf(l: Location): string {
  const town = l.city ?? l.district?.name ?? '';
  const region =
    l.country && l.country.code !== 'IN' ? l.country.name : l.state && l.state.gstStateCode !== '22' ? l.state.name : '';
  return [town, region].filter(Boolean).join(', ');
}

export function Avatar({ name, avatar }: { name: string; avatar: PublicMediaRef | null }) {
  return (
    <div
      className="av"
      style={
        avatar
          ? { backgroundImage: `url(${avatar.urls.small})`, backgroundSize: 'cover' }
          : { background: 'var(--ink)' }
      }
    >
      {avatar ? null : initials(name)}
    </div>
  );
}

export function PersonDrawer({ slug }: { slug: string }) {
  const ws = useWs();
  const block = useBlockPerson();
  const net = useNetwork();
  const q = useApi(keys.of('getCreator', slug), () => client.getCreator({ slug }), { retry: false });
  const p = q.data;
  if (!p)
    return (
      <DrawerHead
        kicker="CREATOR"
        title={q.isError ? 'This profile is not public right now.' : 'Loading…'}
        onClose={ws.closeDrawer}
      />
    );
  const s = net.of(slug);
  const ref: PersonRef = { slug: p.slug, displayName: p.displayName };
  const rel: Relationship = s.connection ? 'CONNECTED' : s.outgoing ? 'REQUESTED' : s.incoming ? 'INCOMING' : 'NONE';
  const platforms = Array.from(new Set(p.socials.map((x) => x.platform)));
  return (
    <>
      <DrawerHead
        kicker="CREATOR"
        title={p.displayName}
        sub={[p.category?.label, placeOf(p.location)].filter(Boolean).join(' · ')}
        onClose={ws.closeDrawer}
      />
      <div className="card pc mt" style={{ boxShadow: 'none' }}>
        <div
          className="cv"
          style={
            p.cover
              ? { backgroundImage: `url(${p.cover.urls.small})`, backgroundSize: 'cover', height: 80 }
              : { background: 'var(--sf2, #efe9dc)', height: 80 }
          }
        />
        <div className="b">
          <Avatar name={p.displayName} avatar={p.avatar} />
          {p.headline ? <p className="sm">{p.headline}</p> : null}
          <dl className="kv">
            {p.languages.length ? (
              <>
                <dt>Languages</dt>
                <dd>{p.languages.map((l) => l.label).join(', ')}</dd>
              </>
            ) : null}
            {platforms.length ? (
              <>
                <dt>Platforms</dt>
                <dd>
                  {platforms.join(', ')}{' '}
                  {p.socials.every((x) => x.ownership === 'OWNERSHIP_CHECKED') ? null : (
                    <span className="xs mut">(added by creator)</span>
                  )}
                </dd>
              </>
            ) : null}
            {p.formats.length ? (
              <>
                <dt>Formats</dt>
                <dd>{p.formats.map((f) => f.label).join(', ')}</dd>
              </>
            ) : null}
            <dt>Collaborations</dt>
            <dd>{p.allows.collabRequests ? 'Open' : 'Not right now'}</dd>
            <dt>On Grovyn since</dt>
            <dd>{fmtDayLong(at(p.joinedAt))}</dd>
          </dl>
        </div>
      </div>
      <div className="row mt">
        {net.ready ? (
          <ConnectButton
            p={ref}
            rel={rel}
            incomingId={s.incoming?.id ?? null}
            canConnect={p.allows.connections}
          />
        ) : null}
        {p.allows.collabRequests ? (
          <button className="btn sm" type="button" onClick={() => ws.openModal(<CollabRequestModal p={ref} />)}>
            Request a collaboration
          </button>
        ) : null}
        {net.ready ? (
          <button
            className="btn sm"
            type="button"
            onClick={() =>
              void ws
                .run(async () => {
                  if (s.saved) await client.unsaveCreator({ id: s.saved.person.id });
                  else await client.saveCreator({ body: { slug: p.slug } });
                })
                .then(() => ws.toast(s.saved ? 'Removed from saved.' : 'Saved.'))
                .catch(() => undefined)
            }
          >
            {s.saved ? '★ Saved' : '☆ Save'}
          </button>
        ) : null}
        <Link className="btn sm gh" to={'/creators/' + p.slug}>
          <Icon name="eye" size={13} />
          Public profile
        </Link>
      </div>
      <p className="mt">
        <button
          className="btn sm gh"
          type="button"
          onClick={() =>
            ws.openModal(
              <ReportModal
                name={p.displayName}
                target={{ kind: 'person', slug: p.slug }}
                onDone={(blocked) => {
                  if (blocked) ws.closeDrawer();
                }}
              />
            )
          }
        >
          Report
        </button>
        <button className="btn sm gh" type="button" onClick={() => block(ref)}>
          Block
        </button>
      </p>
    </>
  );
}
