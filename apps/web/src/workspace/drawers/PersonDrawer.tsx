import { Link } from 'react-router';
import { fmtDayLong, type Id, type Person } from '@grovyn/contracts';
import { Icon } from '@grovyn/ui';
import { useWs } from '../context';
import { ConfirmModal } from '../Modal';
import { DrawerHead } from '../ui';
import { ReportModal } from '../modals/common';
import { CollabRequestModal, ConnectModal } from '../modals/network';

/** Connect button states (legacy connBtn, WS L1261). */
export function ConnectButton({ p }: { p: Person }) {
  const ws = useWs();
  const { M } = ws;
  if (M.isConnected(p.id))
    return (
      <button className="btn sm" type="button" disabled>
        <Icon name="check" size={13} />
        Connected
      </button>
    );
  if (M.outgoingTo(p.id))
    return (
      <button className="btn sm" type="button" disabled>
        Requested
      </button>
    );
  const inc = M.incomingFrom(p.id);
  if (inc)
    return (
      <button
        className="btn sm acc"
        type="button"
        onClick={async () => {
          const r = await ws.act({ type: 'connection.accept', id: inc.id });
          ws.toast('Connected with ' + (r.personName ?? p.name) + '.');
        }}
      >
        Accept request
      </button>
    );
  return (
    <button className="btn sm pri" type="button" onClick={() => ws.openModal(<ConnectModal id={p.id} />)}>
      Connect
    </button>
  );
}

export function useBlockPerson() {
  const ws = useWs();
  return (p: Person) =>
    ws.openModal(
      <ConfirmModal
        message={'Block ' + p.name + '? They will not be able to send you requests.'}
        onConfirm={async () => {
          await ws.act({ type: 'block.add', person: p.id });
          ws.closeDrawer();
          ws.toast('Blocked.');
        }}
      />
    );
}

export function PersonDrawer({ id }: { id: Id }) {
  const ws = useWs();
  const { M } = ws;
  const block = useBlockPerson();
  const p = M.person(id);
  if (!p) return null;
  return (
    <>
      <DrawerHead
        kicker="CREATOR"
        title={p.name}
        sub={p.cat + ' · ' + p.city + ', ' + p.state}
        onClose={ws.closeDrawer}
      />
      <div className="card pc mt" style={{ boxShadow: 'none' }}>
        <div className="cv" style={{ background: p.c, height: 80 }} />
        <div className="b">
          <div className="av" style={{ background: 'var(--ink)' }}>
            {p.ini}
          </div>
          <p className="sm">{p.headline}</p>
          <dl className="kv">
            <dt>Languages</dt>
            <dd>{p.langs.join(', ')}</dd>
            <dt>Platforms</dt>
            <dd>
              {p.plat.join(', ')} <span className="xs mut">(added by creator)</span>
            </dd>
            <dt>Formats</dt>
            <dd>{p.formats.join(', ')}</dd>
            <dt>Collaborations</dt>
            <dd>{p.open ? 'Open' : 'Not right now'}</dd>
            <dt>On Grovyn since</dt>
            <dd>{fmtDayLong(p.joined)}</dd>
          </dl>
        </div>
      </div>
      <div className="row mt">
        <ConnectButton p={p} />
        {p.open ? (
          <button className="btn sm" type="button" onClick={() => ws.openModal(<CollabRequestModal id={p.id} />)}>
            Request a collaboration
          </button>
        ) : null}
        <button
          className="btn sm"
          type="button"
          onClick={async () => {
            const r = await ws.act({ type: 'saved.toggle', person: p.id });
            ws.toast(r.saved ? 'Saved.' : 'Removed from saved.');
          }}
        >
          {M.isSaved(p.id) ? '★ Saved' : '☆ Save'}
        </button>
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
                name={p.name}
                target="person"
                id={p.id}
                onDone={(blocked) => {
                  if (blocked) ws.closeDrawer();
                }}
              />
            )
          }
        >
          Report
        </button>
        <button className="btn sm gh" type="button" onClick={() => block(p)}>
          Block
        </button>
      </p>
    </>
  );
}
