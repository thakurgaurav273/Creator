// The media kit as a sheet: the creator's preview and the shared link show exactly the same thing.
import type { PublicMediaKit } from '@grovyn/api-client';
import { fmtDayLong, num } from '@grovyn/contracts';
import { KvRow } from './views/Profile';
import { day, money } from './data/server';

export function KitSheet({ k }: { k: PublicMediaKit }) {
  return (
    <div className="kit" id="kit">
      <div className="row btw">
        <div>
          <p className="xs mut" style={{ fontWeight: 700, letterSpacing: '.12em' }}>
            MEDIA KIT
          </p>
          <h1>{k.profile.displayName}</h1>
          <p>
            {[
              k.profile.category?.label,
              [k.profile.location.city ?? k.profile.location.district?.name, k.profile.location.state?.name]
                .filter(Boolean)
                .join(', '),
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
      </div>
      {k.profile.headline ? (
        <p className="mt" style={{ fontSize: '1.05rem' }}>
          <b>{k.profile.headline}</b>
        </p>
      ) : null}
      {k.sections.about && k.profile.about ? (
        <p style={{ whiteSpace: 'pre-line' }}>{k.profile.about}</p>
      ) : k.sections.about ? (
        <p className="sm mut mt">Add a few lines about you in My profile and they appear here.</p>
      ) : null}
      <div className="g2 mt">
        {k.sections.audience ? (
          <div>
            <h4>Audience</h4>
            {k.profile.audience ? (
              <>
                <dl className="kv">
                  {k.profile.audience.rows.map((r) => (
                    <KvRow key={r.label} k={r.label} v={r.value} />
                  ))}
                </dl>
                <p className="xs mut mt">Self-reported on {fmtDayLong(day(k.profile.audience.asOf))}. Not checked.</p>
              </>
            ) : (
              <p className="sm mut">Not added yet.</p>
            )}
          </div>
        ) : null}
        {k.sections.services ? (
          <div>
            <h4>Services</h4>
            {k.profile.services.length ? (
              <>
                {k.profile.services.map((sv, i) => (
                  <p className="sm" key={i}>
                    <b>{sv.name}</b>
                    {sv.description ? (
                      <>
                        <br />
                        <span className="xs mut">{sv.description}</span>
                      </>
                    ) : null}
                  </p>
                ))}
                <p className="xs mut">
                  {k.profile.publicRateFromPaise
                    ? 'Starting from ' + money(k.profile.publicRateFromPaise) + '.'
                    : 'Rates on request.'}
                </p>
              </>
            ) : (
              <p className="sm mut">Not added yet.</p>
            )}
          </div>
        ) : null}
      </div>
      {k.sections.brandWork && k.profile.pastCollaborations.length ? (
        <>
          <h4>Brand work</h4>
          {k.profile.pastCollaborations.map((c, i) => (
            <p className="sm" key={i}>
              <b>{c.brandName}</b> · {c.title}
            </p>
          ))}
        </>
      ) : null}
      {k.sections.selectedWork && k.profile.work.some((w) => w.isFeatured) ? (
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
              {k.profile.work
                .filter((w) => w.isFeatured)
                .map((w) => (
                  <tr key={w.id}>
                    <td>{w.title}</td>
                    <td>{{ REEL: 'Reel', YOUTUBE: 'YouTube', PHOTO: 'Photo', LINK: 'Link' }[w.kind]}</td>
                    <td>
                      {w.views ? num(w.views.count) + ' views (' + fmtDayLong(day(w.views.recordedOn)) + ')' : 'n/a'}
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
          <p className="xs mut mt">All figures are self-reported by the creator on the dates shown.</p>
        </>
      ) : null}
      <p className="mt">
        <b>Profile and enquiries:</b> {k.profile.url.replace(/^https?:\/\//, '')}
      </p>
      {k.madeWithGrovyn ? (
        <p className="xs mut" style={{ marginTop: 24, borderTop: '1px solid var(--ln)', paddingTop: 10 }}>
          Made with Grovyn · creator.grovyn.in
        </p>
      ) : null}
    </div>
  );
}
