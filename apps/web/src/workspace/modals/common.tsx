import { useQueryClient } from '@tanstack/react-query';
import type { SetupChecklist } from '@grovyn/api-client';
import {
  FEEDBACK_KINDS,
  IN_APP_REPORT_REASONS,
  isoDate,
  SETUP_CALL_MODES,
  SETUP_CALL_TIMES,
  feedbackSchema,
  logEnquirySchema,
  reportSchema,
  setupCallSchema,
  taskSchema,
} from '@grovyn/contracts';
import { Icon } from '@grovyn/ui';
import { client, keys } from '../../api';
import { useWs } from '../context';
import { CancelButton, FormError, Modal, useLegacyForm } from '../Modal';
import { confetti, Options } from '../ui';
import { copyText } from '../clipboard';
import { routeMeta } from '../routes';
import {
  CREATOR_SOURCE_LABELS,
  FEEDBACK_KIND,
  REPORT_REASON,
  SETUP_CALL_MODE,
  SETUP_CALL_TIME,
  SOURCE,
} from '../data/labels';
import { orNull, paiseOf } from '../data/server';
import { InvoiceNewModal } from './money';
import { PlanModal } from './planner';

/**
 * The legacy "all set up" celebration: shown once, when a write completes the setup checklist. It compares the
 * server's checklist before and after the write (GET /me/setup-checklist).
 */
export function useSetupCelebration() {
  const ws = useWs();
  const qc = useQueryClient();
  const key = keys.of('getSetupChecklist');
  return async () => {
    const before = qc.getQueryData<SetupChecklist>(key);
    const after = await qc
      .fetchQuery({ queryKey: key, queryFn: () => client.getSetupChecklist({}), staleTime: 0 })
      .catch(() => null);
    if (before && !before.allDone && after?.allDone) {
      confetti();
      ws.toast("You're all set up. Welcome to the founding batch!");
    }
  };
}

export function TaskNewModal() {
  const ws = useWs();
  const f = useLegacyForm(taskSchema, { t: '', due: isoDate(ws.now) });
  return (
    <Modal
      title="Add a task"
      onSubmit={f.handleSubmit(async (v) => {
        await ws.run(() => client.createTask({ body: { title: v.t.trim(), dueOn: v.due || null } }));
        ws.toast('Task added.');
        ws.closeModal();
      })}
      footer={
        <>
          <CancelButton />
          <button className="btn pri" type="submit">
            Add task
          </button>
        </>
      }
    >
      <label className="lbl" htmlFor="tn1">
        What needs doing
      </label>
      <input className="in" id="tn1" {...f.register('t')} />
      <label className="lbl" htmlFor="tn2">
        Due
      </label>
      <input className="in" id="tn2" type="date" {...f.register('due')} />
      <FormError msg={f.error} />
    </Modal>
  );
}

export function LogEnquiryModal() {
  const ws = useWs();
  const celebrate = useSetupCelebration();
  const f = useLegacyForm(logEnquirySchema, { brand: '', src: 'Instagram DM', value: '', what: '', msg: '' });
  return (
    <Modal
      title="Log an enquiry"
      onSubmit={f.handleSubmit(async (v) => {
        const r = await ws.run(() =>
          client.logEnquiry({
            body: {
              brandName: v.brand.trim(),
              source: SOURCE.code(v.src) as never,
              budgetPaise: paiseOf(v.value),
              ask: orNull(v.what),
              message: orNull(v.msg),
            },
          })
        );
        ws.toast('Saved. "Reply to ' + r.brand.name + '" is on today\'s list.');
        await celebrate();
        ws.closeModal();
      })}
      footer={
        <>
          <CancelButton />
          <button className="btn pri" type="submit">
            Save enquiry
          </button>
        </>
      }
    >
      <p className="sm mut">
        A brand reached out on Instagram, WhatsApp or email? Capture it quickly and Grovyn puts &quot;reply&quot; on
        today&apos;s list.
      </p>
      <label className="lbl" htmlFor="le1">
        Brand
      </label>
      <input className="in" id="le1" list="brandlist" autoComplete="off" {...f.register('brand')} />
      <div className="f2">
        <div>
          <label className="lbl" htmlFor="le2">
            Where it came from
          </label>
          <select className="in" id="le2" {...f.register('src')}>
            <Options list={CREATOR_SOURCE_LABELS.filter((s) => s !== 'My pitch')} />
          </select>
        </div>
        <div>
          <label className="lbl" htmlFor="le3">
            Budget, if mentioned (₹)
          </label>
          <input className="in" id="le3" type="number" min={0} {...f.register('value')} />
        </div>
      </div>
      <label className="lbl" htmlFor="le4">
        What they want
      </label>
      <input className="in" id="le4" placeholder="e.g. 2 Reels for a menu launch" {...f.register('what')} />
      <label className="lbl" htmlFor="le5">
        Paste their message (optional)
      </label>
      <textarea className="in" id="le5" {...f.register('msg')} />
      <FormError msg={f.error} />
    </Modal>
  );
}

export function SetupCallModal() {
  const ws = useWs();
  const celebrate = useSetupCelebration();
  const f = useLegacyForm(setupCallSchema, { mode: 'Phone call', time: 'Evening', phone: '', note: '' });
  return (
    <Modal
      title="Book your free setup call"
      onSubmit={f.handleSubmit(async (v) => {
        await ws.run(() =>
          client.requestSetupCall({
            body: {
              mode: SETUP_CALL_MODE.code(v.mode),
              time: SETUP_CALL_TIME.code(v.time),
              phone: v.phone.trim(),
              note: orNull(v.note),
            },
          })
        );
        ws.toast('Request sent. The Grovyn team will reach out to schedule.');
        await celebrate();
        ws.closeModal();
      })}
      footer={
        <>
          <CancelButton />
          <button className="btn pri" type="submit">
            Request my call
          </button>
        </>
      }
    >
      <p className="sm">As a founding creator, our team will help you set up your profile and media kit for free.</p>
      <div className="f2">
        <div>
          <label className="lbl" htmlFor="sc1">
            How would you like to meet?
          </label>
          <select className="in" id="sc1" {...f.register('mode')}>
            <Options list={SETUP_CALL_MODES} />
          </select>
        </div>
        <div>
          <label className="lbl" htmlFor="sc2">
            Best time
          </label>
          <select className="in" id="sc2" {...f.register('time')}>
            <Options list={SETUP_CALL_TIMES} />
          </select>
        </div>
      </div>
      <label className="lbl" htmlFor="sc3">
        Phone or WhatsApp number (private)
      </label>
      <input className="in" id="sc3" inputMode="tel" placeholder="+91" {...f.register('phone')} />
      <label className="lbl" htmlFor="sc4">
        Anything you want help with? (optional)
      </label>
      <textarea className="in" id="sc4" style={{ minHeight: 64 }} {...f.register('note')} />
      <FormError msg={f.error} />
    </Modal>
  );
}

export function FeedbackModal() {
  const ws = useWs();
  const page = routeMeta(ws.route)?.t ?? 'Today';
  const f = useLegacyForm(feedbackSchema, { k: 'An idea', m: '', ok: true });
  return (
    <Modal
      title="Send feedback"
      onSubmit={f.handleSubmit(async (v) => {
        await ws.run(() =>
          client.sendFeedback({
            body: {
              kind: FEEDBACK_KIND.code(v.k),
              message: v.m.trim(),
              contactOk: !!v.ok,
              route: '/app/' + ws.route,
              userAgent: navigator.userAgent.slice(0, 300),
            },
          })
        );
        ws.toast('Thank you! Your feedback reached the Grovyn team.');
        ws.closeModal();
      })}
      footer={
        <>
          <CancelButton />
          <button className="btn pri" type="submit">
            Send feedback
          </button>
        </>
      }
    >
      <p className="sm">
        Tell us what&apos;s working, what&apos;s confusing or what you wish Grovyn did. The team reads every message.
      </p>
      <label className="lbl" htmlFor="fb1">
        What kind?
      </label>
      <select className="in" id="fb1" {...f.register('k')}>
        <Options list={FEEDBACK_KINDS} />
      </select>
      <label className="lbl" htmlFor="fb2">
        Your message
      </label>
      <textarea className="in" id="fb2" maxLength={1500} {...f.register('m')} />
      <label className="row sm mt">
        <input type="checkbox" style={{ accentColor: 'var(--ink)' }} {...f.register('ok')} /> The Grovyn team can
        contact me about this
      </label>
      <p className="xs mut">We&apos;ll also note the page you were on: {page}.</p>
      <FormError msg={f.error} />
    </Modal>
  );
}

export function ShareModal() {
  const ws = useWs();
  const link = ws.profile.publicUrl;
  const markShared = async () => {
    await ws.run(() => client.markProfileShared({})).catch(() => undefined);
  };
  return (
    <Modal
      title="Share your profile"
      footer={
        <button className="btn" type="button" onClick={ws.closeModal}>
          Done
        </button>
      }
    >
      <p className="sm">
        <code>{link}</code>
      </p>
      <div className="row">
        <button
          className="btn pri"
          type="button"
          onClick={async () => {
            if (await copyText(link)) {
              ws.toast('Profile link copied.');
              await markShared();
            } else ws.toast('Copy is not available here. Select the text and copy it.', true);
          }}
        >
          <Icon name="copy" size={15} />
          Copy link
        </button>
        <a
          className="btn"
          href={'https://wa.me/?text=' + encodeURIComponent('See my work on Grovyn: ' + link)}
          target="_blank"
          rel="noopener"
          onClick={markShared}
        >
          <Icon name="msg" size={15} />
          WhatsApp
        </a>
        {typeof navigator !== 'undefined' && 'share' in navigator ? (
          <button
            className="btn"
            type="button"
            onClick={() =>
              navigator
                .share({ title: ws.profile.displayName, url: link })
                .then(markShared)
                .catch(() => undefined)
            }
          >
            More
          </button>
        ) : null}
      </div>
      <h4>For your Instagram bio</h4>
      <div className="dl sm">My work, links and brand enquiries, all in one place: {link}</div>
    </Modal>
  );
}

export function QuickAddModal() {
  const ws = useWs();
  const items: [string, 'inbox' | 'check' | 'wallet' | 'cal' | 'share' | 'msg', string, () => void][] = [
    ['log-enq', 'inbox', 'Log an enquiry', () => ws.openModal(<LogEnquiryModal />)],
    ['task-new', 'check', 'Add a task', () => ws.openModal(<TaskNewModal />)],
    ['inv-new', 'wallet', 'New invoice', () => ws.openModal(<InvoiceNewModal collabId={null} />)],
    ['plan-new', 'cal', 'New content idea', () => ws.openModal(<PlanModal id={null} />)],
    ['share', 'share', 'Share my profile', () => ws.openModal(<ShareModal />)],
    ['feedback', 'msg', 'Send feedback', () => ws.openModal(<FeedbackModal />)],
  ];
  return (
    <Modal title="Quick add">
      <div className="qa-grid">
        {items.map((x) => (
          <button key={x[0]} type="button" onClick={x[3]}>
            <Icon name={x[1]} size={20} />
            {x[2]}
          </button>
        ))}
      </div>
    </Modal>
  );
}

/** What a report is about: an enquiry in the inbox, or another creator (by profile slug). */
export type ReportTarget = { kind: 'enquiry'; id: string } | { kind: 'person'; slug: string };

/** Legacy reportModal (WS L1545). The report is stored and reviewed by the Grovyn team (P6). */
export function ReportModal({
  name,
  target,
  onDone,
}: {
  name: string;
  target: ReportTarget;
  onDone?: (blocked: boolean) => void;
}) {
  const ws = useWs();
  const f = useLegacyForm(reportSchema, { r: 'Spam requests', d: '', block: false });
  return (
    <Modal
      title={'Report ' + name}
      onSubmit={f.handleSubmit(async (v) => {
        const reason = REPORT_REASON.code(v.r) ?? 'OTHER';
        const details = orNull(v.d);
        await ws.run(async () => {
          if (target.kind === 'enquiry') await client.reportEnquiry({ id: target.id, body: { reason, details } });
          else {
            await client.createReport({ body: { target: { type: 'CREATOR', slug: target.slug }, reason, details } });
            if (v.block) await client.blockCreator({ body: { slug: target.slug } });
          }
        });
        ws.toast(
          v.block && target.kind === 'person' ? 'Report sent and ' + name + ' blocked.' : 'Report sent. Thank you.'
        );
        ws.closeModal();
        onDone?.(target.kind === 'person' && !!v.block);
      })}
      footer={
        <>
          <CancelButton />
          <button className="btn pri" type="submit">
            Send report
          </button>
        </>
      }
    >
      <p className="sm">The Grovyn team reviews every report. The other side is not told who reported them.</p>
      <label className="lbl" htmlFor="rr1">
        Reason
      </label>
      <select className="in" id="rr1" {...f.register('r')}>
        <Options list={IN_APP_REPORT_REASONS} />
      </select>
      <label className="lbl" htmlFor="rr2">
        Details (optional)
      </label>
      <textarea className="in" id="rr2" {...f.register('d')} />
      {target.kind === 'person' ? (
        <label className="row sm mt">
          <input type="checkbox" {...f.register('block')} /> Also block them
        </label>
      ) : null}
    </Modal>
  );
}
