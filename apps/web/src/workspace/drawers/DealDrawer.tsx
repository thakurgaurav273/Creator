// Deal drawer (legacy openDeal, WS L1180–1260) on /me/deals/{id} and its activities. Every write sends the deal's
// version, so a change made in another tab is never silently overwritten (409 → the toast says to reload).
import { useState } from 'react';
import type { Deal } from '@grovyn/api-client';
import {
  ACTIVE_STAGES,
  ACTIVITY_TYPES,
  addDays,
  conversationSchema,
  dealEditSchema,
  fmtDay,
  HTTP_OR_HTTPS,
  isoDate,
} from '@grovyn/contracts';
import { Icon } from '@grovyn/ui';
import { client, keys, useApi } from '../../api';
import { RemoveButton } from '../modals/manage';
import { useWs } from '../context';
import { useLegacyForm } from '../Modal';
import { Badge, DrawerHead, Options } from '../ui';
import { ReportModal } from '../modals/common';
import { LostModal, useSettings, WonModal } from '../modals/deals';
import { copyText } from '../clipboard';
import { ACTIVITY, LOST_REASON, STAGE, USER_ACTIVITY } from '../data/labels';
import { at, money, orNull, paiseOf, rupeesOf } from '../data/server';

const isClosed = (d: Deal) => d.stage === 'WON' || d.stage === 'LOST';

export function DealDrawer({ id }: { id: string }) {
  const ws = useWs();
  const q = useApi(keys.of('getDeal', id), () => client.getDeal({ id }));
  const acts = useApi(keys.of('listDealActivities', id), () => client.listDealActivities({ id }));
  const d = q.data;
  const accepted = useApi(keys.of('listInbox', 'ACCEPTED'), () => client.listInbox({ query: { status: 'ACCEPTED' } }), {
    enabled: !!d?.fromGrovynEnquiry,
  });
  const [ln, setLn] = useState('');
  const [lu, setLu] = useState('');
  if (!d)
    return (
      <DrawerHead
        kicker="DEAL"
        title={q.isError ? 'This deal is not available.' : 'Loading…'}
        onClose={ws.closeDrawer}
      />
    );
  const enquiry = accepted.data?.items.find((e) => e.dealId === d.id);
  const closed = isClosed(d);
  const link = ws.profile.publicUrl;
  const me = ws.profile.displayName;
  const city = ws.profile.location.city ?? ws.profile.location.district?.name ?? '';
  const offer = d.servicesText || '';
  const TPL: [string, string][] = [
    [
      'Pitch',
      'Hi ' +
        d.brand.name +
        ' team, I am ' +
        me +
        (city ? ', a creator from ' + city : ', a creator') +
        '. I would love to create ' +
        (offer || 'content') +
        ' for you. My work: ' +
        link,
    ],
    [
      'Follow-up',
      'Hi ' +
        d.brand.name +
        ' team, following up on my message about ' +
        (offer || 'a collaboration') +
        '. Happy to adjust the plan to fit your goals.',
    ],
    [
      'Quote',
      'Thanks for your interest! For ' +
        (offer || 'this work') +
        ' my fee is ' +
        (d.valuePaise ? money(d.valuePaise) : '[fee]') +
        '. Payment: 50% advance, 50% on publishing.',
    ],
  ];
  const logs = acts.data?.items ?? [];
  return (
    <>
      <DrawerHead
        kicker={'DEAL · ' + d.brand.name}
        title={d.title}
        sub={STAGE.label(d.stage) + (d.valuePaise ? ' · ' + money(d.valuePaise) : '')}
        right={
          <button className="btn sm" type="button" onClick={() => ws.openDrawer({ kind: 'brand', id: d.brand.id })}>
            Brand
          </button>
        }
        onClose={ws.closeDrawer}
      />
      {d.fromGrovynEnquiry ? (
        <div className="phase mt" style={{ marginBottom: 0 }}>
          <Icon name="shield" />
          <span>
            Routed to you by the Grovyn team.
            {enquiry ? (
              <>
                {' '}
                Something feels off?{' '}
                <button
                  className="btn sm gh"
                  type="button"
                  onClick={() =>
                    ws.openModal(<ReportModal name={d.brand.name} target={{ kind: 'enquiry', id: enquiry.id }} />)
                  }
                >
                  Report it
                </button>
              </>
            ) : null}
          </span>
        </div>
      ) : null}
      {d.stage === 'LOST' ? (
        <div className="phase mt" style={{ marginBottom: 0 }}>
          Lost: {d.lostReason ? LOST_REASON.label(d.lostReason) : 'No reason recorded'}{' '}
          <button
            className="btn sm"
            type="button"
            onClick={() =>
              void ws
                .run(() => client.reopenDeal({ id: d.id, body: { version: d.version } }))
                .then(() => ws.toast('Reopened.'))
                .catch(() => undefined)
            }
          >
            Reopen
          </button>
        </div>
      ) : null}
      {d.collaborationId ? (
        <div className="phase mt" style={{ marginBottom: 0 }}>
          <Icon name="check" />
          <span>
            Won. Work is tracked in the collaboration.{' '}
            <button
              className="btn sm"
              type="button"
              onClick={() => ws.openDrawer({ kind: 'collab', id: d.collaborationId! }, 'overview')}
            >
              Open collaboration
            </button>
          </span>
        </div>
      ) : null}
      <DealForm key={d.id + d.version} d={d} />
      {!closed ? <ConversationForm key={'c' + d.id + logs.length} d={d} /> : null}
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
              <a className="grow" href={l.url} target="_blank" rel="noopener noreferrer">
                {l.name}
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
            try {
              await ws.run(() =>
                client.updateDeal({
                  id: d.id,
                  body: { version: d.version, links: [...d.links, { name: ln.trim(), url: lu.trim() }] },
                })
              );
              setLn('');
              setLu('');
            } catch {
              /* the toast says why */
            }
          }}
        >
          Add
        </button>
      </div>
      <h4>History</h4>
      {logs.length ? (
        <ul className="list">
          {logs.map((l) => (
            <li className="sm" key={l.id}>
              <span className="grow">
                <Badge text={ACTIVITY.label(l.kind)} />{' '}
                {l.body ??
                  (l.kind === 'STAGE_CHANGED' && l.toStage
                    ? (l.fromStage ? STAGE.label(l.fromStage) + ' → ' : '') + STAGE.label(l.toStage)
                    : '')}
              </span>
              <span className="xs mut">{fmtDay(at(l.at))}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="sm mut">Nothing logged yet.</p>
      )}
    </>
  );
}

function DealForm({ d }: { d: Deal }) {
  const ws = useWs();
  const closed = isClosed(d);
  const f = useLegacyForm(dealEditSchema, {
    stage: STAGE.label(d.stage) as (typeof ACTIVE_STAGES)[number],
    next: d.nextFollowUpOn ?? '',
    title: d.title,
    value: rupeesOf(d.valuePaise),
    services: d.servicesText ?? '',
    notes: d.notes ?? '',
  });
  return (
    <form
      noValidate
      onSubmit={f.handleSubmit(async (v) => {
        try {
          await ws.run(async () => {
            let version = d.version;
            const stage = STAGE.code(v.stage);
            if (!closed && stage && stage !== d.stage && stage !== 'WON' && stage !== 'LOST')
              version = (await client.moveDealStage({ id: d.id, body: { version, stage } })).version;
            return client.updateDeal({
              id: d.id,
              body: {
                version,
                title: v.title.trim(),
                valuePaise: paiseOf(v.value),
                servicesText: orNull(v.services),
                notes: orNull(v.notes),
                ...(closed ? {} : { nextFollowUpOn: v.next || null }),
              },
            });
          });
          ws.toast('Saved.');
        } catch {
          /* the toast says why */
        }
      })}
    >
      <div className="f2">
        <div>
          <label className="lbl" htmlFor="dd1">
            Stage
          </label>
          <select className="in" id="dd1" disabled={closed} {...f.register('stage')}>
            <Options list={closed ? [STAGE.label(d.stage)] : ACTIVE_STAGES} />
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
            <button className="btn acc" type="button" onClick={() => ws.openModal(<WonModal id={d.id} />)}>
              Mark as won
            </button>
            <button
              className="btn dng"
              type="button"
              onClick={() => ws.openModal(<LostModal id={d.id} version={d.version} />)}
            >
              Mark as lost
            </button>
          </>
        ) : null}
        <RemoveButton
          label="Delete deal"
          ask="Delete this deal? A collaboration made from it stays."
          done="Deal deleted."
          write={() => client.deleteDeal({ id: d.id })}
          after={ws.closeDrawer}
        />
      </div>
    </form>
  );
}

function ConversationForm({ d }: { d: Deal }) {
  const settings = useSettings();
  if (!settings.data) return null;
  return <ConversationFields d={d} followDays={settings.data.followUpDays} />;
}

function ConversationFields({ d, followDays }: { d: Deal; followDays: number }) {
  const ws = useWs();
  const f = useLegacyForm(conversationSchema, {
    type: 'Message',
    next: isoDate(addDays(ws.now, followDays)),
    t: '',
  });
  return (
    <>
      <h4>Log a conversation</h4>
      <form
        noValidate
        onSubmit={f.handleSubmit(
          async (v) => {
            try {
              await ws.run(() =>
                client.logDealActivity({
                  id: d.id,
                  body: { kind: USER_ACTIVITY.code(v.type), body: v.t.trim(), nextFollowUpOn: v.next || null },
                })
              );
              ws.toast('Logged.');
            } catch {
              /* the toast says why */
            }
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
