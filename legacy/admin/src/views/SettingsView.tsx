import { useState } from 'react';
import type { ConsoleState, SettingsTabKey } from '../types';
import { W } from '../utils/helpers';
import { Icon } from '../components/Icon';
import { Badge, DataTable, SegControl } from '../components/Primitives';

export function SettingsView({
  state,
  tab,
  onTabChange,
  onToggleCategory,
  onAddCategory,
  onToggleLocation,
  onRemoveRubric,
  onAddRubric,
  onReasonChange,
  onInfoTemplateChange,
  onGuidelinesChange,
  onToggleRule,
  onCooldownChange,
}: {
  state: ConsoleState;
  tab: SettingsTabKey;
  onTabChange: (t: SettingsTabKey) => void;
  onToggleCategory: (idx: number, active: boolean) => void;
  onAddCategory: (label: string) => void;
  onToggleLocation: (idx: number, active: boolean) => void;
  onRemoveRubric: (idx: number) => void;
  onAddRubric: (item: string) => void;
  onReasonChange: (key: string, val: string) => void;
  onInfoTemplateChange: (idx: number, val: string) => void;
  onGuidelinesChange: (val: string) => void;
  onToggleRule: (key: 'ageCheck' | 'profileReview', active: boolean) => void;
  onCooldownChange: (days: number) => void;
}) {
  const [newCat, setNewCat] = useState('');
  const [newRub, setNewRub] = useState('');

  return (
    <>
      <div style={{ margin: '-6px 0 14px' }}>
        <SegControl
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
          onChange={onTabChange}
        />
      </div>

      <div className="stack">
        {tab === 'cats' && (
          <>
            <div className="flag w">
              <Icon name="alert" />
              <span>
                Category labels must match the landing page options exactly, or applications with
                that label are rejected.
              </span>
            </div>
            <section className="card flush">
              <DataTable
                headers={['Category', 'Subcategories', 'Active']}
                rows={state.cats.map((c, i) => ({
                  key: `${c.label}-${i}`,
                  cells: [
                    c.label,
                    c.subs.length ? c.subs.join(', ') : <span className="mut">–</span>,
                    <label
                      className="sw"
                      style={{ border: 0, padding: 0, justifyContent: 'flex-start' }}
                      key="sw"
                    >
                      <input
                        type="checkbox"
                        className="toggle"
                        aria-label={`${c.label} active`}
                        checked={c.active}
                        onChange={(e) => onToggleCategory(i, e.target.checked)}
                      />
                    </label>,
                  ],
                }))}
              />
              <div
                className="row"
                style={{ padding: '12px 16px', borderTop: '1px solid var(--ln)' }}
              >
                <input
                  className="in grow"
                  placeholder="New category label"
                  aria-label="New category"
                  value={newCat}
                  onChange={(e) => setNewCat(e.target.value)}
                />
                <button
                  className="btn"
                  type="button"
                  onClick={() => {
                    onAddCategory(newCat);
                    if (newCat.trim().length >= 2) setNewCat('');
                  }}
                >
                  Add category
                </button>
              </div>
            </section>
          </>
        )}

        {tab === 'locs' && (
          <>
            <section className="card flush">
              <DataTable
                headers={['District', 'Shown in forms']}
                rows={state.locs.map((l, i) => ({
                  key: l.name,
                  cells: [
                    l.name,
                    <label
                      className="sw"
                      style={{ border: 0, padding: 0, justifyContent: 'flex-start' }}
                      key="sw"
                    >
                      <input
                        type="checkbox"
                        className="toggle"
                        aria-label={l.name}
                        checked={l.active}
                        onChange={(e) => onToggleLocation(i, e.target.checked)}
                      />
                    </label>,
                  ],
                }))}
              />
            </section>
            <p className="xs mut mt">
              Load the full official district list before launch. Creators outside Chhattisgarh
              choose &quot;Outside Chhattisgarh&quot; and add their city later.
            </p>
          </>
        )}

        {tab === 'rubric' && (
          <section className="card">
            <p className="sm mut">Reviewers tick these before deciding. Keep it short and specific.</p>
            <ul className="list">
              {state.rubric.map((r, i) => (
                <li className="sm" key={i}>
                  <span className="grow">{r}</span>
                  <button
                    className="btn sm gh"
                    type="button"
                    onClick={() => onRemoveRubric(i)}
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
            <div className="row mt">
              <input
                className="in grow"
                placeholder="New checklist item"
                aria-label="New checklist item"
                value={newRub}
                onChange={(e) => setNewRub(e.target.value)}
              />
              <button
                className="btn"
                type="button"
                onClick={() => {
                  if (newRub.trim()) {
                    onAddRubric(newRub.trim());
                    setNewRub('');
                  }
                }}
              >
                Add
              </button>
            </div>
          </section>
        )}

        {tab === 'tpl' && (
          <section className="card">
            <h2>Rejection messages</h2>
            {Object.keys(state.reasons)
              .filter((k) => k !== 'OTHER')
              .map((k) => (
                <div key={k}>
                  <label className="lbl" htmlFor={`rt-${k}`}>
                    {W(k)}
                  </label>
                  <textarea
                    className="in"
                    id={`rt-${k}`}
                    style={{ minHeight: 56 }}
                    defaultValue={state.reasons[k]}
                    onBlur={(e) => {
                      if (e.target.value !== state.reasons[k]) {
                        onReasonChange(k, e.target.value);
                      }
                    }}
                  />
                </div>
              ))}
            <h2 className="mt">Information request starters</h2>
            {state.infoT.map((x, i) => (
              <textarea
                key={i}
                className="in"
                style={{ minHeight: 56, marginBottom: 8 }}
                aria-label={`Template ${i + 1}`}
                defaultValue={x}
                onBlur={(e) => {
                  if (e.target.value !== state.infoT[i]) {
                    onInfoTemplateChange(i, e.target.value);
                  }
                }}
              />
            ))}
          </section>
        )}

        {tab === 'pipe' && (
          <section className="card">
            <h2>Brand enquiry pipeline</h2>
            <div className="row">
              {['New', 'Reviewing', 'Contacted', 'Qualified', 'In discussion', 'Converted'].map(
                (s, i) => (
                  <span className="row" style={{ gap: 6 }} key={s}>
                    {i > 0 && <span className="mut">→</span>}
                    <Badge text={s} cls="nd" />
                  </span>
                )
              )}
            </div>
            <p className="sm mt">
              Other outcomes: <Badge text="Closed" cls="dash" />{' '}
              <Badge text="Not qualified" cls="dash" />. Closing needs a reason. Reopening closed
              enquiries is limited to admins.
            </p>
            <p className="xs mut">
              Stage names are fixed in this release so reporting stays consistent.
            </p>
          </section>
        )}

        {tab === 'guide' && (
          <section className="card">
            <h2>Community guidelines</h2>
            <textarea
              className="in"
              id="gl"
              style={{ minHeight: 160 }}
              defaultValue={state.guidelines}
              onBlur={(e) => {
                if (e.target.value !== state.guidelines) {
                  onGuidelinesChange(e.target.value);
                }
              }}
            />
            <p className="xs mut mt">
              Shown to applicants and linked from rejection emails. Changes are logged.
            </p>
          </section>
        )}

        {tab === 'rules' && (
          <>
            <section className="card">
              <h2>Rules</h2>
              {(
                [
                  [
                    'ageCheck',
                    'Require "I am 18 or older" on applications',
                    'Turn on only after the checkbox is live on the landing page.',
                  ],
                  ['profileReview', 'Check profiles before they go public', 'Recommended at launch.'],
                ] as const
              ).map(([k, title, sub]) => (
                <div className="sw" key={k}>
                  <span>
                    <b className="sm">{title}</b>
                    <br />
                    <span className="xs mut">{sub}</span>
                  </span>
                  <input
                    type="checkbox"
                    className="toggle"
                    aria-label={title}
                    checked={state.set[k]}
                    onChange={(e) => onToggleRule(k, e.target.checked)}
                  />
                </div>
              ))}
              <label className="lbl" htmlFor="cool">
                Days before a rejected creator can reapply
              </label>
              <input
                className="in"
                id="cool"
                type="number"
                min={0}
                max={365}
                style={{ maxWidth: 160 }}
                value={state.set.cooldown}
                onChange={(e) =>
                  onCooldownChange(Math.max(0, Math.min(365, Number(e.target.value) || 0)))
                }
              />
            </section>

            <section className="card flush">
              <div className="ch">
                <h2>Retention</h2>
                <span className="xs mut">Proposed · confirm with counsel</span>
              </div>
              <DataTable
                headers={['Data', 'Kept for']}
                rows={[
                  {
                    key: 1,
                    cells: [
                      'Rejected or withdrawn applications',
                      '12 months after the decision, then anonymised',
                    ],
                  },
                  {
                    key: 2,
                    cells: ['Closed brand enquiries', '24 months, then anonymised'],
                  },
                  { key: 3, cells: ['Audit log', '3 years'] },
                  { key: 4, cells: ['Access logs', '12 months'] },
                ]}
              />
            </section>
          </>
        )}
      </div>
    </>
  );
}
