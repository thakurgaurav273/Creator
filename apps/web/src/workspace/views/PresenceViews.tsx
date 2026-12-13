import {
  ACTIVE_STAGES,
  fmtDay,
  fmtDayLong,
  inr,
  invoiceBalance,
  num,
  relDay,
  sumBy,
  WORK_KINDS,
  workSchema,
  type Stage,
} from '@grovyn/contracts';
import { Icon } from '@grovyn/ui';
import { useWs } from '../context';
import { ConfirmModal, CancelButton, FormError, Modal, useLegacyForm } from '../Modal';
import { Badge, Empty, FoundingBadge, Head, Kpi, Options, Seg } from '../ui';
import { ShareModal, useSetupCelebration } from '../modals/common';
import { Tile, useCaseStudies } from './Profile';

export function WorkNewModal() {
  const ws = useWs();
  const celebrate = useSetupCelebration();
  const featured = ws.S.work.filter((w) => w.feat).length;
  const f = useLegacyForm(workSchema, { kind: 'Reel', url: '', title: '', views: '', rec: '', feat: featured < 3 });
  return (
    <Modal
      title="Add work"
      onSubmit={f.handleSubmit(async (v) => {
        const r = await ws.act({ type: 'work.add', ...v });
        ws.toast('Added.');
        celebrate(r);
        ws.closeModal();
      })}
      footer={
        <>
          <CancelButton />
          <button className="btn pri" type="submit">
            Add
          </button>
        </>
      }
    >
      <label className="lbl" htmlFor="wk1">
        Type
      </label>
      <select className="in" id="wk1" {...f.register('kind')}>
        <Options list={WORK_KINDS} />
      </select>
      <label className="lbl" htmlFor="wk3">
        Link
      </label>
      <input className="in" id="wk3" placeholder="https://instagram.com/reel/..." {...f.register('url')} />
      <label className="lbl" htmlFor="wk4">
        Title
      </label>
      <input className="in" id="wk4" maxLength={100} {...f.register('title')} />
      <div className="f2">
        <div>
          <label className="lbl" htmlFor="wk5">
            Views (optional)
          </label>
          <input className="in" id="wk5" type="number" min={0} {...f.register('views')} />
        </div>
        <div>
          <label className="lbl" htmlFor="wk6">
            Recorded on
          </label>
          <input className="in" id="wk6" type="date" {...f.register('rec')} />
        </div>
      </div>
      <label className="row sm mt">
        <input type="checkbox" {...f.register('feat')} /> Feature this
      </label>
      <FormError msg={f.error} />
    </Modal>
  );
}

export function PortfolioView() {
  const ws = useWs();
  const { S, ui } = ws;
  const celebrate = useSetupCelebration();
  const fn = S.work.filter((w) => w.feat).length;
  const list = S.work.filter(
    (w) => ui.wf === 'All' || (ui.wf === 'Featured' ? w.feat : ui.wf === 'Case studies' ? w.cs : w.kind === ui.wf)
  );
  return (
    <>
      <Head
        title="Portfolio"
        desc="Your best work. Featured pieces (up to 6) show first on your public profile and media kit."
        actions={
          <button className="btn pri" type="button" onClick={() => ws.openModal(<WorkNewModal />)}>
            <Icon name="plus" size={15} />
            Add work
          </button>
        }
      />
      <div style={{ marginBottom: 14 }}>
        <Seg
          value={ui.wf}
          options={[
            ['All', 'All'],
            ['Featured', 'Featured ' + fn + '/6'],
            ['Case studies', 'Case studies'],
            ['Reel', 'Reels'],
            ['Photo', 'Photos'],
            ['YouTube', 'YouTube'],
          ]}
          onChange={(v) => ws.setUi({ wf: v })}
        />
      </div>
      {list.length ? (
        <div className="gc">
          {list.map((w) => {
            const i = S.work.indexOf(w);
            return (
              <article className="card wc" key={w.id}>
                <Tile w={w} />
                <div className="b">
                  <h3>
                    {w.feat ? (
                      <>
                        <span style={{ color: 'var(--verm)' }}>★</span>{' '}
                      </>
                    ) : null}
                    {w.title}
                  </h3>
                  <p className="xs mut">
                    {(w.views ? num(w.views) + ' views · self-reported, ' + fmtDay(w.rec) : 'No figures') +
                      (w.cs ? ' · case study' : '')}
                  </p>
                  <div className="row">
                    <button
                      className="btn sm"
                      type="button"
                      onClick={async () => {
                        if (!w.feat && fn >= 6) {
                          ws.toast('You can feature up to 6 pieces.', true);
                          return;
                        }
                        celebrate(await ws.act({ type: 'work.toggleFeatured', id: w.id }));
                      }}
                    >
                      {w.feat ? 'Unfeature' : 'Feature'}
                    </button>
                    {w.collab ? (
                      <button
                        className="btn sm"
                        type="button"
                        onClick={() => ws.act({ type: 'work.toggleCaseStudy', id: w.id })}
                      >
                        {w.cs ? 'Not a case study' : 'Case study'}
                      </button>
                    ) : null}
                    <button
                      className="btn sm gh"
                      type="button"
                      aria-label="Move earlier"
                      disabled={i === 0}
                      onClick={() => ws.act({ type: 'work.move', id: w.id, by: -1 })}
                    >
                      <Icon name="up" size={14} />
                    </button>
                    <button
                      className="btn sm gh"
                      type="button"
                      aria-label="Move later"
                      disabled={i === S.work.length - 1}
                      onClick={() => ws.act({ type: 'work.move', id: w.id, by: 1 })}
                    >
                      <Icon name="down" size={14} />
                    </button>
                    <button
                      className="btn sm gh"
                      type="button"
                      aria-label="Remove"
                      onClick={() =>
                        ws.openModal(
                          <ConfirmModal
                            message="Remove this piece of work?"
                            onConfirm={() => ws.act({ type: 'work.delete', id: w.id }).then(() => undefined)}
                          />
                        )
                      }
                    >
                      <Icon name="trash" size={14} />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="card">
          <Empty
            title={S.work.length ? 'Nothing here yet.' : 'Add your first piece of work.'}
            sub="Link your best Instagram Reels, YouTube videos or photos. Feature 3 to start."
            action={
              S.work.length ? undefined : (
                <button className="btn pri" type="button" onClick={() => ws.openModal(<WorkNewModal />)}>
                  Add work
                </button>
              )
            }
          />
        </div>
      )}
      <p className="xs mut mt">
        Grovyn shows links and supported embeds. Figures you add are always labelled self-reported with the date you
        recorded them.
      </p>
    </>
  );
}

export function KitView() {
  const ws = useWs();
  const { S, M } = ws;
  const m = S.me;
  const feat = S.work.filter((w) => w.feat);
  const cs = useCaseStudies();
  const showAudience = S.vis['Show audience figures'] && S.audience.rows.length > 0;
  return (
    <>
      <Head title="Media kit" desc="A one-page kit built from your profile. Update the profile and the kit follows." />
      <div className="row np" style={{ marginBottom: 14 }}>
        <button
          className="btn pri"
          type="button"
          onClick={() => {
            document.body.classList.add('pk');
            window.print();
          }}
        >
          <Icon name="print" size={15} />
          Download PDF
        </button>
        <button className="btn" type="button" onClick={() => ws.openModal(<ShareModal />)}>
          <Icon name="share" size={15} />
          Share profile link
        </button>
        <label className="sw" style={{ border: 0, padding: 0, gap: 8 }}>
          <span className="sm">Show &quot;Made with Grovyn&quot;</span>
          <input
            type="checkbox"
            aria-label="Show Made with Grovyn"
            checked={m.madeWith}
            onChange={(e) => ws.act({ type: 'profile.update', patch: { madeWith: e.target.checked } })}
          />
        </label>
      </div>
      <div className="kit" id="kit">
        <div className="row btw">
          <div>
            <p className="xs mut" style={{ fontWeight: 700, letterSpacing: '.12em' }}>
              MEDIA KIT
            </p>
            <h1>{m.display}</h1>
            <p>
              {m.category} · {m.city}, {m.state}
            </p>
            {m.founding && S.vis['Show Founding Creator badge'] ? <FoundingBadge show /> : null}
          </div>
          <div className="av" style={{ width: 68, height: 68, fontSize: '1.3rem' }}>
            {m.initials}
          </div>
        </div>
        {m.headline ? (
          <p className="mt" style={{ fontSize: '1.05rem' }}>
            <b>{m.headline}</b>
          </p>
        ) : null}
        {m.about ? (
          <p>{m.about}</p>
        ) : (
          <p className="sm mut mt">Add a headline and about section in My profile and they appear here.</p>
        )}
        <div className="g2 mt">
          <div>
            <h4>Audience</h4>
            {showAudience ? (
              <>
                <dl className="kv">
                  {S.audience.rows.map((r) => (
                    <KvRow key={r[0]} k={r[0]} v={r[1]} />
                  ))}
                </dl>
                {/* Q19: legacy said "Not verified."; Q34: the kit now respects "Show audience figures". */}
                <p className="xs mut mt">Self-reported on {fmtDayLong(S.audience.at)}. Not checked.</p>
              </>
            ) : (
              <p className="sm mut">Not added yet.</p>
            )}
          </div>
          <div>
            <h4>Services</h4>
            {S.services.length ? (
              <>
                {S.services.map((s) => (
                  <p className="sm" key={s.id}>
                    <b>{s.n}</b>
                    {m.showRates ? ' · from ' + inr(s.from) : ''}
                    <br />
                    <span className="xs mut">{s.d}</span>
                  </p>
                ))}
                {m.showRates ? null : <p className="xs mut">Rates on request.</p>}
              </>
            ) : (
              <p className="sm mut">Not added yet.</p>
            )}
          </div>
        </div>
        {cs.length ? (
          <>
            <h4>Brand work</h4>
            {cs.map((w) => {
              const c = M.collab(w.collab)!;
              return (
                <p className="sm" key={w.id}>
                  <b>{M.collabName(c)}</b> · {c.title}
                  {c.report.length
                    ? ' · ' +
                      c.report.map((r) => num(r.v) + ' ' + r.m.toLowerCase()).join(', ') +
                      ' (self-reported, ' +
                      fmtDay(c.report[0]!.at) +
                      ')'
                    : ''}
                </p>
              );
            })}
          </>
        ) : null}
        {feat.length ? (
          <>
            <h4>Selected work</h4>
            <table>
              <thead>
                <tr>
                  <th>Piece</th>
                  <th>Format</th>
                  <th>Figures</th>
                </tr>
              </thead>
              <tbody>
                {feat.map((w) => (
                  <tr key={w.id}>
                    <td>{w.title}</td>
                    <td>{w.kind}</td>
                    <td>{w.views ? num(w.views) + ' views (' + fmtDayLong(w.rec) + ')' : 'n/a'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="xs mut mt">All figures are self-reported by the creator on the dates shown.</p>
          </>
        ) : null}
        <p className="mt">
          <b>Profile and enquiries:</b> creator.grovyn.in/creators/{m.slug}
        </p>
        {m.madeWith ? (
          <p className="xs mut" style={{ marginTop: 24, borderTop: '1px solid var(--ln)', paddingTop: 10 }}>
            Made with Grovyn · creator.grovyn.in
          </p>
        ) : null}
      </div>
    </>
  );
}
function KvRow({ k, v }: { k: string; v: string }) {
  return (
    <>
      <dt>{k}</dt>
      <dd>{v}</dd>
    </>
  );
}

function LineChart({ data }: { data: number[] }) {
  const w = 640;
  const h = 180;
  const p = 10;
  const mx = Math.max(...data, 1);
  const st = (w - 2 * p) / Math.max(1, data.length - 1);
  const pts = data.map((v, i) => [p + i * st, h - p - (v / mx) * (h - 2 * p)] as const);
  const pa = pts.map((q, i) => (i ? 'L' : 'M') + q[0].toFixed(1) + ' ' + q[1].toFixed(1)).join(' ');
  const last = pts[pts.length - 1]!;
  return (
    <svg
      className="chart"
      viewBox={'0 0 ' + w + ' ' + h}
      role="img"
      aria-label="Profile views over the selected period"
    >
      <path
        d={pa + ' L' + last[0].toFixed(1) + ' ' + (h - p) + ' L' + p + ' ' + (h - p) + ' Z'}
        fill="rgba(214,255,63,.5)"
      />
      <path d={pa} fill="none" stroke="#16130E" strokeWidth="2.2" strokeLinejoin="round" />
    </svg>
  );
}

export function InsightsView() {
  const ws = useWs();
  const { S, M, ui, now } = ws;
  const pd = ui.ap;
  const ins = S.insights;
  const views = ins.dailyViews.slice(-pd);
  const total = sumBy(views, (v) => v);
  const decided = S.deals.filter((d) => d.stage === 'Won' || d.stage === 'Lost');
  const won = S.deals.filter((d) => d.stage === 'Won');
  const winRate = decided.length ? Math.round((won.length / decided.length) * 100) : 0;
  const avg = won.length ? sumBy(won, (d) => d.value) / won.length : 0;
  const paidInvs = S.invoices.filter((i) => invoiceBalance(i) === 0 && i.pays.length);
  const daysToPay = paidInvs.length
    ? Math.round(
        sumBy(paidInvs, (i) => (Math.max(...i.pays.map((q) => q.at.getTime())) - i.issued.getTime()) / 864e5) /
          paidInvs.length
      )
    : null;
  const months = Array.from({ length: 6 }, (_, k) => new Date(now.getFullYear(), now.getMonth() - 5 + k, 1));
  const byMonth = months.map(
    (mo) =>
      [
        mo.toLocaleDateString('en-IN', { month: 'short' }),
        sumBy(S.invoices, (i) =>
          sumBy(
            i.pays.filter((q) => q.at.getMonth() === mo.getMonth() && q.at.getFullYear() === mo.getFullYear()),
            (q) => q.a
          )
        ),
      ] as const
  );
  const mx = Math.max(...byMonth.map((x) => x[1]), 1);
  return (
    <>
      <Head
        title="Insights"
        desc="How your profile is doing, and how your creator business is doing. Every number says where it comes from."
      />
      <div className="stack">
        <section className="card">
          <div className="row btw">
            <h2 style={{ margin: 0 }}>Your Grovyn profile</h2>
            <Badge text={ins.sample ? 'Grovyn-tracked · sample numbers until launch' : 'Grovyn-tracked'} tone="dash" />
          </div>
          <div className="row mt">
            <Seg<'7' | '30' | '90'>
              value={String(pd) as '7' | '30' | '90'}
              options={[
                ['7', '7 days'],
                ['30', '30 days'],
                ['90', '90 days'],
              ]}
              onChange={(v) => ws.setUi({ ap: Number(v) as 7 | 30 | 90 })}
            />
          </div>
          <div className="kpis mt">
            <Kpi label="Profile views" value={num(total)} sub={'Last ' + pd + ' days'} />
            <Kpi label="Portfolio views" value={num(ins.portfolioViews[pd])} sub="Opens of your work" />
            <Kpi label="Shares" value={num(ins.shares[pd])} sub="Copy, WhatsApp and more" />
            <Kpi label="Enquiry button clicks" value={num(ins.enquiryClicks[pd])} sub="From your profile" />
          </div>
          {total ? (
            <div className="mt">
              <LineChart data={views} />
            </div>
          ) : (
            <p className="sm mut mt">No views yet. Share your profile link and this chart starts filling up.</p>
          )}
        </section>
        <div className="g2">
          <section className="card">
            <h2>Where visitors came from</h2>
            {total ? (
              <>
                {ins.referrers.map((s) => (
                  <div className="hb" key={s[0]}>
                    <span>{s[0]}</span>
                    <div className="bar">
                      <span style={{ width: s[1] + '%' }} />
                    </div>
                    <b className="sm" style={{ textAlign: 'right' }}>
                      {s[1]}%
                    </b>
                  </div>
                ))}
                {ins.sample ? <p className="xs mut">Sample split. Real sources appear after launch.</p> : null}
              </>
            ) : (
              <p className="sm mut">Appears once people visit your profile.</p>
            )}
          </section>
          <section className="card">
            <div className="row btw">
              <h2 style={{ margin: 0 }}>Your business</h2>
              <Badge text="From your records" tone="ok" />
            </div>
            <dl className="kv mt">
              <dt>Win rate</dt>
              <dd>{decided.length ? winRate + '% (' + won.length + ' won of ' + decided.length + ')' : '–'}</dd>
              <dt>Average deal</dt>
              <dd>{won.length ? inr(avg) : '–'}</dd>
              <dt>Days to get paid</dt>
              <dd>{daysToPay == null ? '–' : daysToPay + ' days on average'}</dd>
              <dt>Open pipeline</dt>
              <dd>
                {inr(
                  sumBy(
                    S.deals.filter((d) => (ACTIVE_STAGES as readonly Stage[]).includes(d.stage)),
                    (d) => d.value
                  )
                )}
              </dd>
              <dt>Barter received</dt>
              <dd>{inr(M.barterReceived())}</dd>
            </dl>
          </section>
        </div>
        <section className="card">
          <h2>Received by month</h2>
          {byMonth.map((r) => (
            <div className="hb" key={r[0]}>
              <span>{r[0]}</span>
              <div className="bar">
                <span style={{ width: (r[1] / mx) * 100 + '%' }} />
              </div>
              <b className="sm" style={{ textAlign: 'right' }}>
                {inr(r[1])}
              </b>
            </div>
          ))}
        </section>
        <div className="g2">
          <section className="card">
            <div className="row btw">
              <h2 style={{ margin: 0 }}>Audience</h2>
              <Badge text="Self-reported" tone="dash" />
            </div>
            {S.audience.rows.length ? (
              <>
                <dl className="kv mt">
                  {S.audience.rows.map((r) => (
                    <KvRow key={r[0]} k={r[0]} v={r[1]} />
                  ))}
                </dl>
                <p className="xs mut mt">Recorded {fmtDayLong(S.audience.at)}.</p>
              </>
            ) : (
              <p className="sm mut mt">Not added yet.</p>
            )}
            <button
              className="btn sm mt"
              type="button"
              onClick={() => {
                ws.setUi({ ptab: 'aud' });
                ws.go('profile');
              }}
            >
              Update audience figures
            </button>
          </section>
          <section className="card">
            <div className="row btw">
              <h2 style={{ margin: 0 }}>Connected accounts</h2>
              <Badge text="Not available yet" tone="dash" />
            </div>
            <p className="sm mut mt">
              Instagram and YouTube figures will appear only after you connect an eligible account through their
              official permissions. Until then, your self-reported audience figures are shown.
            </p>
          </section>
        </div>
      </div>
    </>
  );
}

export function NotificationsView() {
  const ws = useWs();
  const { S, ui, now } = ws;
  const list = S.notif.filter((n) => ui.nf === 'All' || !n.read);
  return (
    <>
      <Head
        title="Notifications"
        actions={
          <button className="btn sm" type="button" onClick={() => ws.act({ type: 'notification.readAll' })}>
            Mark all as read
          </button>
        }
      />
      <div style={{ marginBottom: 14 }}>
        <Seg<'All' | 'Unread'>
          value={ui.nf}
          options={[
            ['All', 'All'],
            ['Unread', 'Unread'],
          ]}
          onChange={(v) => ws.setUi({ nf: v })}
        />
      </div>
      <section className="card">
        {list.length ? (
          <ul className="list">
            {list.map((n) => (
              <li
                key={n.id}
                style={{ cursor: 'pointer' }}
                onClick={async () => {
                  await ws.act({ type: 'notification.read', id: n.id });
                  ws.go(n.to);
                }}
              >
                {n.read ? <Badge text="Read" tone="dash" /> : <Badge text="New" tone="lm" />}
                <div className="grow">
                  <b className="sm">{n.t}</b>
                  <div className="xs mut">{n.b}</div>
                </div>
                <span className="xs mut">{relDay(n.at, now)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <Empty title="You are all caught up." sub="" />
        )}
      </section>
    </>
  );
}
