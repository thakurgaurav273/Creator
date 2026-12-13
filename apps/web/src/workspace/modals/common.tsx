import {
  FEEDBACK_KINDS,
  IN_APP_REPORT_REASONS,
  isoDate,
  SETUP_CALL_MODES,
  SETUP_CALL_TIMES,
  SOURCES,
  feedbackSchema,
  logEnquirySchema,
  reportSchema,
  setupCallSchema,
  taskSchema,
} from '@grovyn/contracts';
import { Icon } from '@grovyn/ui';
import { useWs } from '../context';
import { CancelButton, FormError, Modal, useLegacyForm } from '../Modal';
import { confetti, Options } from '../ui';
import { copyText } from '../clipboard';
import { routeMeta } from '../routes';
import type { ActionResult } from '../data/actions';
import { InvoiceNewModal } from './money';
import { PlanModal } from './planner';

/** Shows the legacy "all set up" celebration once, after a write that completed the checklist. */
export function useSetupCelebration() {
  const ws = useWs();
  return (r: ActionResult | undefined) => {
    if (r?.setupCompleted) {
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
        await ws.act({ type: 'task.create', t: v.t, due: v.due });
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
        const r = await ws.act({
          type: 'deal.quick',
          brand: v.brand,
          src: v.src,
          value: v.value,
          what: v.what,
          msg: v.msg,
        });
        ws.toast('Saved. "Reply to ' + (r.brandName ?? v.brand) + '" is on today\'s list.');
        celebrate(r);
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
            <Options list={SOURCES.filter((s) => s !== 'My pitch' && s !== 'Grovyn enquiry')} />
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
        const r = await ws.act({ type: 'setupCall.request', mode: v.mode, time: v.time, phone: v.phone, note: v.note });
        ws.toast('Request sent. The Grovyn team will reach out to schedule.');
        celebrate(r);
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
  const page = ws.S.acct === 'live' ? (routeMeta(ws.route)?.t ?? 'Today') : 'Application status';
  const f = useLegacyForm(feedbackSchema, { k: 'An idea', m: '', ok: true });
  return (
    <Modal
      title="Send feedback"
      onSubmit={f.handleSubmit(async (v) => {
        await ws.act({ type: 'feedback.send', k: v.k, m: v.m, ok: v.ok, page });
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
  const link = 'https://creator.grovyn.in/creators/' + ws.S.me.slug;
  const markShared = async () => {
    await ws.act({ type: 'setup.shared' });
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
                .share({ title: ws.S.me.display, url: link })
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

/** Legacy reportModal (WS L1545). The report is stored and reviewed by the Grovyn team (P6). */
export function ReportModal({
  name,
  target,
  id,
  onDone,
}: {
  name: string;
  target: 'enquiry' | 'brand' | 'person';
  id: number;
  onDone?: (blocked: boolean) => void;
}) {
  const ws = useWs();
  const f = useLegacyForm(reportSchema, { r: 'Spam requests', d: '', block: false });
  return (
    <Modal
      title={'Report ' + name}
      onSubmit={f.handleSubmit(async (v) => {
        await ws.act({ type: 'report.create', target, id, reason: v.r, details: v.d, block: v.block });
        ws.toast('Report sent. Thank you.');
        ws.closeModal();
        onDone?.(v.block);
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
      <label className="row sm mt">
        <input type="checkbox" {...f.register('block')} /> Also block them
      </label>
    </Modal>
  );
}
