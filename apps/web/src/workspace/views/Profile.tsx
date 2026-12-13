import { useState } from 'react';
import { Link } from 'react-router';
import {
  AVAILABILITY,
  audienceSchema,
  bioLinkSchema,
  FORMATS,
  fmtDay,
  fmtDayLong,
  fmtMonthYear,
  inr,
  isoDate,
  MAX_BIO_LINKS,
  num,
  OPEN_TO,
  serviceSchema,
  VISIBILITY_LABELS,
  type Me,
  type Work,
} from '@grovyn/contracts';
import { Icon } from '@grovyn/ui';
import { useWs, type WorkspaceUi } from '../context';
import { ConfirmModal, useLegacyForm } from '../Modal';
import { Badge, Empty, FoundingBadge, Head, Options, Seg } from '../ui';
import { ShareModal } from '../modals/common';

export function Tile({ w }: { w: Work }) {
  return (
    <div className="tile" style={{ backgroundColor: w.c }}>
      <span className="k">
        <Badge text={w.kind} />
      </span>
      <span className="t">{w.title}</span>
    </div>
  );
}

/** Case studies shown publicly (legacy caseStudies, WS L1371). */
export function useCaseStudies(): Work[] {
  const { S, M } = useWs();
  return S.vis['Show previous brand collaborations']
    ? S.work.filter((w) => w.cs && w.collab && M.collab(w.collab))
    : [];
}

/** Live preview of the public profile (legacy pp, WS L1372). */
export function ProfilePreview({ me }: { me: Me }) {
  const { S, M } = useWs();
  const feat = S.work.filter((w) => w.feat);
  const cs = useCaseStudies();
  const links = S.links.filter((l) => l.on);
  return (
    <>
      <div className="pp-cv" />
      <div className="pp-b">
        <div className="pp-h">
          <div className="av">{me.initials}</div>
          <div>
            <h3 className="pp-n">{me.display}</h3>
            <p className="sm mut" style={{ margin: 0 }}>
              {me.category} · {me.city}, {me.state}
            </p>
          </div>
        </div>
        {me.founding && S.vis['Show Founding Creator badge'] ? (
          <p style={{ margin: '0 0 8px' }}>
            <FoundingBadge show /> <span className="xs mut">since {fmtMonthYear(me.foundedAt)}</span>
          </p>
        ) : null}
        {me.headline ? <p>{me.headline}</p> : <p className="sm mut">Your headline appears here.</p>}
        <div className="row">
          {S.socials
            .filter((s) => s.pub)
            .map((s) => (
              <Badge key={s.p} text={s.p + ' · ' + s.h} />
            ))}
        </div>
        <div className="row mt">
          <button className="btn sm pri" type="button">
            Send an enquiry
          </button>
          <button className="btn sm" type="button">
            Connect
          </button>
          <button className="btn sm" type="button">
            Share
          </button>
        </div>
        {links.length ? (
          <div className="links-pp">
            {links.map((l) => (
              <a key={l.id} href={l.u} target="_blank" rel="noopener noreferrer">
                {l.t}
              </a>
            ))}
          </div>
        ) : null}
        <h4>Best work</h4>
        {feat.length ? (
          <div className="pp-w">
            {feat.map((w) => (
              <div key={w.id}>
                <Tile w={w} />
                {w.views ? (
                  <p className="xs mut" style={{ marginTop: 4 }}>
                    {num(w.views)} views · self-reported, {fmtDay(w.rec)}
                  </p>
                ) : null}
              </div>
            ))}
          </div>
        ) : (
          <p className="sm mut">No featured work yet.</p>
        )}
        {cs.length ? (
          <>
            <h4>Brand work</h4>
            {cs.map((w) => (
              <p className="sm" key={w.id}>
                <b>{M.collabName(M.collab(w.collab)!)}</b> · {w.title}
              </p>
            ))}
          </>
        ) : null}
        {S.services.length ? (
          <>
            <h4>Services</h4>
            {S.services.map((s) => (
              <p className="sm" key={s.id}>
                <b>{s.n}</b>
                {me.showRates ? ' · from ' + inr(s.from) : ''}
                <br />
                <span className="xs mut">{s.d}</span>
              </p>
            ))}
            {me.showRates ? null : <p className="xs mut">Rates on request.</p>}
          </>
        ) : null}
        {S.vis['Show audience figures'] && S.audience.rows.length ? (
          <>
            <h4>Audience</h4>
            <dl className="kv">
              {S.audience.rows.map((r) => (
                <AudienceRow key={r[0]} r={r} />
              ))}
            </dl>
            {/* Q19: the legacy note said "Not verified by Grovyn."; the word is not used. */}
            <p className="xs mut">
              Self-reported from platform insights on {fmtDay(S.audience.at)}. Not checked by Grovyn.
            </p>
          </>
        ) : null}
        {me.about ? (
          <>
            <h4>About</h4>
            <p className="sm">{me.about}</p>
          </>
        ) : null}
        <dl className="kv">
          {S.vis['Show my languages'] ? (
            <>
              <dt>Languages</dt>
              <dd>{me.languages.join(', ')}</dd>
            </>
          ) : null}
          {me.formats.length ? (
            <>
              <dt>Formats</dt>
              <dd>{me.formats.join(', ')}</dd>
            </>
          ) : null}
          {me.openTo.length ? (
            <>
              <dt>Open to</dt>
              <dd>{me.openTo.join(', ')}</dd>
            </>
          ) : null}
          <dt>Availability</dt>
          <dd>{me.availability}</dd>
        </dl>
      </div>
    </>
  );
}
function AudienceRow({ r }: { r: [string, string] }) {
  return (
    <>
      <dt>{r[0]}</dt>
      <dd>{r[1]}</dd>
    </>
  );
}

export function ProfileView() {
  const ws = useWs();
  const { S, ui } = ws;
  const m = S.me;
  const tabs = (
    <div style={{ marginBottom: 14 }}>
      <Seg<WorkspaceUi['ptab']>
        value={ui.ptab}
        options={[
          ['edit', 'Edit and preview'],
          ['links', 'Links'],
          ['services', 'Services and rates'],
          ['aud', 'Audience'],
          ['vis', 'Visibility and trust'],
        ]}
        onChange={(v) => ws.setUi({ ptab: v })}
      />
    </div>
  );
  const h = (
    <Head
      title="My profile"
      desc={'Public at creator.grovyn.in/creators/' + m.slug + '. Brands and creators see what you choose to show.'}
      actions={
        <>
          <Link className="btn" to={'/creators/' + m.slug}>
            <Icon name="eye" size={15} />
            View public profile
          </Link>
          <button className="btn pri" type="button" onClick={() => ws.openModal(<ShareModal />)}>
            <Icon name="share" size={15} />
            Share
          </button>
        </>
      }
    />
  );
  return (
    <>
      {h}
      {tabs}
      {ui.ptab === 'links' ? <LinksTab /> : null}
      {ui.ptab === 'vis' ? <VisibilityTab /> : null}
      {ui.ptab === 'services' ? <ServicesTab /> : null}
      {ui.ptab === 'aud' ? <AudienceTab key={JSON.stringify(S.audience)} /> : null}
      {ui.ptab === 'edit' ? <EditTab /> : null}
    </>
  );
}

function EditTab() {
  const ws = useWs();
  const { S, M, ui } = ws;
  const [me, setMe] = useState<Me>(S.me);
  const update = (patch: Partial<Me>) => {
    setMe((x) => ({ ...x, ...patch }));
    void ws.act({ type: 'profile.update', patch });
  };
  const boxes = (key: 'openTo' | 'formats', list: readonly string[]) => (
    <div className="cb">
      {list.map((x) => (
        <label key={x}>
          <input
            type="checkbox"
            value={x}
            checked={me[key].includes(x)}
            onChange={(e) =>
              update({
                [key]: e.target.checked
                  ? [...me[key], x].sort((a, b) => list.indexOf(a) - list.indexOf(b))
                  : me[key].filter((y) => y !== x),
              })
            }
          />
          {x}
        </label>
      ))}
    </div>
  );
  const strength = M.strength();
  return (
    <div className="ed">
      <div className="stack">
        <section className="card">
          <h2>Your profile</h2>
          <label className="lbl" htmlFor="p1">
            Display name
          </label>
          <input
            className="in"
            id="p1"
            value={me.display}
            maxLength={60}
            onChange={(e) => update({ display: e.target.value })}
          />
          <label className="lbl" htmlFor="p2">
            Headline
          </label>
          <input
            className="in"
            id="p2"
            value={me.headline}
            maxLength={120}
            placeholder="e.g. Raipur street food and home recipes"
            onChange={(e) => update({ headline: e.target.value })}
          />
          <label className="lbl" htmlFor="p3">
            About
          </label>
          <textarea
            className="in"
            id="p3"
            maxLength={1500}
            placeholder="What you create, who it is for, and what brands can book you for."
            value={me.about}
            onChange={(e) => update({ about: e.target.value })}
          />
          <label className="lbl" htmlFor="p4">
            Availability
          </label>
          <select
            className="in"
            id="p4"
            value={me.availability}
            onChange={(e) => update({ availability: e.target.value as Me['availability'] })}
          >
            <Options list={AVAILABILITY} />
          </select>
          <label className="lbl">Open to</label>
          {boxes('openTo', OPEN_TO)}
          <label className="lbl">Formats</label>
          {boxes('formats', FORMATS)}
          <p className="xs mut mt">
            In the live product, changes to a published profile may be checked by the Grovyn team before they go public.
          </p>
        </section>
        <section className="card">
          <h2>Profile strength</h2>
          <ul className="list">
            {strength.c.map((x) => (
              <li className="sm" key={x[0]}>
                {x[1] ? <Badge text="Done" tone="ok" /> : <Badge text="To do" tone="dash" />}
                {x[0]}
              </li>
            ))}
          </ul>
        </section>
      </div>
      <div>
        <div className="row btw" style={{ marginBottom: 10 }}>
          <b className="sm">Live preview</b>
          <Seg<WorkspaceUi['device']>
            value={ui.device}
            options={[
              ['m', 'Mobile'],
              ['d', 'Desktop'],
            ]}
            onChange={(v) => ws.setUi({ device: v })}
          />
        </div>
        <div className={'frame ' + ui.device} id="pp">
          <ProfilePreview me={me} />
        </div>
      </div>
    </div>
  );
}

function LinksTab() {
  const ws = useWs();
  const { S } = ws;
  const f = useLegacyForm(bioLinkSchema, { t: '', u: '' });
  return (
    <div className="ed">
      <section className="card">
        <h2>Links for your bio</h2>
        <p className="sm mut">
          Use your Grovyn profile as your link in bio. Add your shop, YouTube, booking form or WhatsApp. Turn a link off
          to hide it without deleting it.
        </p>
        {S.links.length ? (
          <ul className="list">
            {S.links.map((l, i) => (
              <li key={l.id}>
                <div className="grow">
                  <b className="sm">{l.t}</b>
                  <div className="xs mut" style={{ wordBreak: 'break-all' }}>
                    {l.u}
                  </div>
                </div>
                <input
                  type="checkbox"
                  className="tog"
                  aria-label={'Show ' + l.t + ' on my profile'}
                  checked={l.on}
                  onChange={async (e) => {
                    await ws.act({ type: 'link.toggle', id: l.id, on: e.target.checked });
                    ws.toast(e.target.checked ? 'Shown on your profile.' : 'Hidden from your profile.');
                  }}
                />
                <button
                  className="btn sm gh"
                  type="button"
                  aria-label="Move up"
                  disabled={i === 0}
                  onClick={() => ws.act({ type: 'link.move', id: l.id, by: -1 })}
                >
                  <Icon name="up" size={14} />
                </button>
                <button
                  className="btn sm gh"
                  type="button"
                  aria-label="Move down"
                  disabled={i === S.links.length - 1}
                  onClick={() => ws.act({ type: 'link.move', id: l.id, by: 1 })}
                >
                  <Icon name="down" size={14} />
                </button>
                <button
                  className="btn sm gh"
                  type="button"
                  aria-label={'Delete ' + l.t}
                  onClick={() =>
                    ws.openModal(
                      <ConfirmModal
                        message="Delete this link?"
                        onConfirm={() => ws.act({ type: 'link.delete', id: l.id }).then(() => undefined)}
                      />
                    )
                  }
                >
                  <Icon name="trash" size={14} />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <Empty title="No links yet." sub="Add the links you would usually put in Linktree." />
        )}
        {S.links.length < MAX_BIO_LINKS ? (
          <form
            className="mt"
            noValidate
            onSubmit={f.handleSubmit(
              async (v) => {
                await ws.act({ type: 'link.add', t: v.t, u: v.u });
                ws.toast('Link added.');
                f.reset();
              },
              (e) => ws.toast(String(Object.values(e)[0]?.message ?? ''), true)
            )}
          >
            <label className="lbl" htmlFor="lk1">
              Button text
            </label>
            <input
              className="in"
              id="lk1"
              maxLength={60}
              placeholder="e.g. Book a shoot on WhatsApp"
              {...f.register('t')}
            />
            <label className="lbl" htmlFor="lk2">
              Link
            </label>
            <input className="in" id="lk2" placeholder="https://" {...f.register('u')} />
            <p className="xs mut">For WhatsApp, use https://wa.me/ followed by your number with country code.</p>
            <div className="row mt">
              <button className="btn" type="submit">
                Add link
              </button>
            </div>
          </form>
        ) : (
          <p className="xs mut mt">You can add up to {MAX_BIO_LINKS} links.</p>
        )}
      </section>
      <div>
        <div className="row btw" style={{ marginBottom: 10 }}>
          <b className="sm">How it looks</b>
        </div>
        <div className="frame m" id="pp">
          <ProfilePreview me={S.me} />
        </div>
      </div>
    </div>
  );
}

function VisibilityTab() {
  const ws = useWs();
  const { S } = ws;
  const m = S.me;
  return (
    <div className="g2">
      <section className="card">
        <h2>What others can see and do</h2>
        {VISIBILITY_LABELS.map((k) => (
          <div className="sw" key={k}>
            <span className="sm">{k}</span>
            <input
              type="checkbox"
              aria-label={k}
              checked={S.vis[k]}
              onChange={async (e) => {
                await ws.act({ type: 'visibility.set', key: k, value: e.target.checked });
                ws.toast('Saved.');
              }}
            />
          </div>
        ))}
        <p className="xs mut mt">
          Your email, phone, PAN, bank details, invoices, deals and brand contacts are never public.
        </p>
      </section>
      <section className="card">
        <h2>What Grovyn has checked</h2>
        <div className="vrow">
          <Icon name="check" />
          <div className="grow">
            <b className="sm">Email confirmed</b>
            <div className="xs mut">{fmtDayLong(m.emailConfirmed)}</div>
          </div>
          <Badge text="Done" tone="ok" />
        </div>
        <div className="vrow">
          <Icon name="eye" />
          <div className="grow">
            <b className="sm">Profile reviewed before publishing</b>
            {/* Q19: legacy said "This is not an endorsement or a verified badge." */}
            <div className="xs mut">
              {fmtDayLong(m.reviewed)}. A person checked your profile follows the guidelines. A review is not an
              endorsement.
            </div>
          </div>
          <Badge text="Published" tone="ok" />
        </div>
        {S.socials.map((s) => (
          <div className="vrow" key={s.p}>
            <Icon name="link" />
            <div className="grow">
              <b className="sm">
                {s.p} {s.h}
              </b>
              <div className="xs mut">Added by you. Shown publicly as &quot;added by creator&quot;.</div>
            </div>
            <Badge text="Added by creator" tone="dash" />
          </div>
        ))}
        <p className="xs mut mt">Account ownership checks come later. Grovyn does not check follower counts.</p>
      </section>
    </div>
  );
}

function ServicesTab() {
  const ws = useWs();
  const { S } = ws;
  const m = S.me;
  const f = useLegacyForm(serviceSchema, { n: '', from: '', d: '' });
  return (
    <section className="card">
      <div className="sw">
        <span>
          <b className="sm">Show starting prices publicly</b>
          <br />
          <span className="xs mut">
            Off by default. Brands see &quot;rates on request&quot; until you switch this on.
          </span>
        </span>
        <input
          type="checkbox"
          aria-label="Show starting prices"
          checked={m.showRates}
          onChange={async (e) => {
            await ws.act({ type: 'profile.update', patch: { showRates: e.target.checked } });
            ws.toast(e.target.checked ? 'Starting prices are now public.' : 'Rates are private.');
          }}
        />
      </div>
      {S.services.length ? (
        <ul className="list mt">
          {S.services.map((s) => (
            <li key={s.id}>
              <div className="grow">
                <b className="sm">{s.n}</b>
                <div className="xs mut">{s.d}</div>
              </div>
              <b>from {inr(s.from)}</b>
              <button
                className="btn sm gh"
                type="button"
                aria-label={'Remove ' + s.n}
                onClick={() => ws.act({ type: 'service.delete', id: s.id })}
              >
                <Icon name="trash" size={14} />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="sm mut mt">No services yet. Add what brands can book you for.</p>
      )}
      <form
        className="mt"
        noValidate
        onSubmit={f.handleSubmit(
          async (v) => {
            await ws.act({ type: 'service.add', n: v.n, from: v.from, d: v.d });
            f.reset();
          },
          (e) => ws.toast(String(Object.values(e)[0]?.message ?? ''), true)
        )}
      >
        <div className="f2">
          <div>
            <label className="lbl" htmlFor="sv1">
              Service
            </label>
            <input className="in" id="sv1" {...f.register('n')} />
          </div>
          <div>
            <label className="lbl" htmlFor="sv2">
              Starting price (₹)
            </label>
            <input className="in" id="sv2" type="number" min={0} {...f.register('from')} />
          </div>
        </div>
        <label className="lbl" htmlFor="sv3">
          What is included
        </label>
        <input className="in" id="sv3" {...f.register('d')} />
        <div className="row mt">
          <button className="btn" type="submit">
            Add service
          </button>
        </div>
      </form>
    </section>
  );
}

function AudienceTab() {
  const ws = useWs();
  const { S } = ws;
  const f = useLegacyForm(audienceSchema, {
    rows: S.audience.rows.map((r) => r[0] + ': ' + r[1]).join('\n'),
    src: S.audience.src,
    at: isoDate(S.audience.at),
  });
  return (
    <section className="card">
      <div className="row btw">
        <h2 style={{ margin: 0 }}>Audience figures</h2>
        <Badge text="Self-reported" tone="dash" />
      </div>
      <p className="sm mut mt">
        Copy a few honest numbers from your Instagram or YouTube insights. Update them every month or two.
      </p>
      <form
        noValidate
        onSubmit={f.handleSubmit(async (v) => {
          await ws.act({ type: 'audience.save', rows: v.rows, src: v.src, at: v.at });
          ws.toast('Saved.');
        })}
      >
        <label className="lbl" htmlFor="au1">
          One per line, as &quot;Label: value&quot;
        </label>
        <textarea
          className="in"
          id="au1"
          style={{ minHeight: 140 }}
          placeholder="Followers: 5,200"
          {...f.register('rows')}
        />
        <div className="f2">
          <div>
            <label className="lbl" htmlFor="au2">
              Where these came from
            </label>
            <input className="in" id="au2" {...f.register('src')} />
          </div>
          <div>
            <label className="lbl" htmlFor="au3">
              Recorded on
            </label>
            <input className="in" id="au3" type="date" {...f.register('at')} />
          </div>
        </div>
        <div className="row mt">
          <button className="btn pri" type="submit">
            Save
          </button>
        </div>
      </form>
    </section>
  );
}
