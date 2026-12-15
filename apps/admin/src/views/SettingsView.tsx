// Settings on the admin settings APIs: categories, locations, review checklist, message templates, guidelines, platform
// rules, network limits, feature flags and the retention policy. Every change that affects creators carries a reason.
import { useState } from 'react';
import type { AdminFeatureFlag, NetworkSettings, PlatformRules } from '@grovyn/api-client';
import { Icon } from '../components/Icon';
import { Badge, DataTable, EmptyState, SegControl } from '../components/Primitives';
import { ReasonModal } from '../components/Shared';
import { client, errorMessage, keys, useApi } from '../api';
import { useConsole } from '../console';
import { fDT, W } from '../utils/helpers';

type Tab = 'cats' | 'locs' | 'rubric' | 'tpl' | 'pipe' | 'guide' | 'rules';

export function SettingsView() {
  const [tab, setTab] = useState<Tab>('cats');
  return (
    <>
      <div style={{ margin: '-6px 0 14px' }}>
        <SegControl<Tab>
          value={tab}
          options={[
            ['cats', 'Categories'],
            ['locs', 'Locations'],
            ['rubric', 'Review checklist'],
            ['tpl', 'Templates'],
            ['pipe', 'Enquiry pipeline'],
            ['guide', 'Guidelines'],
            ['rules', 'Rules and retention'],
          ]}
          onChange={setTab}
        />
      </div>
      <div className="stack">
        {tab === 'cats' && <Categories />}
        {tab === 'locs' && <Locations />}
        {tab === 'rubric' && <Rubric />}
        {tab === 'tpl' && <Templates />}
        {tab === 'pipe' && <Pipeline />}
        {tab === 'guide' && <Guidelines />}
        {tab === 'rules' && <Rules />}
      </div>
    </>
  );
}

/** Runs a write through the console and toasts; failures were already shown by run(). */
function useWrite() {
  const c = useConsole();
  return async (write: () => Promise<unknown>, ok: string): Promise<boolean> => {
    try {
      await c.run(write);
      c.toast(ok);
      return true;
    } catch {
      return false;
    }
  };
}

function Switch({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  const c = useConsole();
  return (
    <label className="sw" style={{ border: 0, padding: 0, justifyContent: 'flex-start' }}>
      <input type="checkbox" className="toggle" aria-label={label} checked={checked} disabled={!c.can('admin')} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}

function Categories() {
  const c = useConsole();
  const write = useWrite();
  const q = useApi(keys.of('listCategoriesAdmin'), () => client.listCategoriesAdmin({}));
  const [label, setLabel] = useState('');
  const [sub, setSub] = useState<Record<string, string>>({});
  if (q.isPending) return <p className="sm mut">Loading…</p>;
  if (!q.data) return <EmptyState title="We couldn't load the categories." sub={errorMessage(q.error)} />;
  return (
    <>
      <div className="flag w">
        <Icon name="alert" />
        <span>Category labels must match the landing page options exactly, or applications with that label are rejected.</span>
      </div>
      <section className="card flush">
        <DataTable
          headers={['Category', 'Subcategories', 'Active']}
          rows={q.data.items.map((cat) => ({
            key: cat.id,
            cells: [
              cat.label,
              <div key="s">
                {cat.subcategories.map((s) => (
                  <span className="row sm" key={s.id} style={{ gap: 6 }}>
                    <span className={s.active ? '' : 'mut'}>{s.label}</span>
                    <Switch label={`${s.label} active`} checked={s.active} onChange={(v) => void write(() => client.updateSubcategory({ id: s.id, body: { active: v } }), 'Saved.')} />
                  </span>
                ))}
                {c.can('admin') ? (
                  <span className="row" style={{ marginTop: 4 }}>
                    <input className="in" placeholder="New subcategory" aria-label={`New subcategory for ${cat.label}`} value={sub[cat.id] ?? ''} onChange={(e) => setSub({ ...sub, [cat.id]: e.target.value })} />
                    <button
                      className="btn sm"
                      type="button"
                      onClick={async () => {
                        const l = (sub[cat.id] ?? '').trim();
                        if (l.length < 2) return c.toast('Give the subcategory a name.');
                        if (await write(() => client.addSubcategory({ id: cat.id, body: { label: l } }), 'Subcategory added.')) setSub({ ...sub, [cat.id]: '' });
                      }}
                    >
                      Add
                    </button>
                  </span>
                ) : null}
              </div>,
              <Switch key="a" label={`${cat.label} active`} checked={cat.active} onChange={(v) => void write(() => client.updateCategory({ id: cat.id, body: { active: v } }), 'Saved.')} />,
            ],
          }))}
        />
        {c.can('admin') ? (
          <div className="row" style={{ padding: '12px 16px', borderTop: '1px solid var(--ln)' }}>
            <input className="in grow" placeholder="New category label" aria-label="New category" value={label} onChange={(e) => setLabel(e.target.value)} />
            <button
              className="btn"
              type="button"
              onClick={async () => {
                if (label.trim().length < 2) return c.toast('Give the category a name.');
                if (await write(() => client.addCategory({ body: { label: label.trim() } }), 'Category added.')) setLabel('');
              }}
            >
              Add category
            </button>
          </div>
        ) : null}
      </section>
    </>
  );
}

function Locations() {
  const write = useWrite();
  const q = useApi(keys.of('listLocationsAdmin'), () => client.listLocationsAdmin({}));
  if (q.isPending) return <p className="sm mut">Loading…</p>;
  if (!q.data) return <EmptyState title="We couldn't load the locations." sub={errorMessage(q.error)} />;
  return (
    <>
      <section className="card flush">
        <DataTable
          headers={['District', 'State', 'Shown in forms']}
          rows={q.data.items.map((l) => ({
            key: l.id,
            cells: [l.name, l.state, <Switch key="s" label={l.name} checked={l.shownInForms} onChange={(v) => void write(() => client.updateLocation({ id: l.id, body: { shownInForms: v } }), 'Saved.')} />],
          }))}
        />
      </section>
      <p className="xs mut mt">Creators outside Chhattisgarh choose &quot;Outside Chhattisgarh&quot; and add their city later.</p>
    </>
  );
}

function Rubric() {
  const c = useConsole();
  const write = useWrite();
  const q = useApi(keys.of('getReviewRubric'), () => client.getReviewRubric({}));
  const [item, setItem] = useState('');
  if (q.isPending) return <p className="sm mut">Loading…</p>;
  if (!q.data) return <EmptyState title="We couldn't load the checklist." sub={errorMessage(q.error)} />;
  const items = q.data.items;
  const put = (next: { key?: string; label: string }[], ok: string) => write(() => client.putReviewRubric({ body: { items: next } }), ok);
  return (
    <section className="card">
      <p className="sm mut">Reviewers tick these before deciding. Keep it short and specific.</p>
      <ul className="list">
        {items.map((r) => (
          <li className="sm" key={r.key}>
            <span className="grow">{r.label}</span>
            {c.can('admin') ? (
              <button className="btn sm gh" type="button" onClick={() => void put(items.filter((x) => x.key !== r.key), 'Item removed.')}>
                Remove
              </button>
            ) : null}
          </li>
        ))}
      </ul>
      {c.can('admin') ? (
        <div className="row mt">
          <input className="in grow" placeholder="New checklist item" aria-label="New checklist item" value={item} onChange={(e) => setItem(e.target.value)} />
          <button
            className="btn"
            type="button"
            onClick={async () => {
              if (!item.trim()) return;
              if (await put([...items, { label: item.trim() }], 'Item added.')) setItem('');
            }}
          >
            Add
          </button>
        </div>
      ) : null}
    </section>
  );
}

function Templates() {
  const c = useConsole();
  const write = useWrite();
  const q = useApi(keys.of('listMessageTemplates'), () => client.listMessageTemplates({}));
  if (q.isPending) return <p className="sm mut">Loading…</p>;
  if (!q.data) return <EmptyState title="We couldn't load the templates." sub={errorMessage(q.error)} />;
  const block = (kind: 'REJECTION' | 'INFO_REQUEST', title: string) => (
    <>
      <h2 className={kind === 'INFO_REQUEST' ? 'mt' : ''}>{title}</h2>
      {q.data!.items
        .filter((t) => t.kind === kind)
        .map((t) => (
          <div key={t.kind + t.key}>
            <label className="lbl" htmlFor={`mt-${t.kind}-${t.key}`}>
              {t.label}
            </label>
            <textarea
              className="in"
              id={`mt-${t.kind}-${t.key}`}
              style={{ minHeight: 56, marginBottom: 8 }}
              defaultValue={t.body}
              readOnly={!c.can('admin')}
              onBlur={(e) => {
                if (e.target.value.trim() && e.target.value !== t.body) void write(() => client.putMessageTemplate({ kind: t.kind, key: t.key, body: { body: e.target.value.trim() } }), 'Template saved.');
              }}
            />
          </div>
        ))}
    </>
  );
  return (
    <section className="card">
      {block('REJECTION', 'Rejection messages')}
      {block('INFO_REQUEST', 'Information request starters')}
      <p className="xs mut">Changes save when you leave the box.</p>
    </section>
  );
}

function Pipeline() {
  return (
    <section className="card">
      <h2>Brand enquiry pipeline</h2>
      <div className="row">
        {['New', 'Reviewing', 'Contacted', 'Qualified', 'In discussion', 'Converted'].map((s, i) => (
          <span className="row" style={{ gap: 6 }} key={s}>
            {i > 0 && <span className="mut">→</span>}
            <Badge text={s} cls="nd" />
          </span>
        ))}
      </div>
      <p className="sm mt">
        Other outcomes: <Badge text="Closed" cls="dash" /> <Badge text="Not qualified" cls="dash" />. Closing needs a reason. Reopening closed enquiries is
        limited to admins.
      </p>
      <p className="xs mut">Stage names are fixed in this release so reporting stays consistent.</p>
    </section>
  );
}

function Guidelines() {
  const c = useConsole();
  const write = useWrite();
  const q = useApi(keys.of('getGuidelines'), () => client.getGuidelines({}));
  const [text, setText] = useState<string | null>(null);
  if (q.isPending) return <p className="sm mut">Loading…</p>;
  if (!q.data) return <EmptyState title="We couldn't load the guidelines." sub={errorMessage(q.error)} />;
  const g = q.data;
  const value = text ?? g.text;
  return (
    <section className="card">
      <h2>Community guidelines</h2>
      <textarea className="in" id="gl" style={{ minHeight: 160 }} value={value} readOnly={!c.can('admin')} onChange={(e) => setText(e.target.value)} />
      <div className="row mt">
        {c.can('admin') ? (
          <button
            className="btn pri"
            type="button"
            disabled={text === null || text === g.text}
            onClick={async () => {
              if (await write(() => client.putGuidelines({ body: { text: value, version: g.version } }), 'Guidelines saved.')) setText(null);
            }}
          >
            Save guidelines
          </button>
        ) : null}
        <span className="xs mut">Last saved {fDT(new Date(g.updatedAt))}. Shown to applicants and linked from rejection emails. Changes are logged.</span>
      </div>
    </section>
  );
}

function Rules() {
  const rules = useApi(keys.of('getPlatformRules'), () => client.getPlatformRules({}));
  const net = useApi(keys.of('getNetworkSettings'), () => client.getNetworkSettings({}));
  const flags = useApi(keys.of('listFeatureFlags'), () => client.listFeatureFlags({}));
  const ret = useApi(keys.of('getRetentionPolicy'), () => client.getRetentionPolicy({}));
  return (
    <>
      {rules.data ? <PlatformRulesCard key={rules.data.version} r={rules.data} /> : <p className="sm mut">{rules.isPending ? 'Loading…' : errorMessage(rules.error)}</p>}
      {net.data ? <NetworkCard key={net.data.version} n={net.data} /> : null}
      {flags.data ? <FlagsCard flags={flags.data.items} /> : null}
      {ret.data ? (
        <section className="card flush">
          <div className="ch">
            <h2>Retention</h2>
            <span className="xs mut">{ret.data.note}</span>
          </div>
          <DataTable headers={['Data', 'Kept for']} rows={ret.data.items.map((x) => ({ key: x.record, cells: [x.record, x.period] }))} />
        </section>
      ) : null}
    </>
  );
}

function NumberField({ id, label, value, onChange, max = 365 }: { id: string; label: string; value: string; onChange: (v: string) => void; max?: number }) {
  return (
    <div>
      <label className="lbl" htmlFor={id}>
        {label}
      </label>
      <input className="in" id={id} type="number" min={0} max={max} value={value} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

function PlatformRulesCard({ r }: { r: PlatformRules }) {
  const c = useConsole();
  const [v, setV] = useState({
    resubmitCooldownDays: String(r.resubmitCooldownDays),
    deletionGraceDays: String(r.deletionGraceDays),
    exportLinkDays: String(r.exportLinkDays),
    privacyTargetDays: String(r.privacyTargetDays),
  });
  const [review, setReview] = useState(r.profileReview);
  const save = () => {
    const body: Parameters<typeof client.updatePlatformRules>[0]['body'] = { version: r.version, reason: '' };
    for (const k of Object.keys(v) as (keyof typeof v)[]) {
      const n = Math.round(Number(v[k]));
      if (!Number.isFinite(n) || n < 0 || n > 365) return c.toast('Day counts must be between 0 and 365.');
      if (n !== r[k]) body[k] = n;
    }
    if (review !== r.profileReview) body.profileReview = review;
    if (Object.keys(body).length === 2) return c.toast('Nothing changed.');
    c.openModal(
      <ReasonModal title="Save platform rules" intro="The reason is recorded in the audit log." label="Reason" action="Save rules" ok="Rules saved." write={(reason) => client.updatePlatformRules({ body: { ...body, reason } })} />
    );
  };
  return (
    <section className="card">
      <h2>Rules</h2>
      <div className="sw">
        <span>
          <b className="sm">Require &quot;I am 18 or older&quot; on applications</b>
          <br />
          <span className="xs mut">Always on. Applicants cannot submit without it.</span>
        </span>
        <input type="checkbox" className="toggle" aria-label="Age check" checked disabled readOnly />
      </div>
      <div className="sw">
        <span>
          <b className="sm">Check profiles before they go public</b>
          <br />
          <span className="xs mut">Recommended at launch.</span>
        </span>
        <input type="checkbox" className="toggle" aria-label="Check profiles before they go public" checked={review} disabled={!c.can('admin')} onChange={(e) => setReview(e.target.checked)} />
      </div>
      <div className="g2-form mt">
        <NumberField id="ru1" label="Days before a rejected creator can reapply" value={v.resubmitCooldownDays} onChange={(x) => setV({ ...v, resubmitCooldownDays: x })} />
        <NumberField id="ru2" label="Days to keep a deleted account before erasing" value={v.deletionGraceDays} onChange={(x) => setV({ ...v, deletionGraceDays: x })} />
        <NumberField id="ru3" label="Days a data export link works" value={v.exportLinkDays} onChange={(x) => setV({ ...v, exportLinkDays: x })} />
        <NumberField id="ru4" label="Internal target days for privacy requests" value={v.privacyTargetDays} onChange={(x) => setV({ ...v, privacyTargetDays: x })} />
      </div>
      {c.can('admin') ? (
        <div className="row mt">
          <button className="btn pri" type="button" onClick={save}>
            Save rules
          </button>
        </div>
      ) : null}
    </section>
  );
}

function NetworkCard({ n }: { n: NetworkSettings }) {
  const c = useConsole();
  const [v, setV] = useState({
    connectionRequestsPerDay: String(n.connectionRequestsPerDay),
    collabRequestsPerDay: String(n.collabRequestsPerDay),
    declineCooldownDays: String(n.declineCooldownDays),
    collabRequestExpiryDays: String(n.collabRequestExpiryDays),
  });
  const save = () => {
    const body: Parameters<typeof client.updateNetworkSettings>[0]['body'] = { version: n.version, reason: '' };
    for (const k of Object.keys(v) as (keyof typeof v)[]) {
      const x = Math.round(Number(v[k]));
      if (!Number.isFinite(x) || x < 0 || x > 365) return c.toast('Values must be between 0 and 365.');
      if (x !== n[k]) body[k] = x;
    }
    if (Object.keys(body).length === 2) return c.toast('Nothing changed.');
    c.openModal(
      <ReasonModal title="Save network limits" intro="The reason is recorded in the audit log." label="Reason" action="Save limits" ok="Limits saved." write={(reason) => client.updateNetworkSettings({ body: { ...body, reason } })} />
    );
  };
  return (
    <section className="card">
      <h2>Network limits</h2>
      <div className="g2-form">
        <NumberField id="nw1" label="Connection requests per creator per day" value={v.connectionRequestsPerDay} onChange={(x) => setV({ ...v, connectionRequestsPerDay: x })} />
        <NumberField id="nw2" label="Collaboration requests per creator per day" value={v.collabRequestsPerDay} onChange={(x) => setV({ ...v, collabRequestsPerDay: x })} />
        <NumberField id="nw3" label="Days before asking someone who declined" value={v.declineCooldownDays} onChange={(x) => setV({ ...v, declineCooldownDays: x })} />
        <NumberField id="nw4" label="Days until a collaboration request expires" value={v.collabRequestExpiryDays} onChange={(x) => setV({ ...v, collabRequestExpiryDays: x })} />
      </div>
      {c.can('admin') ? (
        <div className="row mt">
          <button className="btn pri" type="button" onClick={save}>
            Save limits
          </button>
        </div>
      ) : null}
    </section>
  );
}

function FlagsCard({ flags }: { flags: AdminFeatureFlag[] }) {
  const c = useConsole();
  return (
    <section className="card">
      <h2>Feature switches</h2>
      {flags.map((f) => (
        <div className="sw" key={f.key}>
          <span>
            <b className="sm">{W(f.key)}</b> <Badge text={f.kind === 'KILL_SWITCH' ? 'Kill switch' : 'Feature'} cls="nd" />
            <br />
            <span className="xs mut">
              {f.description}
              {f.updatedBy ? ` · changed by ${f.updatedBy.name}, ${fDT(new Date(f.updatedAt))}` : ''}
            </span>
          </span>
          <input
            type="checkbox"
            className="toggle"
            aria-label={f.key}
            checked={f.enabled}
            disabled={!c.can('admin')}
            onChange={(e) =>
              c.openModal(
                <ReasonModal
                  title={`${e.target.checked ? 'Turn on' : 'Turn off'} ${W(f.key)}`}
                  intro="The reason is recorded in the audit log."
                  label="Reason"
                  action={e.target.checked ? 'Turn on' : 'Turn off'}
                  ok="Switch saved."
                  write={(reason) => client.updateFeatureFlag({ key: f.key, body: { version: f.version, enabled: !f.enabled, userIds: f.userIds, reason } })}
                />
              )
            }
          />
        </div>
      ))}
    </section>
  );
}
