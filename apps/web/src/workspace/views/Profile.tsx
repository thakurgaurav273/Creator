// My profile (legacy vProfile, WS L1372–1470) on /me/profile and its parts: bio links, services, audience snapshots,
// socials and the trust summary. The preview is the server's own preview of the public page (/me/profile/preview).
import { ServiceEditModal } from '../modals/edit';
import { RemoveButton } from '../modals/manage';
import { useState } from 'react';
import { Link } from 'react-router';
import type { MyProfile, PortfolioItem, PublicProfile, PublicWork } from '@grovyn/api-client';
import {
  AVAILABILITY,
  AVAILABILITY_API,
  audienceSchema,
  bioLinkSchema,
  fmtDay,
  fmtDayLong,
  isoDate,
  MAX_BIO_LINKS,
  num,
  serviceSchema,
  STRENGTH_LABELS,
  VISIBILITY_KEY_LABELS,
} from '@grovyn/contracts';
import { Icon } from '@grovyn/ui';
import { ImageUpload } from '../ImageUpload';
import { SocialsCard, UnpublishCard } from '../Extras';
import { client, keys, useApi } from '../../api';
import { useWs, type WorkspaceUi } from '../context';
import { ConfirmModal, useLegacyForm } from '../Modal';
import { Badge, Empty, FoundingBadge, Head, Options, Seg } from '../ui';
import { ShareModal } from '../modals/common';
import { at, day, initials, money, orNull, paiseOf, useLabels } from '../data/server';

const KIND = { REEL: 'Reel', YOUTUBE: 'YouTube', PHOTO: 'Photo', LINK: 'Link' } as const;
const AVAIL_LABEL = { OPEN: AVAILABILITY[0], LIMITED: AVAILABILITY[1], NOT_AVAILABLE: AVAILABILITY[2] } as const;

/** A piece of work as a tile: its image when there is one, else a plain tile with its title. */
export function Tile({
  w,
}: {
  w: Pick<PortfolioItem | PublicWork, 'kind' | 'title'> & { media: { urls: { small: string } | null } | null };
}) {
  const img = w.media?.urls?.small;
  return (
    <div
      className="tile"
      style={
        img ? { backgroundImage: `url(${img})`, backgroundSize: 'cover' } : { backgroundColor: 'var(--sf2, #efe9dc)' }
      }
    >
      <span className="k">
        <Badge text={KIND[w.kind]} />
      </span>
      <span className="t">{w.title}</span>
    </div>
  );
}

/** The public profile as visitors will see it (server-built preview). */
export function ProfilePreview({ p }: { p: PublicProfile }) {
  const where = [p.location.city ?? p.location.district?.name, p.location.state?.name].filter(Boolean).join(', ');
  const feat = p.work.filter((w) => w.isFeatured);
  return (
    <>
      <div
        className="pp-cv"
        style={p.cover ? { backgroundImage: `url(${p.cover.urls.large})`, backgroundSize: 'cover' } : undefined}
      />
      <div className="pp-b">
        <div className="pp-h">
          <div
            className="av"
            style={p.avatar ? { backgroundImage: `url(${p.avatar.urls.small})`, backgroundSize: 'cover' } : undefined}
          >
            {p.avatar ? null : initials(p.displayName)}
          </div>
          <div>
            <h3 className="pp-n">{p.displayName}</h3>
            <p className="sm mut" style={{ margin: 0 }}>
              {[p.category?.label, where].filter(Boolean).join(' · ')}
            </p>
          </div>
        </div>
        {p.foundingBadge ? (
          <p style={{ margin: '0 0 8px' }}>
            <FoundingBadge show />
          </p>
        ) : null}
        {p.headline ? <p>{p.headline}</p> : <p className="sm mut">Your headline appears here.</p>}
        <div className="row">
          {p.socials.map((s) => (
            <Badge key={s.url} text={s.platform + (s.handle ? ' · ' + s.handle : '')} />
          ))}
        </div>
        <div className="row mt">
          {p.allows.enquiries ? (
            <button className="btn sm pri" type="button" tabIndex={-1}>
              Send an enquiry
            </button>
          ) : null}
          {p.allows.connections ? (
            <button className="btn sm" type="button" tabIndex={-1}>
              Connect
            </button>
          ) : null}
          <button className="btn sm" type="button" tabIndex={-1}>
            Share
          </button>
        </div>
        {p.links.length ? (
          <div className="links-pp">
            {p.links.map((l) => (
              <a key={l.url} href={l.url} target="_blank" rel="noopener noreferrer">
                {l.title}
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
                    {num(w.views.count)} views · self-reported, {fmtDay(day(w.views.recordedOn))}
                  </p>
                ) : null}
              </div>
            ))}
          </div>
        ) : (
          <p className="sm mut">No featured work yet.</p>
        )}
        {p.pastCollaborations.length ? (
          <>
            <h4>Brand work</h4>
            {p.pastCollaborations.map((c, i) => (
              <p className="sm" key={i}>
                <b>{c.brandName}</b> · {c.title}
              </p>
            ))}
          </>
        ) : null}
        {p.services.length ? (
          <>
            <h4>Services</h4>
            {p.services.map((s, i) => (
              <p className="sm" key={i}>
                <b>{s.name}</b>
                {s.description ? (
                  <>
                    <br />
                    <span className="xs mut">{s.description}</span>
                  </>
                ) : null}
              </p>
            ))}
            <p className="xs mut">
              {p.publicRateFromPaise ? 'Starting from ' + money(p.publicRateFromPaise) + '.' : 'Rates on request.'}
            </p>
          </>
        ) : null}
        {p.audience ? (
          <>
            <h4>Audience</h4>
            <dl className="kv">
              {p.audience.rows.map((r) => (
                <KvRow key={r.label} k={r.label} v={r.value} />
              ))}
            </dl>
            <p className="xs mut">
              Self-reported from platform insights on {fmtDay(day(p.audience.asOf))}. Not checked by Grovyn.
            </p>
          </>
        ) : null}
        {p.about ? (
          <>
            <h4>About</h4>
            <p className="sm" style={{ whiteSpace: 'pre-line' }}>
              {p.about}
            </p>
          </>
        ) : null}
        <dl className="kv">
          {p.languages.length ? (
            <>
              <dt>Languages</dt>
              <dd>{p.languages.map((l) => l.label).join(', ')}</dd>
            </>
          ) : null}
          {p.formats.length ? (
            <>
              <dt>Formats</dt>
              <dd>{p.formats.map((x) => x.label).join(', ')}</dd>
            </>
          ) : null}
          {p.openTo.length ? (
            <>
              <dt>Open to</dt>
              <dd>{p.openTo.map((x) => x.label).join(', ')}</dd>
            </>
          ) : null}
          <dt>Availability</dt>
          <dd>{AVAIL_LABEL[p.availability]}</dd>
        </dl>
      </div>
    </>
  );
}
export function KvRow({ k, v }: { k: string; v: string }) {
  return (
    <>
      <dt>{k}</dt>
      <dd>{v}</dd>
    </>
  );
}

function Preview({ device }: { device: string }) {
  const q = useApi(keys.of('previewMyProfile'), () => client.previewMyProfile({}));
  return (
    <div className={'frame ' + device} id="pp">
      {q.data ? (
        <ProfilePreview p={q.data} />
      ) : (
        <p className="sm mut" style={{ padding: 16 }}>
          Loading preview…
        </p>
      )}
    </div>
  );
}

export function ProfileView() {
  const ws = useWs();
  const { ui, profile } = ws;
  return (
    <>
      <Head
        title="My profile"
        desc={
          'Public at ' +
          profile.publicUrl.replace(/^https?:\/\//, '') +
          '. Brands and creators see what you choose to show.'
        }
        actions={
          <>
            <Link className="btn" to={'/creators/' + profile.slug}>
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
      {ui.ptab === 'links' ? <LinksTab /> : null}
      {ui.ptab === 'vis' ? <VisibilityTab /> : null}
      {ui.ptab === 'services' ? <ServicesTab /> : null}
      {ui.ptab === 'aud' ? <AudienceTab /> : null}
      {ui.ptab === 'edit' ? <EditTab key={profile.version} p={profile} /> : null}
    </>
  );
}

function EditTab({ p }: { p: MyProfile }) {
  const ws = useWs();
  const L = useLabels();
  const [display, setDisplay] = useState(p.displayName);
  const [headline, setHeadline] = useState(p.headline ?? '');
  const [city, setCity] = useState(p.location.city ?? '');
  const [category, setCategory] = useState(p.primaryCategory ?? '');
  const [about, setAbout] = useState(p.about ?? '');
  const [availability, setAvailability] = useState<MyProfile['availability']>(p.availability);
  const [openTo, setOpenTo] = useState<string[]>(p.openTo);
  const [formats, setFormats] = useState<string[]>(p.formats);
  const [busy, setBusy] = useState(false);
  const boxes = (value: string[], set: (v: string[]) => void, list: { slug: string; label: string }[]) => (
    <div className="cb">
      {list.map((x) => (
        <label key={x.slug}>
          <input
            type="checkbox"
            value={x.slug}
            checked={value.includes(x.slug)}
            onChange={(e) =>
              set(
                e.target.checked
                  ? list.map((o) => o.slug).filter((s) => s === x.slug || value.includes(s))
                  : value.filter((y) => y !== x.slug)
              )
            }
          />
          {x.label}
        </label>
      ))}
    </div>
  );
  const save = async () => {
    if (!display.trim()) return ws.toast('Add your display name.', true);
    setBusy(true);
    try {
      await ws.run(() =>
        client.updateMyProfile({
          body: {
            version: p.version,
            displayName: display.trim(),
            headline: orNull(headline),
            city: orNull(city),
            primaryCategory: orNull(category),
            about: orNull(about),
            availability,
            openTo,
            formats,
          },
        })
      );
      ws.toast(
        p.status === 'PUBLISHED' ? 'Saved. Changes to a published profile may be checked by the Grovyn team.' : 'Saved.'
      );
    } catch {
      /* the toast says why */
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="ed">
      <div className="stack">
        <section className="card">
          <h2>Your profile</h2>
          <div className="row">
            <ImageUpload
              label="Change photo"
              purpose="AVATAR"
              onReady={(avatarMediaId) => client.updateMyProfile({ body: { version: p.version, avatarMediaId } })}
            />
            <RemoveButton
              label="Remove photo"
              ask="Remove your profile photo?"
              done="Photo removed."
              write={() => client.updateMyProfile({ body: { version: p.version, avatarMediaId: null } })}
            />
            <ImageUpload
              label="Change cover"
              purpose="COVER"
              onReady={(coverMediaId) => client.updateMyProfile({ body: { version: p.version, coverMediaId } })}
            />
          </div>
          <label className="lbl" htmlFor="p1">
            Display name
          </label>
          <input className="in" id="p1" value={display} maxLength={60} onChange={(e) => setDisplay(e.target.value)} />
          <label className="lbl" htmlFor="p2">
            Headline
          </label>
          <input
            className="in"
            id="p2"
            value={headline}
            maxLength={120}
            placeholder="e.g. Raipur street food and home recipes"
            onChange={(e) => setHeadline(e.target.value)}
          />
          <div className="f2">
            <div>
              <label className="lbl" htmlFor="p-city">
                City or town
              </label>
              <input
                className="in"
                id="p-city"
                value={city}
                maxLength={80}
                placeholder="e.g. Raipur"
                onChange={(e) => setCity(e.target.value)}
              />
            </div>
            <div>
              <label className="lbl" htmlFor="p-cat">
                Main category
              </label>
              <select className="in" id="p-cat" value={category} onChange={(e) => setCategory(e.target.value)}>
                <option value="">Choose a category</option>
                {(L.ref?.categories ?? []).map((c) => (
                  <option key={c.slug} value={c.slug}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <label className="lbl" htmlFor="p3">
            About
          </label>
          <textarea
            className="in"
            id="p3"
            maxLength={1500}
            placeholder="What you create, who it is for, and what brands can book you for."
            value={about}
            onChange={(e) => setAbout(e.target.value)}
          />
          <label className="lbl" htmlFor="p4">
            Availability
          </label>
          <select
            className="in"
            id="p4"
            value={AVAIL_LABEL[availability]}
            onChange={(e) => setAvailability(AVAILABILITY_API[e.target.value as keyof typeof AVAILABILITY_API])}
          >
            <Options list={AVAILABILITY} />
          </select>
          <label className="lbl">Open to</label>
          {boxes(openTo, setOpenTo, L.ref?.collabTypes ?? [])}
          <label className="lbl">Formats</label>
          {boxes(formats, setFormats, L.ref?.formats ?? [])}
          <div className="row mt">
            <button className="btn pri" type="button" disabled={busy} onClick={() => void save()}>
              {busy ? 'Saving…' : 'Save'}
            </button>
          </div>
        </section>
        <section className="card">
          <h2>Profile strength · {p.strength.percent}%</h2>
          <ul className="list">
            {p.strength.checks.map((x) => (
              <li className="sm" key={x.key}>
                {x.done ? <Badge text="Done" tone="ok" /> : <Badge text="To do" tone="dash" />}
                {x.label || STRENGTH_LABELS[x.key]}
              </li>
            ))}
          </ul>
        </section>
      </div>
      <div>
        <div className="row btw" style={{ marginBottom: 10 }}>
          <b className="sm">Preview (saved changes)</b>
          <Seg<WorkspaceUi['device']>
            value={ws.ui.device}
            options={[
              ['m', 'Mobile'],
              ['d', 'Desktop'],
            ]}
            onChange={(v) => ws.setUi({ device: v })}
          />
        </div>
        <Preview device={ws.ui.device} />
      </div>
    </div>
  );
}

function LinksTab() {
  const ws = useWs();
  const q = useApi(keys.of('listBioLinks'), () => client.listBioLinks({}));
  const links = q.data?.items ?? [];
  const f = useLegacyForm(bioLinkSchema, { t: '', u: '' });
  const move = (i: number, by: -1 | 1) => {
    const ids = links.map((l) => l.id);
    const j = i + by;
    [ids[i], ids[j]] = [ids[j]!, ids[i]!];
    void ws.run(() => client.orderBioLinks({ body: { ids } })).catch(() => undefined);
  };
  return (
    <div className="ed">
      <div className="stack">
        <section className="card">
          <h2>Links for your bio</h2>
          <p className="sm mut">
            Use your Grovyn profile as your link in bio. Add your shop, YouTube, booking form or WhatsApp. Turn a link
            off to hide it without deleting it.
          </p>
          {links.length ? (
            <ul className="list">
              {links.map((l, i) => (
                <li key={l.id}>
                  <div className="grow">
                    <b className="sm">{l.title}</b>
                    <div className="xs mut" style={{ wordBreak: 'break-all' }}>
                      {l.url}
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    className="tog"
                    aria-label={'Show ' + l.title + ' on my profile'}
                    checked={l.enabled}
                    onChange={(e) => {
                      const on = e.target.checked;
                      void ws
                        .run(() => client.updateBioLink({ id: l.id, body: { enabled: on } }))
                        .then(() => ws.toast(on ? 'Shown on your profile.' : 'Hidden from your profile.'))
                        .catch(() => undefined);
                    }}
                  />
                  <button
                    className="btn sm gh"
                    type="button"
                    aria-label="Move up"
                    disabled={i === 0}
                    onClick={() => move(i, -1)}
                  >
                    <Icon name="up" size={14} />
                  </button>
                  <button
                    className="btn sm gh"
                    type="button"
                    aria-label="Move down"
                    disabled={i === links.length - 1}
                    onClick={() => move(i, 1)}
                  >
                    <Icon name="down" size={14} />
                  </button>
                  <button
                    className="btn sm gh"
                    type="button"
                    aria-label={'Delete ' + l.title}
                    onClick={() =>
                      ws.openModal(
                        <ConfirmModal
                          message="Delete this link?"
                          onConfirm={async () => {
                            await ws.run(() => client.deleteBioLink({ id: l.id }));
                          }}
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
            <Empty
              title={q.isPending ? 'Loading…' : 'No links yet.'}
              sub="Add the links you would usually put in Linktree."
            />
          )}
          {links.length < MAX_BIO_LINKS ? (
            <form
              className="mt"
              noValidate
              onSubmit={f.handleSubmit(
                async (v) => {
                  await ws
                    .run(() => client.createBioLink({ body: { title: v.t.trim(), url: v.u.trim() } }))
                    .then(() => {
                      ws.toast('Link added.');
                      f.reset();
                    })
                    .catch(() => undefined);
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
        <SocialsCard />
      </div>
      <div>
        <div className="row btw" style={{ marginBottom: 10 }}>
          <b className="sm">How it looks</b>
        </div>
        <Preview device="m" />
      </div>
    </div>
  );
}

function VisibilityTab() {
  const ws = useWs();
  const p = ws.profile;
  const trust = useApi(keys.of('getTrustSummary'), () => client.getTrustSummary({}));
  const t = trust.data;
  const keysList = Object.keys(VISIBILITY_KEY_LABELS) as (keyof typeof VISIBILITY_KEY_LABELS)[];
  return (
    <div className="g2">
      <div className="stack">
        <section className="card">
          <h2>What others can see and do</h2>
          {keysList.map((k) => (
            <div className="sw" key={k}>
              <span className="sm">{VISIBILITY_KEY_LABELS[k]}</span>
              <input
                type="checkbox"
                aria-label={VISIBILITY_KEY_LABELS[k]}
                checked={p.visibility[k]}
                onChange={(e) => {
                  const value = e.target.checked;
                  void ws
                    .run(() => client.updateMyProfile({ body: { version: p.version, visibility: { [k]: value } } }))
                    .then(() => ws.toast('Saved.'))
                    .catch(() => undefined);
                }}
              />
            </div>
          ))}
          <p className="xs mut mt">
            Your email, phone, PAN, bank details, invoices, deals and brand contacts are never public.
          </p>
        </section>
        <UnpublishCard />
      </div>
      <section className="card">
        <h2>What Grovyn has checked</h2>
        <div className="vrow">
          <Icon name="check" />
          <div className="grow">
            <b className="sm">Email confirmed</b>
            <div className="xs mut">{t?.emailConfirmedAt ? fmtDayLong(at(t.emailConfirmedAt)) : 'Not yet'}</div>
          </div>
          {t?.emailConfirmedAt ? <Badge text="Done" tone="ok" /> : <Badge text="To do" tone="dash" />}
        </div>
        <div className="vrow">
          <Icon name="eye" />
          <div className="grow">
            <b className="sm">Profile reviewed before publishing</b>
            <div className="xs mut">
              {t?.reviewedAt
                ? fmtDayLong(at(t.reviewedAt)) +
                  '. A person checked your profile follows the guidelines. A review is not an endorsement.'
                : 'Not reviewed yet.'}
            </div>
          </div>
          {p.status === 'PUBLISHED' ? <Badge text="Published" tone="ok" /> : <Badge text="Not public" tone="dash" />}
        </div>
        {(t?.socials ?? []).map((s) => (
          <div className="vrow" key={s.url}>
            <Icon name="link" />
            <div className="grow">
              <b className="sm">{s.platform}</b>
              <div className="xs mut" style={{ wordBreak: 'break-all' }}>
                {s.ownership === 'OWNERSHIP_CHECKED'
                  ? 'The Grovyn team checked you control this account' +
                    (s.checkedAt ? ' on ' + fmtDayLong(at(s.checkedAt)) : '') +
                    '.'
                  : 'Added by you. Shown publicly as "added by creator".'}
              </div>
            </div>
            {s.ownership === 'OWNERSHIP_CHECKED' ? (
              <Badge text="Ownership checked" tone="ok" />
            ) : (
              <Badge text="Added by creator" tone="dash" />
            )}
          </div>
        ))}
        <p className="xs mut mt">Grovyn does not check follower counts.</p>
      </section>
    </div>
  );
}

function ServicesTab() {
  const ws = useWs();
  const p = ws.profile;
  const q = useApi(keys.of('listServices'), () => client.listServices({}));
  const services = q.data?.items ?? [];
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
          checked={p.showRates}
          onChange={(e) => {
            const on = e.target.checked;
            void ws
              .run(() => client.updateMyProfile({ body: { version: p.version, showRates: on } }))
              .then(() => ws.toast(on ? 'Starting prices are now public.' : 'Rates are private.'))
              .catch(() => undefined);
          }}
        />
      </div>
      {services.length ? (
        <ul className="list mt">
          {services.map((s) => (
            <li key={s.id}>
              <div className="grow">
                <b className="sm">{s.name}</b>
                <div className="xs mut">{s.description}</div>
              </div>
              {s.rateMinPaise != null ? <b>from {money(s.rateMinPaise)}</b> : null}
              <button className="btn sm gh" type="button" onClick={() => ws.openModal(<ServiceEditModal x={s} />)}>
                Edit
              </button>
              <button
                className="btn sm gh"
                type="button"
                aria-label={'Remove ' + s.name}
                onClick={() => void ws.run(() => client.deleteService({ id: s.id })).catch(() => undefined)}
              >
                <Icon name="trash" size={14} />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="sm mut mt">{q.isPending ? 'Loading…' : 'No services yet. Add what brands can book you for.'}</p>
      )}
      <form
        className="mt"
        noValidate
        onSubmit={f.handleSubmit(
          async (v) => {
            await ws
              .run(() =>
                client.createService({
                  body: {
                    name: v.n.trim(),
                    description: orNull(v.d),
                    rateMinPaise: paiseOf(v.from),
                    rateVisibility: 'PUBLIC_RANGE',
                  },
                })
              )
              .then(() => f.reset())
              .catch(() => undefined);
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
        <p className="xs mut">Starting prices are public only when the switch above is on.</p>
        <div className="row mt">
          <button className="btn" type="submit">
            Add service
          </button>
        </div>
      </form>
    </section>
  );
}

/** The latest audience snapshot (they are kept as history; the newest is shown). */
export function useLatestAudience() {
  const q = useApi(keys.of('listAudienceSnapshots'), () => client.listAudienceSnapshots({}));
  const latest = (q.data?.items ?? []).slice().sort((a, b) => b.asOf.localeCompare(a.asOf))[0] ?? null;
  return { ...q, latest };
}

function AudienceTab() {
  const a = useLatestAudience();
  if (a.isPending) return <p className="sm mut">Loading…</p>;
  return <AudienceForm key={a.latest?.id ?? 'none'} latest={a.latest} />;
}

/** "Label: value" lines as rows; anything else is ignored. */
function audienceRows(text: string) {
  return text
    .split('\n')
    .map((line) => line.split(':'))
    .filter((x) => x.length >= 2 && x[0]!.trim())
    .map(([label, ...rest]) => ({ label: label!.trim(), value: rest.join(':').trim() }))
    .filter((r) => r.value);
}

function AudienceForm({ latest }: { latest: ReturnType<typeof useLatestAudience>['latest'] }) {
  const ws = useWs();
  const f = useLegacyForm(audienceSchema, {
    rows: (latest?.rows ?? []).map((r) => r.label + ': ' + r.value).join('\n'),
    src: latest?.sourceNote ?? '',
    at: latest?.asOf ?? isoDate(ws.now),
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
          const rows = audienceRows(v.rows);
          if (!rows.length) return ws.toast('Add at least one line, like "Followers: 5,200".', true);
          await ws
            .run(() => client.createAudienceSnapshot({ body: { rows, sourceNote: orNull(v.src), asOf: v.at } }))
            .then(() => ws.toast('Saved.'))
            .catch(() => undefined);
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
          {latest ? (
            <>
              <button
                className="btn"
                type="button"
                onClick={f.handleSubmit(async (v) => {
                  const rows = audienceRows(v.rows);
                  if (!rows.length) return ws.toast('Add at least one line, like "Followers: 5,200".', true);
                  await ws
                    .run(() =>
                      client.updateAudienceSnapshot({
                        id: latest.id,
                        body: { rows, sourceNote: orNull(v.src), asOf: v.at },
                      })
                    )
                    .then(() => ws.toast('Corrected.'))
                    .catch(() => undefined);
                })}
              >
                Correct the latest entry
              </button>
              <RemoveButton
                label="Delete the latest entry"
                ask="Delete the latest audience figures?"
                done="Figures deleted."
                write={() => client.deleteAudienceSnapshot({ id: latest.id })}
              />
            </>
          ) : null}
        </div>
      </form>
    </section>
  );
}
