import { useState } from 'react';
import type {
  ApplicationRecord,
  ConsoleState,
  CreatorRecord,
  RoleKey,
  SafetySeverity,
  StaffMember,
} from '../types';
import { age, fD, ROLES, W } from '../utils/helpers';
import { Icon } from './Icon';
import { EmptyState, ModalShell } from './Primitives';

export type ActiveModal =
  | { type: 'reauth'; then: () => void }
  | { type: 'confirm'; title: string; body: string; label: string; then: () => void }
  | { type: 'approve-blocked'; app: ApplicationRecord }
  | { type: 'approve'; app: ApplicationRecord }
  | { type: 'ask'; app: ApplicationRecord }
  | { type: 'reject'; app: ApplicationRecord }
  | { type: 'reconsider'; app: ApplicationRecord }
  | { type: 'changes'; creator: CreatorRecord }
  | { type: 'unpublish'; creator: CreatorRecord }
  | { type: 'verify'; creator: CreatorRecord; socialIndex: number }
  | { type: 'suspend'; creator: CreatorRecord }
  | { type: 'new-case' }
  | { type: 'tprev'; tpl: string }
  | { type: 'sessions'; staffId: number }
  | { type: 'invite' }
  | null;

export function ConsoleModals({
  modal,
  state,
  now,
  onClose,
  onResendLink,
  onConfirmApprove,
  onConfirmAsk,
  onConfirmReject,
  onConfirmReconsider,
  onConfirmChanges,
  onConfirmUnpublish,
  onConfirmVerify,
  onProceedSuspend,
  onConfirmNewCase,
  onRevokeSession,
  onRevokeAllSessions,
  onProceedInvite,
}: {
  modal: ActiveModal;
  state: ConsoleState;
  now: Date;
  onClose: () => void;
  onResendLink: (appId: number) => void;
  onConfirmApprove: (app: ApplicationRecord, note: string) => void;
  onConfirmAsk: (app: ApplicationRecord, message: string) => void;
  onConfirmReject: (
    app: ApplicationRecord,
    reasonKey: string,
    message: string,
    note: string,
    allowReapply: boolean
  ) => void;
  onConfirmReconsider: (app: ApplicationRecord, reason: string) => void;
  onConfirmChanges: (creator: CreatorRecord, msg: string) => void;
  onConfirmUnpublish: (creator: CreatorRecord, reason: string) => void;
  onConfirmVerify: (creator: CreatorRecord, socialIndex: number, method: string) => void;
  onProceedSuspend: (creator: CreatorRecord, reason: string) => void;
  onConfirmNewCase: (payload: {
    type: string;
    sev: SafetySeverity;
    subject: string;
    ev: string;
  }) => void;
  onRevokeSession: (staffId: number, idx: number) => void;
  onRevokeAllSessions: (staffId: number) => void;
  onProceedInvite: (name: string, email: string, roles: RoleKey[]) => void;
}) {
  if (!modal) return null;

  switch (modal.type) {
    case 'reauth':
      return <ReauthModal onClose={onClose} onSuccess={modal.then} />;
    case 'confirm':
      return (
        <ModalShell
          title={modal.title}
          onClose={onClose}
          onSubmit={() => {
            onClose();
            modal.then();
          }}
          body={<p className="sm">{modal.body}</p>}
          footer={
            <>
              <button className="btn" type="button" onClick={onClose}>
                Cancel
              </button>
              <button className="btn dngf" type="submit">
                {modal.label}
              </button>
            </>
          }
        />
      );
    case 'approve-blocked':
      return (
        <ModalShell
          title="Approval blocked"
          onClose={onClose}
          body={
            <p className="sm">
              {modal.app.name} has not confirmed their email. Approving now would unlock a workspace
              they cannot sign in to.
            </p>
          }
          footer={
            <>
              <button className="btn" type="button" onClick={onClose}>
                Close
              </button>
              <button
                className="btn pri"
                type="button"
                onClick={() => {
                  onClose();
                  onResendLink(modal.app.id);
                }}
              >
                Resend confirmation link
              </button>
            </>
          }
        />
      );
    case 'approve':
      return (
        <ApproveModal
          app={modal.app}
          rubric={state.rubric}
          onClose={onClose}
          onConfirm={(note) => {
            onClose();
            onConfirmApprove(modal.app, note);
          }}
        />
      );
    case 'ask':
      return (
        <AskInfoModal
          templates={state.infoT}
          onClose={onClose}
          onConfirm={(msg) => {
            onClose();
            onConfirmAsk(modal.app, msg);
          }}
        />
      );
    case 'reject':
      return (
        <RejectModal
          app={modal.app}
          reasons={state.reasons}
          cooldown={state.set.cooldown}
          onClose={onClose}
          onConfirm={(reasonKey, message, note, allowReapply) => {
            onClose();
            onConfirmReject(modal.app, reasonKey, message, note, allowReapply);
          }}
        />
      );
    case 'reconsider':
      return (
        <SingleTextareaModal
          title="Reopen for reconsideration"
          intro="Use this when the creator appeals or new information shows the decision may have been wrong. The original decision stays in the history."
          label="Reason (recorded)"
          submitLabel="Reopen"
          submitCls="pri"
          minLen={10}
          minErr="Write at least 10 characters."
          onClose={onClose}
          onConfirm={(r) => {
            onClose();
            onConfirmReconsider(modal.app, r);
          }}
        />
      );
    case 'changes':
      return (
        <SingleTextareaModal
          title="Request changes"
          label={`What should ${modal.creator.name} change? (sent to the creator)`}
          submitLabel="Send"
          submitCls="pri"
          minLen={10}
          minErr="Write at least 10 characters."
          onClose={onClose}
          onConfirm={(m) => {
            onClose();
            onConfirmChanges(modal.creator, m);
          }}
        />
      );
    case 'unpublish':
      return (
        <SingleTextareaModal
          title={`Unpublish ${modal.creator.name}`}
          intro="The public page stops showing right away. The creator keeps their account and is told why."
          label="Reason (sent to the creator)"
          submitLabel="Unpublish"
          submitCls="dngf"
          minLen={10}
          minErr="Write at least 10 characters."
          onClose={onClose}
          onConfirm={(r) => {
            onClose();
            onConfirmUnpublish(modal.creator, r);
          }}
        />
      );
    case 'verify':
      return (
        <VerifySocialModal
          platform={modal.creator.socials[modal.socialIndex]?.p || 'Social'}
          now={now}
          onClose={onClose}
          onConfirm={(m) => {
            onClose();
            onConfirmVerify(modal.creator, modal.socialIndex, m);
          }}
        />
      );
    case 'suspend':
      return (
        <SuspendModal
          creator={modal.creator}
          onClose={onClose}
          onProceed={(r) => onProceedSuspend(modal.creator, r)}
        />
      );
    case 'new-case':
      return (
        <NewCaseModal
          onClose={onClose}
          onConfirm={(payload) => {
            onClose();
            onConfirmNewCase(payload);
          }}
        />
      );
    case 'tprev':
      return (
        <ModalShell
          title={`Preview: ${W(modal.tpl)}`}
          onClose={onClose}
          body={
            <>
              <p className="xs mut">Subject</p>
              <p>
                <b>{W(modal.tpl)}</b>
              </p>
              <div className="card sm" style={{ boxShadow: 'none' }}>
                Hi there,
                <br />
                <br />
                This is a preview of the {W(modal.tpl).toLowerCase()} email. Real emails include the
                reference, one clear next step and the support address.
                <br />
                <br />
                Grovyn Creator Network
              </div>
            </>
          }
          footer={
            <button className="btn" type="button" onClick={onClose}>
              Close
            </button>
          }
        />
      );
    case 'sessions': {
      const sf: StaffMember | undefined = state.staff.find((s) => s.id === modal.staffId);
      if (!sf) return null;
      return (
        <ModalShell
          title={`${sf.name}: sessions`}
          onClose={onClose}
          body={
            sf.sessions.length ? (
              <ul className="list">
                {sf.sessions.map((s, i) => (
                  <li className="sm" key={i}>
                    <span className="grow">
                      <b>{s.dev}</b>
                      <br />
                      <span className="xs mut">
                        Active {age(s.at, now)} ago{s.cur ? ' · this session' : ''}
                      </span>
                    </span>
                    {!s.cur && (
                      <button
                        className="btn sm dng"
                        type="button"
                        onClick={() => {
                          onClose();
                          onRevokeSession(sf.id, i);
                        }}
                      >
                        Sign out
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState title="No active sessions." />
            )
          }
          footer={
            <>
              <button className="btn" type="button" onClick={onClose}>
                Close
              </button>
              {sf.sessions.length > 0 && (
                <button
                  className="btn dng"
                  type="button"
                  onClick={() => {
                    onClose();
                    onRevokeAllSessions(sf.id);
                  }}
                >
                  Sign out everywhere
                </button>
              )}
            </>
          }
        />
      );
    }
    case 'invite':
      return <InviteModal onClose={onClose} onProceed={onProceedInvite} />;
  }
}

function ReauthModal({ onClose, onSuccess }: { onClose: () => void; onSuccess: () => void }) {
  const [p, setP] = useState('');
  const [c, setC] = useState('');
  const [err, setErr] = useState('');

  return (
    <ModalShell
      title="Confirm it's you"
      onClose={onClose}
      onSubmit={() => {
        if (!p || !/^\d{6}$/.test(c)) {
          setErr('Enter your password and a 6-digit code.');
          return;
        }
        onClose();
        onSuccess();
      }}
      body={
        <>
          <p className="sm mut">
            This action needs your password and a fresh authenticator code.
          </p>
          <label className="lbl" htmlFor="ra1">
            Password
          </label>
          <input
            className="in"
            id="ra1"
            type="password"
            autoComplete="current-password"
            value={p}
            onChange={(e) => setP(e.target.value)}
          />
          <label className="lbl" htmlFor="ra2">
            6-digit code
          </label>
          <input
            className="in"
            id="ra2"
            inputMode="numeric"
            autoComplete="one-time-code"
            value={c}
            onChange={(e) => setC(e.target.value)}
          />
          <p className="err">{err}</p>
        </>
      }
      footer={
        <>
          <button className="btn" type="button" onClick={onClose}>
            Cancel
          </button>
          <button className="btn pri" type="submit">
            Confirm
          </button>
        </>
      }
    />
  );
}

function ApproveModal({
  app,
  rubric,
  onClose,
  onConfirm,
}: {
  app: ApplicationRecord;
  rubric: string[];
  onClose: () => void;
  onConfirm: (note: string) => void;
}) {
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');
  const miss = rubric.length - rubric.filter((_, i) => app.rub[i]).length;

  return (
    <ModalShell
      title={`Approve ${app.name}`}
      onClose={onClose}
      onSubmit={() => {
        const trimmed = note.trim();
        if (miss && trimmed.length < 5) {
          setErr('Explain why you are approving with items unticked.');
          return;
        }
        onConfirm(trimmed);
      }}
      body={
        <>
          {miss > 0 && (
            <div className="flag w">
              <Icon name="alert" />
              <span>
                {miss} checklist item{miss > 1 ? 's are' : ' is'} not ticked. You can still approve,
                but the reason goes in the note.
              </span>
            </div>
          )}
          <div className="flag o">
            <Icon name="check" />
            <span>
              The creator receives an approval email and can set up their profile. Nothing becomes
              public until they consent and the profile passes a check.
            </span>
          </div>
          <label className="lbl" htmlFor="ap1">
            Internal note{miss ? ' (required)' : ' (optional)'}
          </label>
          <textarea
            className="in"
            id="ap1"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          <p className="err">{err}</p>
        </>
      }
      footer={
        <>
          <button className="btn" type="button" onClick={onClose}>
            Cancel
          </button>
          <button className="btn acc" type="submit">
            Approve
          </button>
        </>
      }
    />
  );
}

function AskInfoModal({
  templates,
  onClose,
  onConfirm,
}: {
  templates: string[];
  onClose: () => void;
  onConfirm: (msg: string) => void;
}) {
  const [tplIdx, setTplIdx] = useState(0);
  const [msg, setMsg] = useState(templates[0] || '');
  const [err, setErr] = useState('');

  return (
    <ModalShell
      title="Request more information"
      onClose={onClose}
      onSubmit={() => {
        const trimmed = msg.trim();
        if (trimmed.length < 10) {
          setErr('Write at least 10 characters.');
          return;
        }
        onConfirm(trimmed);
      }}
      body={
        <>
          <label className="lbl" htmlFor="as0">
            Start from a template
          </label>
          <select
            className="in"
            id="as0"
            value={tplIdx}
            onChange={(e) => {
              const i = Number(e.target.value);
              setTplIdx(i);
              setMsg(templates[i] || '');
            }}
          >
            {templates.map((t, i) => (
              <option key={i} value={i}>
                {t.slice(0, 64)}…
              </option>
            ))}
          </select>
          <label className="lbl" htmlFor="as1">
            Message to the creator (this is the recorded reason)
          </label>
          <textarea
            className="in"
            id="as1"
            value={msg}
            onChange={(e) => setMsg(e.target.value)}
          />
          <p className="err">{err}</p>
        </>
      }
      footer={
        <>
          <button className="btn" type="button" onClick={onClose}>
            Cancel
          </button>
          <button className="btn pri" type="submit">
            Send request
          </button>
        </>
      }
    />
  );
}

function RejectModal({
  app,
  reasons,
  cooldown,
  onClose,
  onConfirm,
}: {
  app: ApplicationRecord;
  reasons: Record<string, string>;
  cooldown: number;
  onClose: () => void;
  onConfirm: (reasonKey: string, message: string, note: string, allowReapply: boolean) => void;
}) {
  const keys = Object.keys(reasons);
  const [reasonKey, setReasonKey] = useState(keys[0]);
  const [message, setMessage] = useState(reasons[keys[0]] || '');
  const [note, setNote] = useState('');
  const [again, setAgain] = useState(true);
  const [err, setErr] = useState('');

  return (
    <ModalShell
      title={`Reject ${app.name}`}
      onClose={onClose}
      onSubmit={() => {
        const trimmedMsg = message.trim();
        const trimmedNote = note.trim();
        if (!trimmedMsg) {
          setErr('Add a message for the creator.');
          return;
        }
        if (app.dup && reasonKey === 'DUPLICATE' && !trimmedNote) {
          setErr(
            'Record the evidence for the duplicate in the internal note. A shared network alone is not enough.'
          );
          return;
        }
        onConfirm(reasonKey, trimmedMsg, trimmedNote, again);
      }}
      body={
        <>
          <label className="lbl" htmlFor="rj1">
            Reason
          </label>
          <select
            className="in"
            id="rj1"
            value={reasonKey}
            onChange={(e) => {
              const k = e.target.value;
              setReasonKey(k);
              setMessage(reasons[k] || '');
            }}
          >
            {keys.map((k) => (
              <option key={k} value={k}>
                {W(k)}
              </option>
            ))}
          </select>
          <label className="lbl" htmlFor="rj2">
            Message to the creator (included in the email)
          </label>
          <textarea
            className="in"
            id="rj2"
            value={message}
            onChange={(e) => setMessage(e.target.value)}
          />
          <label className="lbl" htmlFor="rj3">
            Internal note (never sent)
          </label>
          <textarea
            className="in"
            id="rj3"
            style={{ minHeight: 56 }}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          <label className="row sm mt">
            <input
              type="checkbox"
              checked={again}
              onChange={(e) => setAgain(e.target.checked)}
            />{' '}
            Allow them to reapply after {cooldown} days
          </label>
          <p className="err">{err}</p>
        </>
      }
      footer={
        <>
          <button className="btn" type="button" onClick={onClose}>
            Cancel
          </button>
          <button className="btn dngf" type="submit">
            Reject and notify
          </button>
        </>
      }
    />
  );
}

function SingleTextareaModal({
  title,
  intro,
  label,
  submitLabel,
  submitCls,
  minLen,
  minErr,
  onClose,
  onConfirm,
}: {
  title: string;
  intro?: string;
  label: string;
  submitLabel: string;
  submitCls: 'pri' | 'dngf';
  minLen: number;
  minErr: string;
  onClose: () => void;
  onConfirm: (val: string) => void;
}) {
  const [val, setVal] = useState('');
  const [err, setErr] = useState('');

  return (
    <ModalShell
      title={title}
      onClose={onClose}
      onSubmit={() => {
        const trimmed = val.trim();
        if (trimmed.length < minLen) {
          setErr(minErr);
          return;
        }
        onConfirm(trimmed);
      }}
      body={
        <>
          {intro && <p className="sm">{intro}</p>}
          <label className="lbl" htmlFor="st-ta">
            {label}
          </label>
          <textarea
            className="in"
            id="st-ta"
            value={val}
            onChange={(e) => setVal(e.target.value)}
          />
          <p className="err">{err}</p>
        </>
      }
      footer={
        <>
          <button className="btn" type="button" onClick={onClose}>
            Cancel
          </button>
          <button className={`btn ${submitCls}`} type="submit">
            {submitLabel}
          </button>
        </>
      }
    />
  );
}

function VerifySocialModal({
  platform,
  now,
  onClose,
  onConfirm,
}: {
  platform: string;
  now: Date;
  onClose: () => void;
  onConfirm: (m: string) => void;
}) {
  const [m, setM] = useState('');
  const [err, setErr] = useState('');

  return (
    <ModalShell
      title={`Record ${platform} ownership check`}
      onClose={onClose}
      onSubmit={() => {
        const trimmed = m.trim();
        if (trimmed.length < 5) {
          setErr('Record the method you used.');
          return;
        }
        onConfirm(trimmed);
      }}
      body={
        <>
          <label className="lbl" htmlFor="vm">
            How did you confirm the account belongs to this creator?
          </label>
          <input
            className="in"
            id="vm"
            placeholder={`Code placed in bio on ${fD(now)}`}
            value={m}
            onChange={(e) => setM(e.target.value)}
          />
          <p className="err">{err}</p>
        </>
      }
      footer={
        <>
          <button className="btn" type="button" onClick={onClose}>
            Cancel
          </button>
          <button className="btn pri" type="submit">
            Record
          </button>
        </>
      }
    />
  );
}

function SuspendModal({
  creator,
  onClose,
  onProceed,
}: {
  creator: CreatorRecord;
  onClose: () => void;
  onProceed: (r: string) => void;
}) {
  const [r, setR] = useState('');
  const [err, setErr] = useState('');

  return (
    <ModalShell
      title={`Suspend ${creator.name}`}
      onClose={onClose}
      onSubmit={() => {
        const trimmed = r.trim();
        if (trimmed.length < 3) {
          setErr('Add a reason.');
          return;
        }
        onProceed(trimmed);
      }}
      body={
        <>
          <p className="sm">
            They are signed out and their public page is hidden. You can reinstate them later.
          </p>
          <label className="lbl" htmlFor="su1">
            Reason (internal)
          </label>
          <input
            className="in"
            id="su1"
            value={r}
            onChange={(e) => setR(e.target.value)}
          />
          <p className="err">{err}</p>
        </>
      }
      footer={
        <>
          <button className="btn" type="button" onClick={onClose}>
            Cancel
          </button>
          <button className="btn dngf" type="submit">
            Continue
          </button>
        </>
      }
    />
  );
}

function NewCaseModal({
  onClose,
  onConfirm,
}: {
  onClose: () => void;
  onConfirm: (payload: { type: string; sev: SafetySeverity; subject: string; ev: string }) => void;
}) {
  const [type, setType] = useState('Impersonation');
  const [sev, setSev] = useState<SafetySeverity>('MEDIUM');
  const [subject, setSubject] = useState('');
  const [ev, setEv] = useState('');
  const [err, setErr] = useState('');

  return (
    <ModalShell
      title="New safety case"
      onClose={onClose}
      onSubmit={() => {
        if (!subject.trim()) {
          setErr('Add the subject.');
          return;
        }
        onConfirm({ type, sev, subject: subject.trim(), ev: ev.trim() });
      }}
      body={
        <>
          <div className="g2-form">
            <div>
              <label className="lbl" htmlFor="cn1">
                Type
              </label>
              <select
                className="in"
                id="cn1"
                value={type}
                onChange={(e) => setType(e.target.value)}
              >
                {[
                  'Impersonation',
                  'Stolen content',
                  'Fake portfolio claim',
                  'Inappropriate content',
                  'Harassment',
                  'Suspicious enquiry',
                  'Other',
                ].map((x) => (
                  <option key={x} value={x}>
                    {x}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="lbl" htmlFor="cn2">
                Severity
              </label>
              <select
                className="in"
                id="cn2"
                value={sev}
                onChange={(e) => setSev(e.target.value as SafetySeverity)}
              >
                <option value="LOW">Low</option>
                <option value="MEDIUM">Medium</option>
                <option value="HIGH">High</option>
              </select>
            </div>
          </div>
          <label className="lbl" htmlFor="cn3">
            Subject (creator, brand or reference)
          </label>
          <input
            className="in"
            id="cn3"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
          />
          <label className="lbl" htmlFor="cn4">
            Evidence link or description
          </label>
          <input
            className="in"
            id="cn4"
            value={ev}
            onChange={(e) => setEv(e.target.value)}
          />
          <p className="err">{err}</p>
        </>
      }
      footer={
        <>
          <button className="btn" type="button" onClick={onClose}>
            Cancel
          </button>
          <button className="btn pri" type="submit">
            Open case
          </button>
        </>
      }
    />
  );
}

function InviteModal({
  onClose,
  onProceed,
}: {
  onClose: () => void;
  onProceed: (name: string, email: string, roles: RoleKey[]) => void;
}) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [roles, setRoles] = useState<RoleKey[]>(['REVIEWER']);
  const [err, setErr] = useState('');

  const toggleRole = (r: RoleKey) => {
    setRoles((prev) => (prev.includes(r) ? prev.filter((x) => x !== r) : [...prev, r]));
  };

  return (
    <ModalShell
      title="Invite a team member"
      onClose={onClose}
      onSubmit={() => {
        if (!name.trim() || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim()) || !roles.length) {
          setErr('Add a name, a valid email and at least one role.');
          return;
        }
        onProceed(name.trim(), email.trim(), roles);
      }}
      body={
        <>
          <label className="lbl" htmlFor="iv1">
            Name
          </label>
          <input
            className="in"
            id="iv1"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <label className="lbl" htmlFor="iv2">
            Email
          </label>
          <input
            className="in"
            id="iv2"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <label className="lbl">Roles</label>
          <div className="row">
            {(Object.keys(ROLES) as RoleKey[]).map((r) => (
              <label className="row sm" key={r}>
                <input
                  type="checkbox"
                  checked={roles.includes(r)}
                  onChange={() => toggleRole(r)}
                />
                {ROLES[r]}
              </label>
            ))}
          </div>
          <p className="xs mut mt">
            They receive a one-time link to set a password and connect an authenticator app. Give
            the least access they need.
          </p>
          <p className="err">{err}</p>
        </>
      }
      footer={
        <>
          <button className="btn" type="button" onClick={onClose}>
            Cancel
          </button>
          <button className="btn pri" type="submit">
            Send invite
          </button>
        </>
      }
    />
  );
}
