// Portfolio, Media kit, Insights and Notifications (legacy WS L1472–1700) on the API. Profile numbers are
// Grovyn-tracked (GET /me/insights); business numbers come from the server's pipeline and money totals.
import { useState } from 'react';
import { useNavigate } from 'react-router';
import type { InsightsResponse, PortfolioItem } from '@grovyn/api-client';
import { fmtDay, fmtDayLong, isoDate, num, relDay, WORK_KINDS, workSchema } from '@grovyn/contracts';
import { Icon } from '@grovyn/ui';
import { ImageUpload } from '../ImageUpload';
import { KitSheet } from '../KitSheet';
import { RemoveButton } from '../modals/manage';
import { client, keys, useApi } from '../../api';
import { useWs } from '../context';
import { CancelButton, ConfirmModal, FormError, Modal, useLegacyForm } from '../Modal';
import { Badge, Empty, Head, Kpi, Options, Seg } from '../ui';
import { ShareModal, useSetupCelebration } from '../modals/common';
import { KvRow, Tile, useLatestAudience } from './Profile';
import { at, day, money, orNull } from '../data/server';

const KIND_CODE = { Reel: 'REEL', YouTube: 'YOUTUBE', Photo: 'PHOTO', Link: 'LINK' } as const;
const MAX_FEATURED = 6;

function usePortfolio() {
  return useApi(keys.of('listPortfolioItems'), () => client.listPortfolioItems({}));
}

export function WorkNewModal() {
  const ws = useWs();
  const celebrate = useSetupCelebration();
  const q = usePortfolio();
  const featured = (q.data?.items ?? []).filter((w) => w.isFeatured).length;
  const f = useLegacyForm(workSchema, { kind: 'Reel', url: '', title: '', views: '', rec: '', feat: featured < 3 });
  return (
    <Modal
      title="Add work"
      onSubmit={f.handleSubmit(async (v) => {
        const views = v.views === '' || v.views == null ? null : Number(v.views);
        try {
          await ws.run(() =>
            client.createPortfolioItem({
              body: {
                kind: KIND_CODE[v.kind as keyof typeof KIND_CODE] ?? 'LINK',
                title: v.title.trim(),
                url: orNull(v.url),
                views: views != null && Number.isFinite(views) ? views : null,
                viewsRecordedOn: views != null ? v.rec || isoDate(ws.now) : null,
                isFeatured: !!v.feat && featured < MAX_FEATURED,
              },
            })
          );
          ws.toast('Added.');
          await celebrate();
          ws.closeModal();
        } catch {
          /* the toast says why */
        }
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

const WF_KIND: Record<string, PortfolioItem['kind']> = { Reel: 'REEL', Photo: 'PHOTO', YouTube: 'YOUTUBE' };

export function PortfolioView() {
  const ws = useWs();
  const { ui } = ws;
  const celebrate = useSetupCelebration();
  const q = usePortfolio();
  const all = q.data?.items ?? [];
  const fn = all.filter((w) => w.isFeatured).length;
  const list = all.filter(
    (w) =>
      ui.wf === 'All' ||
      (ui.wf === 'Featured' ? w.isFeatured : ui.wf === 'Case studies' ? w.isCaseStudy : w.kind === WF_KIND[ui.wf])
  );
  const move = (id: string, by: -1 | 1) => {
    const ids = all.map((w) => w.id);
    const i = ids.indexOf(id);
    const j = i + by;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j]!, ids[i]!];
    void ws.run(() => client.orderPortfolio({ body: { ids } })).catch(() => undefined);
  };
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
            ['Featured', 'Featured ' + fn + '/' + MAX_FEATURED],
            ['Case studies', 'Case studies'],
            ['Reel', 'Reels'],
            ['Photo', 'Photos'],
            ['YouTube', 'YouTube'],
          ]}
          onChange={(v) => ws.setUi({ wf: v })}
        />
      </div>
      {q.isPending ? (
        <p className="sm mut">Loading…</p>
      ) : list.length ? (
        <div className="gc">
          {list.map((w) => {
            const i = all.indexOf(w);
            return (
              <article className="card wc" key={w.id}>
                <Tile w={w} />
                <div className="b">
                  <h3>
                    {w.isFeatured ? (
                      <>
                        <span style={{ color: 'var(--verm)' }}>★</span>{' '}
                      </>
                    ) : null}
                    {w.title}
                  </h3>
                  <p className="xs mut">
                    {(w.views
                      ? num(w.views.count) + ' views · self-reported, ' + fmtDay(day(w.views.recordedOn))
                      : 'No figures') + (w.isCaseStudy ? ' · case study' : '')}
                  </p>
                  <div className="row">
                    <button
                      className="btn sm"
                      type="button"
                      onClick={async () => {
                        if (!w.isFeatured && fn >= MAX_FEATURED) {
                          ws.toast('You can feature up to 6 pieces.', true);
                          return;
                        }
                        try {
                          await ws.run(() =>
                            client.updatePortfolioItem({ id: w.id, body: { isFeatured: !w.isFeatured } })
                          );
                          await celebrate();
                        } catch {
                          /* the toast says why */
                        }
                      }}
                    >
                      {w.isFeatured ? 'Unfeature' : 'Feature'}
                    </button>
                    <ImageUpload
                      label={w.media ? 'Replace image' : 'Add image'}
                      purpose="PORTFOLIO"
                      onReady={(mediaId) => client.updatePortfolioItem({ id: w.id, body: { mediaId } })}
                    />
                    {w.collaborationId ? (
                      <button
                        className="btn sm"
                        type="button"
                        onClick={() =>
                          void ws
                            .run(() => client.updatePortfolioItem({ id: w.id, body: { isCaseStudy: !w.isCaseStudy } }))
                            .catch(() => undefined)
                        }
                      >
                        {w.isCaseStudy ? 'Not a case study' : 'Case study'}
                      </button>
                    ) : null}
                    <button
                      className="btn sm gh"
                      type="button"
                      aria-label="Move earlier"
                      disabled={i === 0}
                      onClick={() => move(w.id, -1)}
                    >
                      <Icon name="up" size={14} />
                    </button>
                    <button
                      className="btn sm gh"
                      type="button"
                      aria-label="Move later"
                      disabled={i === all.length - 1}
                      onClick={() => move(w.id, 1)}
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
                            onConfirm={async () => {
                              await ws.run(() => client.deletePortfolioItem({ id: w.id }));
                            }}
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
            title={all.length ? 'Nothing here yet.' : 'Add your first piece of work.'}
            sub="Link your best Instagram Reels, YouTube videos or photos. Feature 3 to start."
            action={
              all.length ? undefined : (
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

/** A private link to the kit. Creating one shows it once and replaces any earlier link. */
function KitLink({ enabled }: { enabled: boolean }) {
  const ws = useWs();
  const [url, setUrl] = useState('');
  return (
    <>
      <button
        className="btn"
        type="button"
        onClick={async () => {
          try {
            const link = await ws.run(() => client.createMediaKitShareLink({}));
            setUrl(link.url);
            const copied = await navigator.clipboard.writeText(link.url).then(
              () => true,
              () => false
            );
            ws.toast(copied ? 'Kit link copied.' : 'Kit link ready below.');
          } catch {
            /* the toast says why */
          }
        }}
      >
        {enabled ? 'New kit link' : 'Create kit link'}
      </button>
      {enabled ? (
        <RemoveButton
          label="Turn off kit link"
          ask="Turn off the kit link? Anyone who has it will no longer see your kit."
          done="Kit link turned off."
          write={() => client.revokeMediaKitShareLink({})}
          after={() => setUrl('')}
        />
      ) : null}
      {url ? <input className="in grow" readOnly aria-label="Kit link" value={url} /> : null}
    </>
  );
}

/** Media kit: the server builds it from the profile and the kit's section switches (/me/media-kit/preview). */
export function KitView() {
  const ws = useWs();
  const settings = useApi(keys.of('getMediaKit'), () => client.getMediaKit({}));
  const kit = useApi(keys.of('previewMediaKit'), () => client.previewMediaKit({}));
  const s = settings.data;
  const k = kit.data;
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
        {s ? <KitLink enabled={s.shareEnabled} /> : null}
        {s ? (
          <label className="sw" style={{ border: 0, padding: 0, gap: 8 }}>
            <span className="sm">Show &quot;Made with Grovyn&quot;</span>
            <input
              type="checkbox"
              aria-label="Show Made with Grovyn"
              checked={s.madeWithGrovyn}
              onChange={(e) => {
                const on = e.target.checked;
                void ws
                  .run(() => client.updateMediaKit({ body: { version: s.version, madeWithGrovyn: on } }))
                  .catch(() => undefined);
              }}
            />
          </label>
        ) : null}
      </div>
      {!k ? (
        <p className="sm mut">{kit.isError ? 'We could not build your media kit. Try again.' : 'Loading…'}</p>
      ) : (
        <KitSheet k={k} />
      )}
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
  const last = pts[pts.length - 1] ?? ([p, h - p] as const);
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

const REFERRER: Record<InsightsResponse['referrers'][number]['bucket'], string> = {
  INSTAGRAM: 'Instagram',
  WHATSAPP: 'WhatsApp',
  YOUTUBE: 'YouTube',
  SEARCH: 'Search engines',
  GROVYN: 'Grovyn directory',
  DIRECT: 'Direct or link',
  OTHER: 'Other',
};

export function InsightsView() {
  const ws = useWs();
  const { ui, now } = ws;
  const pd = ui.ap;
  const ins = useApi(keys.of('getInsights', String(pd)), () =>
    client.getInsights({ query: { days: String(pd) as '7' | '30' | '90' } })
  );
  const pipeline = useApi(keys.of('getDealPipeline'), () => client.getDealPipeline({}));
  const from = isoDate(new Date(now.getFullYear(), now.getMonth() - 5, 1));
  const byMonth = useApi(keys.of('getMoneySummary', 'month', from), () =>
    client.getMoneySummary({ query: { groupBy: 'month', from, to: isoDate(now) } })
  );
  const audience = useLatestAudience();
  const t = ins.data?.totals;
  const views = (ins.data?.series ?? []).map((s) => s.profileViews);
  const refTotal = (ins.data?.referrers ?? []).reduce((a, r) => a + r.count, 0);
  const stage = (s: string) => pipeline.data?.stages.find((x) => x.stage === s);
  const won = stage('WON');
  const lost = stage('LOST');
  const decided = (won?.count ?? 0) + (lost?.count ?? 0);
  const open = ['LEAD', 'PITCHED', 'TALKING', 'NEGOTIATING'].reduce((a, s) => a + (stage(s)?.valuePaise ?? 0), 0);
  const months = byMonth.data?.groups ?? [];
  const mx = Math.max(...months.map((g) => g.receivedPaise), 1);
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
            <Badge text="Grovyn-tracked" tone="dash" />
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
            <Kpi label="Profile views" value={t ? num(t.profileViews) : '…'} sub={'Last ' + pd + ' days'} />
            <Kpi label="Portfolio views" value={t ? num(t.portfolioViews) : '…'} sub="Opens of your work" />
            <Kpi label="Shares" value={t ? num(t.shares) : '…'} sub="Copy, WhatsApp and more" />
            <Kpi label="Enquiry button clicks" value={t ? num(t.enquiryClicks) : '…'} sub="From your profile" />
          </div>
          {t && t.profileViews ? (
            <div className="mt">
              <LineChart data={views} />
            </div>
          ) : (
            <p className="sm mut mt">No views yet. Share your profile link and this chart starts filling up.</p>
          )}
          {ins.data?.trackingSince ? (
            <p className="xs mut">Counting since {fmtDayLong(at(ins.data.trackingSince))}.</p>
          ) : null}
        </section>
        <div className="g2">
          <section className="card">
            <h2>Where visitors came from</h2>
            {refTotal ? (
              (ins.data?.referrers ?? []).map((r) => (
                <div className="hb" key={r.bucket}>
                  <span>{REFERRER[r.bucket]}</span>
                  <div className="bar">
                    <span style={{ width: (r.count / refTotal) * 100 + '%' }} />
                  </div>
                  <b className="sm" style={{ textAlign: 'right' }}>
                    {num(r.count)}
                  </b>
                </div>
              ))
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
              <dt>Deals won</dt>
              <dd>{decided ? (won?.count ?? 0) + ' won of ' + decided + ' decided' : '–'}</dd>
              <dt>Value of won deals</dt>
              <dd>{won?.count ? money(won.valuePaise) : '–'}</dd>
              <dt>Open pipeline</dt>
              <dd>{pipeline.data ? money(open) : '…'}</dd>
              <dt>Barter received</dt>
              <dd>{byMonth.data ? money(byMonth.data.kpis.barterReceivedPaise) : '…'}</dd>
            </dl>
          </section>
        </div>
        <section className="card">
          <h2>Received by month</h2>
          {months.length ? (
            months.map((g) => (
              <div className="hb" key={g.key}>
                <span>{g.label}</span>
                <div className="bar">
                  <span style={{ width: (g.receivedPaise / mx) * 100 + '%' }} />
                </div>
                <b className="sm" style={{ textAlign: 'right' }}>
                  {money(g.receivedPaise)}
                </b>
              </div>
            ))
          ) : (
            <p className="sm mut">{byMonth.isPending ? 'Loading…' : 'No payments recorded in the last six months.'}</p>
          )}
        </section>
        <div className="g2">
          <section className="card">
            <div className="row btw">
              <h2 style={{ margin: 0 }}>Audience</h2>
              <Badge text="Self-reported" tone="dash" />
            </div>
            {audience.latest ? (
              <>
                <dl className="kv mt">
                  {audience.latest.rows.map((r) => (
                    <KvRow key={r.label} k={r.label} v={r.value} />
                  ))}
                </dl>
                <p className="xs mut mt">Recorded {fmtDayLong(day(audience.latest.asOf))}.</p>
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
  const navigate = useNavigate();
  const { ui, now } = ws;
  const filter = ui.nf === 'Unread' ? 'unread' : 'all';
  const q = useApi(keys.of('listNotifications', filter), () =>
    client.listNotifications({ query: { filter, limit: 100 } })
  );
  const list = q.data?.items ?? [];
  return (
    <>
      <Head
        title="Notifications"
        actions={
          <button
            className="btn sm"
            type="button"
            onClick={() => void ws.run(() => client.markAllNotificationsRead({})).catch(() => undefined)}
          >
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
        {q.isPending ? (
          <p className="sm mut">Loading…</p>
        ) : list.length ? (
          <ul className="list">
            {list.map((n) => (
              <li
                key={n.id}
                style={{ cursor: 'pointer' }}
                onClick={async () => {
                  if (!n.read) await ws.run(() => client.markNotificationRead({ id: n.id })).catch(() => undefined);
                  if (n.link) navigate(n.link);
                }}
              >
                {n.read ? <Badge text="Read" tone="dash" /> : <Badge text="New" tone="lm" />}
                <div className="grow">
                  <b className="sm">{n.title}</b>
                  <div className="xs mut">{[n.typeLabel, n.body].filter(Boolean).join(' · ')}</div>
                </div>
                <span className="xs mut">{relDay(at(n.createdAt), now)}</span>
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
