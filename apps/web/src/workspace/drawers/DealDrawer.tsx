import { useState } from 'react';
import {
  ACTIVE_STAGES,
  ACTIVITY_TYPES,
  conversationSchema,
  dealEditSchema,
  fmtDay,
  HTTP_OR_HTTPS,
  inr,
  isoDate,
  type Id,
} from '@grovyn/contracts';
import { Icon } from '@grovyn/ui';
import { useWs } from '../context';
import { useLegacyForm } from '../Modal';
import { Badge, DrawerHead, Options } from '../ui';
import { ReportModal } from '../modals/common';
import { LostModal, WonModal } from '../modals/deals';
import { copyText } from '../clipboard';

export function DealDrawer({ id }: { id: Id }) {
  const ws = useWs();
  const { S, M } = ws;
  const d = M.deal(id);
  const [ln, setLn] = useState('');
  const [lu, setLu] = useState('');
  if (!d) return null;
  const b = M.brand(d.b)!;
  const logs = S.logs.filter((l) => l.d === d.id).sort((x, y) => y.at.getTime() - x.at.getTime());
  const closed = d.stage === 'Won' || d.stage === 'Lost';
  const link = 'https://creator.grovyn.in/creators/' + S.me.slug;
  const TPL: [string, string][] = [
    [
      'Pitch',
      'Hi ' +
        b.name +
        ' team, I am ' +
        S.me.name +
        ', a creator from ' +
        S.me.city +
        '. I would love to create ' +
        (d.services || 'content') +
        ' for you. My work: ' +
        link,
    ],
    [
      'Follow-up',
      'Hi ' +
        b.name +
        ' team, following up on my message about ' +
        (d.services || 'a collaboration') +
        '. Happy to adjust the plan to fit your goals.',
    ],
    [
      'Quote',
      'Thanks for your interest! For ' +
        (d.services || 'this work') +
        ' my fee is ' +
        (d.value ? inr(d.value) : '[fee]') +
        '. Payment: 50% advance, 50% on publishing.',
    ],
  ];
  return (
    <>
      <DrawerHead
        kicker={'DEAL · ' + b.name}
        title={d.title}
        sub={d.stage + (d.value ? ' · ' + inr(d.value) : '')}
        right={
          <button className="btn sm" type="button" onClick={() => ws.openDrawer({ kind: 'brand', id: b.id })}>
            Brand
          </button>
        }
        onClose={ws.closeDrawer}
      />
      {b.source === 'Grovyn enquiry' ? (
        <div className="phase mt" style={{ marginBottom: 0 }}>
          <Icon name="shield" />
          <span>
            Routed to you by the Grovyn team. Something feels off?{' '}
            <button
              className="btn sm gh"
              type="button"
              onClick={() => ws.openModal(<ReportModal name={b.name} target="brand" id={b.id} />)}
            >
              Report it
            </button>
          </span>
        </div>
      ) : null}
      {d.stage === 'Lost' ? (
        <div className="phase mt" style={{ marginBottom: 0 }}>
          Lost: {d.lost || 'No reason recorded'}{' '}
          <button className="btn sm" type="button" onClick={() => ws.act({ type: 'deal.reopen', id: d.id })}>
            Reopen
          </button>
        </div>
      ) : null}
      {d.collab ? (
        <div className="phase mt" style={{ marginBottom: 0 }}>
          <Icon name="check" />
          <span>
            Won. Work is tracked in the collaboration.{' '}
            <button
              className="btn sm"
              type="button"
              onClick={() => ws.openDrawer({ kind: 'collab', id: d.collab! }, 'overview')}
            >
              Open collaboration
            </button>
          </span>
        </div>
      ) : null}
      <DealForm key={d.id + d.stage} id={d.id} closed={closed} />
      {!closed ? <ConversationForm key={'c' + d.id + logs.length} id={d.id} /> : null}
      <h4>Message templates</h4>
      {TPL.map((t) => (
        <div className="dl" key={t[0]}>
          <div className="row btw">
            <b className="sm">{t[0]}</b>
            <button
              className="btn sm"
              type="button"
              onClick={async () =>
                ws.toast(
                  (await copyText(t[1])) ? 'Copied.' : 'Copy is not available here. Select the text and copy it.',
                  false
                )
              }
            >
              <Icon name="copy" size={13} />
              Copy
            </button>
          </div>
          <p className="sm mut" style={{ margin: '6px 0 0' }}>
            {t[1]}
          </p>
        </div>
      ))}
      <h4>Proposals and links</h4>
      {d.links.length ? (
        <ul className="list">
          {d.links.map((l, i) => (
            <li className="sm" key={i}>
              <Icon name="link" size={15} />
              <a className="grow" href={l.u} target="_blank" rel="noopener noreferrer">
                {l.n}
              </a>
            </li>
          ))}
        </ul>
      ) : (
        <p className="sm mut">None yet.</p>
      )}
      <div className="row">
        <input
          className="in grow"
          id="dl-n"
          placeholder="Name"
          aria-label="Link name"
          value={ln}
          onChange={(e) => setLn(e.target.value)}
        />
        <input
          className="in grow"
          id="dl-u"
          placeholder="https://"
          aria-label="Link URL"
          value={lu}
          onChange={(e) => setLu(e.target.value)}
        />
        <button
          className="btn sm"
          type="button"
          onClick={async () => {
            if (!ln.trim() || !HTTP_OR_HTTPS.test(lu.trim())) {
              ws.toast('Add a name and a full link starting with https://', true);
              return;
            }
            await ws.act({ type: 'deal.addLink', id: d.id, n: ln, u: lu });
            setLn('');
            setLu('');
          }}
        >
          Add
        </button>
      </div>
      <h4>History</h4>
      {logs.length ? (
        <ul className="list">
          {logs.map((l, i) => (
            <li className="sm" key={i}>
              <span className="grow">
                <Badge text={l.type} /> {l.t}
              </span>
              <span className="xs mut">{fmtDay(l.at)}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="sm mut">Nothing logged yet.</p>
      )}
    </>
  );
}

function DealForm({ id, closed }: { id: Id; closed: boolean }) {
  const ws = useWs();
  const d = ws.M.deal(id)!;
  const f = useLegacyForm(dealEditSchema, {
    stage: d.stage,
    next: isoDate(d.next),
    title: d.title,
    value: d.value ? String(d.value) : '',
    services: d.services,
    notes: d.notes,
  });
  return (
    <form
      noValidate
      onSubmit={f.handleSubmit(async (v) => {
        await ws.act({
          type: 'deal.update',
          id,
          stage: closed ? undefined : v.stage,
          next: closed ? undefined : v.next,
          title: v.title,
          value: v.value,
          services: v.services,
          notes: v.notes,
        });
        ws.toast('Saved.');
      })}
    >
      <div className="f2">
        <div>
          <label className="lbl" htmlFor="dd1">
            Stage
          </label>
          <select className="in" id="dd1" disabled={closed} {...f.register('stage')}>
            <Options list={closed ? [d.stage] : ACTIVE_STAGES} />
          </select>
        </div>
        <div>
          <label className="lbl" htmlFor="dd2">
            Next follow-up
          </label>
          <input className="in" id="dd2" type="date" disabled={closed} {...f.register('next')} />
        </div>
        <div>
          <label className="lbl" htmlFor="dd3">
            Deal title
          </label>
          <input className="in" id="dd3" {...f.register('title')} />
        </div>
        <div>
          <label className="lbl" htmlFor="dd4">
            Value (₹)
          </label>
          <input className="in" id="dd4" type="number" min={0} {...f.register('value')} />
        </div>
      </div>
      <label className="lbl" htmlFor="dd5">
        What you are offering
      </label>
      <input className="in" id="dd5" {...f.register('services')} />
      <label className="lbl" htmlFor="dd6">
        Notes (private)
      </label>
      <textarea className="in" id="dd6" {...f.register('notes')} />
      <div className="row mt">
        <button className="btn pri" type="submit">
          Save
        </button>
        {!closed ? (
          <>
            <button className="btn acc" type="button" onClick={() => ws.openModal(<WonModal id={id} />)}>
              Mark as won
            </button>
            <button className="btn dng" type="button" onClick={() => ws.openModal(<LostModal id={id} />)}>
              Mark as lost
            </button>
          </>
        ) : null}
      </div>
    </form>
  );
}

function ConversationForm({ id }: { id: Id }) {
  const ws = useWs();
  const f = useLegacyForm(conversationSchema, {
    type: 'Message',
    next: isoDate(ws.M.addDays(ws.S.set.followDays)),
    t: '',
  });
  return (
    <>
      <h4>Log a conversation</h4>
      <form
        noValidate
        onSubmit={f.handleSubmit(
          async (v) => {
            await ws.act({ type: 'deal.logActivity', id, activity: v.type, t: v.t, next: v.next });
            ws.toast('Logged.');
          },
          (e) => ws.toast(String(Object.values(e)[0]?.message ?? ''), true)
        )}
      >
        <div className="f2">
          <div>
            <label className="lbl" htmlFor="li1">
              Type
            </label>
            <select className="in" id="li1" {...f.register('type')}>
              <Options list={ACTIVITY_TYPES} />
            </select>
          </div>
          <div>
            <label className="lbl" htmlFor="li2">
              Next follow-up
            </label>
            <input className="in" id="li2" type="date" {...f.register('next')} />
          </div>
        </div>
        <label className="lbl" htmlFor="li3">
          What happened
        </label>
        <input className="in" id="li3" placeholder="e.g. Sent rate card on WhatsApp" {...f.register('t')} />
        <div className="row mt">
          <button className="btn" type="submit">
            Log it
          </button>
        </div>
      </form>
    </>
  );
}
