// Public creator directory, profile and shortlist, ported from legacy/directory.html (P0.5).
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { NotConnectedError } from '@grovyn/api-client';
import {
  BUDGET_RANGES,
  CATEGORIES,
  COLLAB_REQUEST_BUDGETS,
  COLLAB_REQUEST_TYPES,
  collabRequestSchema,
  CONSENT_VERSION,
  CREATOR_CATEGORY_NOT_SURE,
  directoryEnquirySchema,
  fmtDayLong,
  INDUSTRIES,
  num,
  PUBLIC_PROFILE_BASE,
  PUBLIC_REPORT_REASONS,
  stripPhone,
  TIMELINES,
} from '@grovyn/contracts';
import { Badge, Icon, useStyleSheet } from '@grovyn/ui';
import css from '../styles/directory.css?inline';
import { api, BOOT_TIME, DEMO_MODE } from '../config';
import type { DirectorySource, PublicCreator } from './types';

const inr = (n: number | string) => '₹' + Math.round(Number(n)).toLocaleString('en-IN');
const uniq = <T,>(a: T[]) => Array.from(new Set(a)).sort();
const FIELDS: [string, string, (c: PublicCreator) => string[]][] = [
  ['cat', 'Category', (c) => [c.cat]],
  ['sub', 'Subcategory', (c) => c.sub],
  ['country', 'Country', (c) => [c.country]],
  ['state', 'State', (c) => [c.state]],
  ['district', 'District', (c) => [c.district]],
  ['city', 'City', (c) => [c.city]],
  ['lang', 'Language', (c) => c.langs],
  ['plat', 'Platform', (c) => c.plat],
  ['format', 'Content format', (c) => c.formats],
  ['type', 'Collaboration type', (c) => c.types],
  ['avail', 'Availability', (c) => [c.avail]],
];
const PAGE = 9;
const SHORTLIST_KEY = 'grovyn_shortlist';
const NOT_SENT = "This needs the Grovyn API, which isn't connected yet. Nothing was sent.";

function readShortlist(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(SHORTLIST_KEY) || '[]');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function useDirectorySource(): DirectorySource | null | undefined {
  const [s, setS] = useState<DirectorySource | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    // import.meta.env.DEV is inlined here (not only in config.ts) so the bundler drops the demo chunk in builds.
    if (import.meta.env.DEV && DEMO_MODE)
      void import('../demo/directorySample').then((m) => {
        if (alive) setS({ demo: true, list: () => Promise.resolve(m.makeDirectorySample(BOOT_TIME)) });
      });
    else setS(null);
    return () => {
      alive = false;
    };
  }, []);
  return s;
}

type Viewer = 'visitor' | 'creator';
interface Dir {
  creators: PublicCreator[];
  as: Viewer;
  shortlist: string[];
  toggleShortlist: (slug: string) => void;
  clearShortlist: () => void;
  saved: string[];
  toggleSaved: (slug: string) => void;
  requested: string[];
  toast: (m: string) => void;
  openModal: (n: ReactNode) => void;
  closeModal: () => void;
}

export function DirectoryApp({ page }: { page: 'list' | 'profile' | 'shortlist' }) {
  useStyleSheet('directory', css);
  const source = useDirectorySource();
  const [creators, setCreators] = useState<PublicCreator[] | null>(null);
  const [as, setAs] = useState<Viewer>('visitor');
  const [shortlist, setShortlist] = useState<string[]>(readShortlist);
  const [saved, setSaved] = useState<string[]>([]);
  const [modal, setModal] = useState<ReactNode>(null);
  const dlg = useRef<HTMLDialogElement>(null);
  const toastTimer = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (source) void source.list().then(setCreators);
  }, [source]);
  useEffect(() => {
    const d = dlg.current;
    if (!d) return;
    if (modal && !d.open) d.showModal();
    if (!modal && d.open) d.close();
  }, [modal]);
  const toast = useCallback((m: string) => {
    const t = document.getElementById('toast');
    if (!t) return;
    t.textContent = m;
    t.classList.add('on');
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => t.classList.remove('on'), 2800);
  }, []);
  const persist = (l: string[]) => {
    try {
      localStorage.setItem(SHORTLIST_KEY, JSON.stringify(l));
    } catch {
      /* storage unavailable */
    }
  };
  const ctx: Dir = {
    creators: creators ?? [],
    as,
    shortlist,
    toggleShortlist: (s) => {
      const had = shortlist.includes(s);
      const l = had ? shortlist.filter((x) => x !== s) : [...shortlist, s];
      setShortlist(l);
      persist(l);
      toast(had ? 'Removed from shortlist.' : 'Added to your shortlist.');
    },
    clearShortlist: () => {
      setShortlist([]);
      persist([]);
    },
    saved,
    toggleSaved: (s) => {
      // Saving to My network needs the API; in the demo this list lives in memory on this page only.
      const had = saved.includes(s);
      setSaved(had ? saved.filter((x) => x !== s) : [...saved, s]);
      toast(had ? 'Removed from saved.' : 'Saved to My network in your workspace.');
    },
    requested: [],
    toast,
    openModal: setModal,
    closeModal: () => setModal(null),
  };
  let body: ReactNode = null;
  if (source === null)
    body = (
      <div className="empty">
        <b>The creator directory isn&apos;t connected yet.</b>
        <p className="sm mut">Profiles appear here once the Grovyn API is live and creators publish their profiles.</p>
      </div>
    );
  else if (creators)
    body =
      page === 'profile' ? (
        <ProfilePage d={ctx} />
      ) : page === 'shortlist' ? (
        <ShortlistPage d={ctx} />
      ) : (
        <ListPage d={ctx} />
      );
  return (
    <>
      {source?.demo ? (
        <div className="proto" role="note">
          <b>Design prototype.</b> These creators are sample profiles, not real people. Enquiries and requests are not
          sent. ·{' '}
          <Link to="/app" style={{ color: 'var(--lime)', fontWeight: 700, textDecoration: 'underline' }}>
            ← Back to creator workspace
          </Link>
        </div>
      ) : null}
      <header className="hdr">
        <div className="in-w">
          <Link className="logo" to="/creators">
            GROVYN<span>✱</span>
            <small>Creators</small>
          </Link>
          <span className="grow" />
          {source?.demo ? (
            <>
              <label className="xs mut only-d" htmlFor="as">
                Viewing as
              </label>
              <select
                className="in"
                id="as"
                style={{ width: 'auto', padding: '6px 10px', fontSize: '.84rem' }}
                aria-label="Prototype: view as"
                value={as}
                onChange={(e) => {
                  setAs(e.target.value as Viewer);
                  toast(
                    e.target.value === 'creator' ? 'Viewing as a signed-in creator.' : 'Viewing as a brand or visitor.'
                  );
                }}
              >
                <option value="visitor">A brand or visitor</option>
                <option value="creator">A signed-in creator</option>
              </select>
            </>
          ) : null}
          <a className="btn pri only-d" href="/?apply=1">
            Join as a creator
          </a>
        </div>
      </header>
      <main className="wrap" id="app" tabIndex={-1}>
        {body}
      </main>
      <footer>
        Grovyn Creator Network · Starting in Chhattisgarh, open to creators everywhere · Not a government initiative
        <br />
        <a href="/privacy">Privacy</a>
        <a href="/terms">Terms</a>
        <a href="/guidelines/creators">Creator guidelines</a>
        <a href="/guidelines/brands">Brand guidelines</a>
      </footer>
      <div className="tray" id="tray">
        {as === 'visitor' && shortlist.length ? (
          <Link className="btn pri" to="/creators/shortlist">
            ★ Shortlist ({shortlist.length})
          </Link>
        ) : null}
      </div>
      <dialog id="modal" ref={dlg} onClose={() => setModal(null)}>
        {modal}
      </dialog>
      <div id="toast" role="status" aria-live="polite" />
    </>
  );
}

function Card({ c, d }: { c: PublicCreator; d: Dir }) {
  const top = c.work[0];
  const saved = d.shortlist.includes(c.slug) || d.saved.includes(c.slug);
  return (
    <article className="cc">
      <Link
        to={'/creators/' + c.slug}
        style={{ textDecoration: 'none', color: 'inherit', display: 'flex', flexDirection: 'column', flex: 1 }}
        aria-label={c.name + ', ' + c.cat + ', ' + c.city}
      >
        <div className="th" style={{ backgroundColor: c.c }}>
          {c.featured ? (
            <span className="feat">
              <Badge text="Featured by Grovyn" tone="lm" />
            </span>
          ) : null}
          {top ? <span className="t">{top.t}</span> : null}
        </div>
        <div className="b">
          <div className="av">{c.ini}</div>
          <h3>{c.name}</h3>
          <p className="xs mut" style={{ margin: 0 }}>
            {c.cat} · {c.city}
            {c.country !== 'India' ? ', ' + c.country : c.state !== 'Chhattisgarh' ? ', ' + c.state : ''}
          </p>
          <p className="sm" style={{ margin: 0 }}>
            {c.headline}
          </p>
          <div className="row">
            {c.plat.map((p) => (
              <Badge key={p} text={p} />
            ))}
            {c.avail === 'Open' ? (
              <Badge text="Open to work" tone="ok" />
            ) : c.avail === 'Limited' ? (
              <Badge text="Limited availability" />
            ) : null}
            {c.rate ? <Badge text={'From ' + inr(c.rate)} /> : null}
          </div>
        </div>
      </Link>
      <div className="row" style={{ padding: '0 14px 14px' }}>
        <button
          className="btn sm"
          type="button"
          aria-pressed={saved}
          onClick={() => (d.as === 'creator' ? d.toggleSaved(c.slug) : d.toggleShortlist(c.slug))}
        >
          {saved
            ? '★ ' + (d.as === 'creator' ? 'Saved' : 'Shortlisted')
            : '☆ ' + (d.as === 'creator' ? 'Save' : 'Shortlist')}
        </button>
        <Link className="btn sm gh" to={'/creators/' + c.slug}>
          View profile
        </Link>
      </div>
    </article>
  );
}

function useFilters() {
  const [sp, setSp] = useSearchParams();
  const f: Record<string, string[]> = {};
  FIELDS.forEach(([k]) => {
    const v = sp.get(k);
    if (v) f[k] = v.split('|');
  });
  const st = {
    q: sp.get('q') || '',
    f,
    rmin: sp.get('rmin') || '',
    rmax: sp.get('rmax') || '',
    sort: sp.get('sort') || 'new',
  };
  const write = (n: typeof st) => {
    const p = new URLSearchParams();
    if (n.q) p.set('q', n.q);
    Object.keys(n.f).forEach((k) => {
      if (n.f[k] && n.f[k]!.length) p.set(k, n.f[k]!.join('|'));
    });
    if (n.rmin) p.set('rmin', n.rmin);
    if (n.rmax) p.set('rmax', n.rmax);
    if (n.sort !== 'new') p.set('sort', n.sort);
    setSp(p, { replace: true });
  };
  return { st, write };
}

function ListPage({ d }: { d: Dir }) {
  const { st, write } = useFilters();
  const [shown, setShown] = useState(PAGE);
  const [qInput, setQInput] = useState(st.q);
  const [sugOpen, setSugOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const all = d.creators;
  const debounce = useRef<number | undefined>(undefined);
  useEffect(() => {
    document.title = 'Find creators · Grovyn Creator Network';
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFiltersOpen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
  const set = (patch: Partial<typeof st>) => {
    write({ ...st, ...patch });
    setShown(PAGE);
  };
  const toggleIn = (k: string, v: string) => {
    const arr = st.f[k] || [];
    set({ f: { ...st.f, [k]: arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v] } });
  };
  const results = useMemo(() => {
    const q = st.q.trim().toLowerCase();
    let l = all.slice();
    if (q)
      l = l.filter((c) =>
        (c.name + ' ' + c.handle + ' ' + c.headline + ' ' + c.cat + ' ' + c.sub.join(' ') + ' ' + c.city)
          .toLowerCase()
          .includes(q)
      );
    FIELDS.forEach(([k, , get]) => {
      const sel = st.f[k];
      if (sel && sel.length) l = l.filter((c) => get(c).some((v) => sel.includes(v)));
    });
    if (st.rmin || st.rmax)
      l = l.filter(
        (c) => c.rate != null && (!st.rmin || c.rate >= Number(st.rmin)) && (!st.rmax || c.rate <= Number(st.rmax))
      );
    if (st.sort === 'name') l.sort((a, b) => a.name.localeCompare(b.name));
    else if (st.sort === 'updated') l.sort((a, b) => b.updated.getTime() - a.updated.getTime());
    else l.sort((a, b) => b.joined.getTime() - a.joined.getTime());
    return l;
  }, [all, st.q, st.f, st.rmin, st.rmax, st.sort]);
  const activeCount =
    Object.keys(st.f).reduce((a, k) => a + (st.f[k] ? st.f[k]!.length : 0), 0) +
    (st.rmin || st.rmax ? 1 : 0) +
    (st.q ? 1 : 0);
  const catCounts = uniq(all.map((c) => c.cat))
    .map((cat) => [cat, all.filter((c) => c.cat === cat).length] as const)
    .sort((a, b) => b[1] - a[1]);
  const cities = uniq(all.filter((c) => c.state === 'Chhattisgarh').map((c) => c.city));
  const pristine = activeCount === 0;
  const visible = results.slice(0, shown);
  const sq = qInput.trim().toLowerCase();
  const sugg: [string, string, string, string?][] =
    sq.length >= 2
      ? [
          ...uniq(all.map((c) => c.cat))
            .filter((c) => c.toLowerCase().includes(sq))
            .map((c) => ['Category', c, 'cat'] as [string, string, string]),
          ...uniq(all.map((c) => c.city))
            .filter((c) => c.toLowerCase().includes(sq))
            .map((c) => ['City', c, 'city'] as [string, string, string]),
          ...all
            .filter((c) => (c.name + ' ' + c.handle).toLowerCase().includes(sq))
            .slice(0, 5)
            .map((c) => ['Creator', c.name + ' · ' + c.handle, 'slug', c.slug] as [string, string, string, string]),
        ].slice(0, 8)
      : [];
  const navigate = useNavigate();
  const chips: [string, string | null, string][] = [];
  if (st.q) chips.push(['q', null, '"' + st.q + '"']);
  Object.keys(st.f).forEach((k) => (st.f[k] || []).forEach((v) => chips.push([k, v, v])));
  if (st.rmin || st.rmax)
    chips.push(['rate', null, 'Rate ' + (st.rmin ? inr(st.rmin) : '₹0') + ' to ' + (st.rmax ? inr(st.rmax) : 'any')]);
  const reset = () => {
    setQInput('');
    set({ q: '', f: {}, rmin: '', rmax: '' });
  };
  return (
    <>
      <section className="hero">
        <p className="sm mut" style={{ fontWeight: 700, letterSpacing: '.06em', margin: 0 }}>
          GROVYN CREATOR NETWORK
        </p>
        <h1>Find creators across Chhattisgarh and beyond.</h1>
        <p>
          Food, travel, film, photography, music, art and more. Browse their best work, then send an enquiry or a
          collaboration request.
        </p>
        <div className="sbox" role="search">
          <Icon name="search" size={18} />
          <input
            className="in"
            id="q"
            type="search"
            placeholder="Search by name, handle, niche or city"
            value={qInput}
            aria-label="Search creators"
            autoComplete="off"
            aria-autocomplete="list"
            aria-controls="sugg"
            onChange={(e) => {
              const v = e.target.value;
              setQInput(v);
              setSugOpen(true);
              window.clearTimeout(debounce.current);
              debounce.current = window.setTimeout(() => set({ q: v }), 300);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                window.clearTimeout(debounce.current);
                setSugOpen(false);
                set({ q: qInput });
              }
            }}
            onBlur={() => window.setTimeout(() => setSugOpen(false), 150)}
          />
          <div className="sugg" id="sugg" role="listbox" hidden={!sugOpen || sq.length < 2}>
            {sugg.length ? (
              sugg.map((x, i) => (
                <button
                  key={i}
                  type="button"
                  role="option"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    setSugOpen(false);
                    if (x[2] === 'slug') navigate('/creators/' + x[3]);
                    else {
                      setQInput('');
                      set({ q: '', f: { ...st.f, [x[2]]: [x[1]] } });
                    }
                  }}
                >
                  <span className="xs mut" style={{ width: 70 }}>
                    {x[0]}
                  </span>
                  <span className="sm">{x[1]}</span>
                </button>
              ))
            ) : (
              <p className="sm mut" style={{ padding: 8 }}>
                Press Enter to search for &quot;{qInput}&quot;
              </p>
            )}
          </div>
        </div>
        <div className="cats" role="group" aria-label="Categories">
          {catCounts.map(([cat, n]) => (
            <button
              className="cat"
              type="button"
              key={cat}
              aria-pressed={(st.f.cat || []).includes(cat)}
              onClick={() => toggleIn('cat', cat)}
            >
              {cat}
              <b>{n}</b>
            </button>
          ))}
        </div>
        <div className="row" style={{ marginTop: 4 }}>
          <span className="xs mut">
            <Icon name="pin" size={13} />
          </span>
          {cities.map((c) => (
            <button
              className={'btn sm' + ((st.f.city || []).includes(c) ? ' pri' : '')}
              type="button"
              key={c}
              onClick={() => toggleIn('city', c)}
            >
              {c}
            </button>
          ))}
        </div>
      </section>
      {pristine ? (
        <>
          <h4>Featured by the Grovyn team</h4>
          <div className="row-h">
            {all
              .filter((c) => c.featured)
              .map((c) => (
                <Card key={c.slug} c={c} d={d} />
              ))}
          </div>
          <h4>Open to collaborations</h4>
          <div className="row-h">
            {all
              .filter((c) => c.avail === 'Open' && c.types.includes('Creator collaborations'))
              .slice(0, 6)
              .map((c) => (
                <Card key={c.slug} c={c} d={d} />
              ))}
          </div>
          <h4>Recently joined</h4>
          <div className="row-h">
            {all
              .slice()
              .sort((a, b) => b.joined.getTime() - a.joined.getTime())
              .slice(0, 6)
              .map((c) => (
                <Card key={c.slug} c={c} d={d} />
              ))}
          </div>
        </>
      ) : null}
      <div className="layout">
        <aside className={'filters' + (filtersOpen ? ' open' : '')} id="filters" aria-label="Filters">
          <div className="row btw">
            <h2 style={{ margin: 0 }}>Filters</h2>
            <button
              className="ib only-m"
              type="button"
              aria-label="Close filters"
              onClick={() => setFiltersOpen(false)}
            >
              <Icon name="x" />
            </button>
          </div>
          {FIELDS.map(([k, label, get]) => (
            <div className="fg" key={k}>
              <span className="t">{label}</span>
              {uniq(all.flatMap(get)).map((v) => (
                <label className="o" key={v}>
                  <input
                    type="checkbox"
                    value={v}
                    checked={(st.f[k] || []).includes(v)}
                    onChange={() => toggleIn(k, v)}
                  />
                  {v} <span className="xs mut">{all.filter((c) => get(c).includes(v)).length}</span>
                </label>
              ))}
            </div>
          ))}
          <RateFilter
            key={st.rmin + '|' + st.rmax}
            rmin={st.rmin}
            rmax={st.rmax}
            onChange={(rmin, rmax) => set({ rmin, rmax })}
          />
          <div className="row mt">
            <button className="btn sm" type="button" onClick={reset}>
              Clear all
            </button>
            <button className="btn sm pri only-m" type="button" onClick={() => setFiltersOpen(false)}>
              Show results
            </button>
          </div>
        </aside>
        <section aria-live="polite">
          <div className="row btw">
            <div className="row">
              <button className="btn sm only-m" type="button" onClick={() => setFiltersOpen(true)}>
                <Icon name="filter" size={14} />
                Filters{activeCount ? ' (' + activeCount + ')' : ''}
              </button>
              <span className="sm">
                <b>{results.length}</b> creator{results.length === 1 ? '' : 's'}
              </span>
            </div>
            <select
              className="in"
              id="sort"
              style={{ width: 'auto', padding: '6px 10px', fontSize: '.84rem' }}
              aria-label="Sort"
              value={st.sort}
              onChange={(e) => write({ ...st, sort: e.target.value })}
            >
              <option value="new">Recently joined</option>
              <option value="updated">Recently updated</option>
              <option value="name">Name A to Z</option>
            </select>
          </div>
          {chips.length ? (
            <div className="chips">
              {chips.map((x, i) => (
                <span className="chip" key={i}>
                  {x[2]}
                  <button
                    type="button"
                    aria-label={'Remove ' + x[2]}
                    onClick={() => {
                      if (x[0] === 'q') {
                        setQInput('');
                        set({ q: '' });
                      } else if (x[0] === 'rate') set({ rmin: '', rmax: '' });
                      else set({ f: { ...st.f, [x[0]]: (st.f[x[0]] || []).filter((v) => v !== x[1]) } });
                    }}
                  >
                    <Icon name="x" size={11} />
                  </button>
                </span>
              ))}
              <button className="btn sm gh" type="button" onClick={reset}>
                Clear all
              </button>
            </div>
          ) : null}
          {visible.length ? (
            <>
              <div className="grid mt">
                {visible.map((c) => (
                  <Card key={c.slug} c={c} d={d} />
                ))}
              </div>
              {results.length > visible.length ? (
                <div className="row mt" style={{ justifyContent: 'center' }}>
                  <button className="btn" type="button" onClick={() => setShown(shown + PAGE)}>
                    Show more ({results.length - visible.length} more)
                  </button>
                </div>
              ) : (
                <p className="xs mut mt" style={{ textAlign: 'center' }}>
                  That is everyone matching your search.
                </p>
              )}
            </>
          ) : (
            <div className="empty mt">
              <b>No creators match these filters yet.</b>
              <p className="sm mut">Try removing a filter. Grovyn is growing city by city, so check back soon.</p>
              <div className="row" style={{ justifyContent: 'center' }}>
                <button className="btn" type="button" onClick={reset}>
                  Clear filters
                </button>
                <a className="btn gh" href="/?apply=1">
                  Know a creator who should be here? Invite them
                </a>
              </div>
            </div>
          )}
          <p className="xs mut mt">
            Creators are ordered by the option you choose, never by follower count. Only approved, published profiles
            appear here.
          </p>
        </section>
      </div>
      <div className="scrim" id="fscrim" hidden={!filtersOpen} onClick={() => setFiltersOpen(false)} />
    </>
  );
}

function RateFilter({
  rmin,
  rmax,
  onChange,
}: {
  rmin: string;
  rmax: string;
  onChange: (a: string, b: string) => void;
}) {
  const [a, setA] = useState(rmin);
  const [b, setB] = useState(rmax);
  return (
    <div className="fg">
      <span className="t">Starting rate (public only)</span>
      <div className="row" style={{ flexWrap: 'nowrap' }}>
        <input
          className="in"
          id="rmin"
          type="number"
          min={0}
          placeholder="Min ₹"
          value={a}
          aria-label="Minimum starting rate"
          onChange={(e) => setA(e.target.value)}
          onBlur={() => a !== rmin && onChange(a, b)}
        />
        <input
          className="in"
          id="rmax"
          type="number"
          min={0}
          placeholder="Max ₹"
          value={b}
          aria-label="Maximum starting rate"
          onChange={(e) => setB(e.target.value)}
          onBlur={() => b !== rmax && onChange(a, b)}
        />
      </div>
      <p className="xs mut" style={{ marginTop: 6 }}>
        Only creators who choose to show their rates appear when this is set.
      </p>
    </div>
  );
}

function ProfilePage({ d }: { d: Dir }) {
  const { slug = '' } = useParams();
  const c = d.creators.find((x) => x.slug === slug);
  useEffect(() => {
    if (!c) return;
    document.title = c.name + ' · ' + c.cat + ' creator in ' + c.city + ' · Grovyn';
    document
      .querySelector('meta[name=description]')
      ?.setAttribute('content', c.headline + '. ' + c.cat + ' creator in ' + c.city + '.');
  }, [c]);
  if (!c)
    return (
      <div className="empty">
        <b>This profile is not available.</b>
        <p className="sm mut">It may have been unpublished or the link is wrong.</p>
        <Link className="btn" to="/creators">
          Browse creators
        </Link>
      </div>
    );
  const isCreator = d.as === 'creator';
  const own = isCreator && c.slug === 'aarohi-cooks';
  const notConnected = () => d.toast(NOT_SENT);
  const actions = own ? (
    <Link className="btn pri" to="/app/profile">
      Edit my profile
    </Link>
  ) : isCreator ? (
    <>
      <button
        className="btn pri"
        type="button"
        onClick={() => d.openModal(<ConnectModal c={c} d={d} onSent={notConnected} />)}
      >
        Connect
      </button>
      {c.types.includes('Creator collaborations') ? (
        <button className="btn" type="button" onClick={() => d.openModal(<CollabRequestModal c={c} d={d} />)}>
          Request a collaboration
        </button>
      ) : null}
      <button className="btn" type="button" onClick={() => d.toggleSaved(c.slug)}>
        {d.saved.includes(c.slug) ? '★ Saved' : '☆ Save'}
      </button>
    </>
  ) : (
    <>
      <button className="btn pri" type="button" onClick={() => d.openModal(<EnquiryModal slugs={[c.slug]} d={d} />)}>
        Send an enquiry
      </button>
      <button className="btn" type="button" onClick={() => d.toggleShortlist(c.slug)}>
        {d.shortlist.includes(c.slug) ? '★ Shortlisted' : '☆ Add to shortlist'}
      </button>
    </>
  );
  return (
    <>
      <p>
        <Link className="btn sm gh" to="/creators">
          <Icon name="back" size={14} />
          All creators
        </Link>
      </p>
      <div className="prof-cv" style={{ backgroundColor: c.c }} />
      <div className="prof-h">
        <div className="av">{c.ini}</div>
        <div className="grow" style={{ paddingBottom: 6 }}>
          <h1 className="prof-n">{c.name}</h1>
          <p className="mut" style={{ margin: '2px 0 0' }}>
            {c.handle} · {c.cat}
            {c.sub.length ? ' · ' + c.sub.join(', ') : ''}
          </p>
        </div>
      </div>
      <div className="actbar">
        {actions}
        <button className="btn gh" type="button" onClick={() => d.openModal(<ShareModal c={c} d={d} />)}>
          <Icon name="share" size={15} />
          Share
        </button>
      </div>
      <div className="pgrid mt">
        <div>
          <p style={{ fontSize: '1.1rem' }}>
            <b>{c.headline}</b>
          </p>
          <div className="row">
            <Badge text={c.city + ', ' + c.state + (c.country !== 'India' ? ', ' + c.country : '')} />
            {c.langs.map((x) => (
              <Badge key={x} text={x} />
            ))}
            {c.avail === 'Open' ? (
              <Badge text="Open to work" tone="ok" />
            ) : (
              <Badge text={c.avail === 'Limited' ? 'Limited availability' : 'Not available right now'} tone="dash" />
            )}
          </div>
          <h4>Best work</h4>
          {c.work.length ? (
            <>
              <div className="work">
                {c.work.map((w) => (
                  <div className="wk" key={w.t}>
                    <div className="tile" style={{ backgroundColor: c.c }}>
                      <span className="k">
                        <Badge text={w.k} />
                      </span>
                    </div>
                    <div className="b">
                      <b className="sm">{w.t}</b>
                      {w.v ? (
                        <p className="xs mut" style={{ margin: '4px 0 0' }}>
                          {num(w.v)} views · self-reported, {fmtDayLong(w.at!)}
                        </p>
                      ) : (
                        <p className="xs mut" style={{ margin: '4px 0 0' }}>
                          No figures shared
                        </p>
                      )}
                      <a className="xs" href="https://instagram.com" target="_blank" rel="noopener noreferrer">
                        Open on {w.k === 'YouTube' ? 'YouTube' : 'Instagram'}{' '}
                        <Icon name="ext" size={11} style={{ display: 'inline' }} />
                      </a>
                    </div>
                  </div>
                ))}
              </div>
              <p className="xs mut mt">
                Where a platform allows embeds, the post plays here. Otherwise you see a preview and a link.
              </p>
            </>
          ) : (
            <p className="sm mut">This creator has not added work yet.</p>
          )}
          {c.past.length && c.showPast ? (
            <>
              <h4>Previous collaborations</h4>
              <ul className="trust">
                {c.past.map((p) => (
                  <li key={p.b}>
                    <b>{p.b}</b> · {p.w}
                  </li>
                ))}
              </ul>
              <p className="xs mut">Listed by the creator with their permission.</p>
            </>
          ) : null}
          <h4>About</h4>
          <p>{c.about}</p>
        </div>
        <aside className="stack" style={{ display: 'grid', gap: 16, alignContent: 'start' }}>
          <div className="box">
            <h2>Working with {c.name.split(' ')[0]}</h2>
            <dl className="kv">
              <dt>Formats</dt>
              <dd>{c.formats.join(', ')}</dd>
              <dt>Open to</dt>
              <dd>{c.types.join(', ')}</dd>
              <dt>Platforms</dt>
              <dd>{c.plat.join(', ')}</dd>
              <dt>Starting rate</dt>
              <dd>{c.rate ? 'From ' + inr(c.rate) : 'On request'}</dd>
            </dl>
            {!isCreator ? (
              <>
                <button
                  className="btn pri mt"
                  type="button"
                  style={{ width: '100%' }}
                  onClick={() => d.openModal(<EnquiryModal slugs={[c.slug]} d={d} />)}
                >
                  Send an enquiry
                </button>
                <p className="xs mut mt">
                  Your enquiry goes to the Grovyn team first, then to the creator. Contact details stay private.
                </p>
              </>
            ) : null}
          </div>
          <div className="box">
            <h2>About this profile</h2>
            <ul className="trust">
              <li>
                <Icon name="check" size={15} />
                {/* Q19: legacy said "This is not an endorsement or a verified badge." */}
                <span>
                  Profile reviewed by the Grovyn team on {fmtDayLong(c.reviewed)}. A review is not an endorsement.
                </span>
              </li>
              <li>
                <Icon name="info" size={15} />
                {/* Q19: legacy said "Grovyn has not verified account ownership." */}
                <span>Social links ({c.plat.join(', ')}) were added by the creator. Ownership not checked.</span>
              </li>
              <li>
                <Icon name="info" size={15} />
                <span>Views and other figures are self-reported by the creator, with the date they were recorded.</span>
              </li>
              <li>
                <Icon name="info" size={15} />
                <span>
                  On Grovyn since {fmtDayLong(c.joined)} · last updated {fmtDayLong(c.updated)}.
                </span>
              </li>
            </ul>
            <button className="btn sm gh mt" type="button" onClick={() => d.openModal(<ReportModal d={d} />)}>
              <Icon name="flag" size={13} />
              Report this profile
            </button>
          </div>
        </aside>
      </div>
    </>
  );
}

function ShortlistPage({ d }: { d: Dir }) {
  const l = d.shortlist.map((s) => d.creators.find((c) => c.slug === s)).filter((c): c is PublicCreator => !!c);
  useEffect(() => {
    document.title = 'Your shortlist · Grovyn';
  }, []);
  return (
    <>
      <p>
        <Link className="btn sm gh" to="/creators">
          <Icon name="back" size={14} />
          All creators
        </Link>
      </p>
      <h1>Your shortlist</h1>
      <p className="mut mt">
        Saved on this device. Send one enquiry for everyone here, and the Grovyn team will help you reach them.
      </p>
      {l.length ? (
        <>
          <div className="grid mt">
            {l.map((c) => (
              <Card key={c.slug} c={c} d={d} />
            ))}
          </div>
          <div className="row mt">
            <button
              className="btn pri"
              type="button"
              onClick={() => d.openModal(<EnquiryModal slugs={l.map((c) => c.slug)} d={d} />)}
            >
              Send an enquiry for {l.length} creator{l.length > 1 ? 's' : ''}
            </button>
            <button className="btn gh" type="button" onClick={d.clearShortlist}>
              Clear shortlist
            </button>
          </div>
        </>
      ) : (
        <div className="empty mt">
          <b>Your shortlist is empty.</b>
          <p className="sm mut">Tap &quot;Shortlist&quot; on any creator to save them here.</p>
          <Link className="btn" to="/creators">
            Browse creators
          </Link>
        </div>
      )}
    </>
  );
}

/* ---------------- Modals (legacy openModal markup, DIR L366) ---------------- */
function DModal({
  d,
  title,
  children,
  foot,
  onSubmit,
}: {
  d: Dir;
  title: string;
  children: ReactNode;
  foot: ReactNode;
  onSubmit?: () => void;
}) {
  return (
    <form
      id="mf"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (onSubmit) onSubmit();
        else d.closeModal();
      }}
    >
      <div className="mh">
        <h2>{title}</h2>
        <button type="button" className="ib" aria-label="Close" onClick={d.closeModal}>
          <Icon name="x" />
        </button>
      </div>
      <div className="mb">{children}</div>
      <div className="mf">{foot}</div>
    </form>
  );
}
const Cancel = ({ d }: { d: Dir }) => (
  <button className="btn" type="button" onClick={d.closeModal}>
    Cancel
  </button>
);
const newId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : String(Date.now());

type EnquiryValues = z.input<typeof directoryEnquirySchema>;
function EnquiryModal({ slugs, d }: { slugs: string[]; d: Dir }) {
  const names = slugs
    .map((s) => d.creators.find((c) => c.slug === s))
    .filter(Boolean)
    .map((c) => c!.name);
  const cats = uniq(slugs.map((s) => d.creators.find((c) => c.slug === s)?.cat).filter((x): x is string => !!x));
  const sid = useRef(newId());
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const f = useForm<EnquiryValues>({
    resolver: zodResolver(directoryEnquirySchema) as never,
    defaultValues: {
      name: '',
      company: '',
      email: '',
      phone: '',
      website: '',
      city: '',
      industry: '',
      creatorCategory: cats.length === 1 && (CATEGORIES as readonly string[]).includes(cats[0]!) ? cats[0] : '',
      budget: '',
      timeline: '',
      message: '',
      consent: false as unknown as true,
      website_hp: '',
    },
  });
  const first = Object.values(f.formState.errors)[0]?.message;
  const submit = f.handleSubmit(async (v) => {
    if (busy || v.website_hp) return;
    setBusy(true);
    setErr('');
    try {
      const { status } = await api.request(
        'POST',
        '/public/brand-enquiries',
        {
          submissionId: sid.current,
          name: v.name.trim(),
          company: v.company.trim(),
          email: v.email.trim().toLowerCase(),
          phone: stripPhone(v.phone ?? '') || null,
          website: (v.website ?? '').trim() || null,
          city: v.city.trim(),
          industry: v.industry,
          creatorCategory: v.creatorCategory,
          budget: v.budget,
          timeline: v.timeline,
          message: v.message.trim(),
          creatorSlugs: slugs,
          consentVersion: CONSENT_VERSION,
          website_hp: '',
          source: 'directory',
        },
        { idempotencyKey: sid.current }
      );
      if (status === 200 || status === 201) {
        d.closeModal();
        d.toast('Enquiry received. The Grovyn team will reply to ' + v.email.trim() + '.');
      } else
        setErr(
          status === 429
            ? 'Too many attempts. Please wait a few minutes and try again.'
            : 'Something went wrong on our side. Your details are still here. Please try again.'
        );
    } catch (e) {
      setErr(
        e instanceof NotConnectedError
          ? "This form isn't connected yet, so nothing was sent. Please email contact@grovyn.in instead."
          : "We couldn't reach Grovyn. Check your connection and try again."
      );
    } finally {
      setBusy(false);
    }
  });
  const sel = (id: string, name: keyof EnquiryValues, label: string, list: readonly string[]) => (
    <div>
      <label className="lbl" htmlFor={id}>
        {label}
      </label>
      <select className="in" id={id} {...f.register(name)}>
        <option value="">Choose</option>
        {list.map((x) => (
          <option key={x}>{x}</option>
        ))}
      </select>
    </div>
  );
  return (
    <DModal
      d={d}
      title="Send an enquiry"
      onSubmit={submit}
      foot={
        <>
          <Cancel d={d} />
          <button className="btn pri" type="submit" disabled={busy}>
            {busy ? 'Sending…' : 'Send enquiry'}
          </button>
        </>
      }
    >
      <p className="sm">
        About: <b>{names.join(', ')}</b>
      </p>
      <p className="xs mut">
        The Grovyn team reviews every enquiry and introduces you to the creators. No account needed.
      </p>
      <div className="f2">
        <div>
          <label className="lbl" htmlFor="e1">
            Your name
          </label>
          <input className="in" id="e1" autoComplete="name" {...f.register('name')} />
        </div>
        <div>
          <label className="lbl" htmlFor="e2">
            Business or brand
          </label>
          <input className="in" id="e2" autoComplete="organization" {...f.register('company')} />
        </div>
        <div>
          <label className="lbl" htmlFor="e3">
            Work email
          </label>
          <input className="in" id="e3" type="email" autoComplete="email" {...f.register('email')} />
        </div>
        <div>
          <label className="lbl" htmlFor="e4">
            Phone (optional)
          </label>
          <input className="in" id="e4" inputMode="tel" autoComplete="tel" {...f.register('phone')} />
        </div>
        <div>
          <label className="lbl" htmlFor="e8">
            City
          </label>
          <input className="in" id="e8" autoComplete="address-level2" {...f.register('city')} />
        </div>
        <div>
          <label className="lbl" htmlFor="e9">
            Website or Instagram (optional)
          </label>
          <input className="in" id="e9" placeholder="https:// or @handle" {...f.register('website')} />
        </div>
        {sel('e10', 'industry', 'Your industry', INDUSTRIES)}
        {sel('e11', 'creatorCategory', 'Creators you need', [...CATEGORIES, CREATOR_CATEGORY_NOT_SURE])}
        {sel('e5', 'budget', 'Budget', BUDGET_RANGES)}
        {sel('e6', 'timeline', 'When', TIMELINES)}
      </div>
      <label className="lbl" htmlFor="e7">
        What do you need?
      </label>
      <textarea
        className="in"
        id="e7"
        maxLength={1500}
        placeholder="e.g. 2 Reels showing our new menu, shot in our Raipur outlet."
        {...f.register('message')}
      />
      <div style={{ position: 'absolute', left: -9999 }} aria-hidden="true">
        <input tabIndex={-1} autoComplete="off" {...f.register('website_hp')} />
      </div>
      <label className="row sm mt" style={{ alignItems: 'flex-start', flexWrap: 'nowrap' }}>
        <input type="checkbox" style={{ marginTop: 3 }} {...f.register('consent')} />
        <span>I agree that Grovyn may contact me about this enquiry and share it with the creators named above.</span>
      </label>
      <div id="merr" className="err" role="alert">
        {err || first || ''}
      </div>
    </DModal>
  );
}

function ConnectModal({ c, d, onSent }: { c: PublicCreator; d: Dir; onSent: () => void }) {
  return (
    <DModal
      d={d}
      title={'Connect with ' + c.name}
      onSubmit={() => {
        d.closeModal();
        onSent();
      }}
      foot={
        <>
          <Cancel d={d} />
          <button className="btn pri" type="submit">
            Send request
          </button>
        </>
      }
    >
      <label className="lbl" htmlFor="cn1">
        Add a note (optional)
      </label>
      <textarea className="in" id="cn1" maxLength={200} />
      <p className="xs mut">They can accept or decline. You can send up to 20 requests a day.</p>
    </DModal>
  );
}

function CollabRequestModal({ c, d }: { c: PublicCreator; d: Dir }) {
  const f = useForm({
    resolver: zodResolver(collabRequestSchema) as never,
    defaultValues: {
      type: COLLAB_REQUEST_TYPES[0] as string,
      idea: '',
      when: '',
      budget: COLLAB_REQUEST_BUDGETS[0] as string,
    },
  });
  const first = (Object.values(f.formState.errors)[0] as { message?: string } | undefined)?.message;
  return (
    <DModal
      d={d}
      title={'Collaboration request to ' + c.name}
      onSubmit={f.handleSubmit(() => {
        d.closeModal();
        d.toast(NOT_SENT);
      })}
      foot={
        <>
          <Cancel d={d} />
          <button className="btn pri" type="submit">
            Send request
          </button>
        </>
      }
    >
      <label className="lbl" htmlFor="cr0">
        What kind of collaboration?
      </label>
      <select className="in" id="cr0" {...f.register('type')}>
        {COLLAB_REQUEST_TYPES.map((x) => (
          <option key={x}>{x}</option>
        ))}
      </select>
      <label className="lbl" htmlFor="cr1">
        Your idea
      </label>
      <textarea className="in" id="cr1" maxLength={600} {...f.register('idea')} />
      <label className="lbl" htmlFor="cr2">
        When
      </label>
      <input className="in" id="cr2" {...f.register('when')} />
      <label className="lbl" htmlFor="cr3">
        Budget
      </label>
      <select className="in" id="cr3" {...f.register('budget')}>
        {COLLAB_REQUEST_BUDGETS.map((x) => (
          <option key={x}>{x}</option>
        ))}
      </select>
      <div id="merr" className="err" role="alert">
        {first || ''}
      </div>
    </DModal>
  );
}

function ReportModal({ d }: { d: Dir }) {
  return (
    <DModal
      d={d}
      title="Report this profile"
      onSubmit={() => {
        d.closeModal();
        d.toast(NOT_SENT);
      }}
      foot={
        <>
          <Cancel d={d} />
          <button className="btn pri" type="submit">
            Send report
          </button>
        </>
      }
    >
      <label className="lbl" htmlFor="rp1">
        Reason
      </label>
      <select className="in" id="rp1">
        {PUBLIC_REPORT_REASONS.map((x) => (
          <option key={x}>{x}</option>
        ))}
      </select>
      <label className="lbl" htmlFor="rp2">
        Details (optional)
      </label>
      <textarea className="in" id="rp2" maxLength={2000} />
      <p className="xs mut">The Grovyn team reviews every report.</p>
    </DModal>
  );
}

function ShareModal({ c, d }: { c: PublicCreator; d: Dir }) {
  const url = PUBLIC_PROFILE_BASE + c.slug;
  return (
    <DModal
      d={d}
      title={'Share ' + c.name + "'s profile"}
      foot={
        <button className="btn" type="button" onClick={d.closeModal}>
          Done
        </button>
      }
    >
      <p className="sm">
        <code>{url}</code>
      </p>
      <div className="row">
        <button
          className="btn pri"
          type="button"
          onClick={() => {
            if (navigator.clipboard?.writeText)
              navigator.clipboard.writeText(url).then(
                () => d.toast('Link copied.'),
                () => d.toast('Copy is not available here.')
              );
            else d.toast('Copy is not available here.');
          }}
        >
          <Icon name="copy" size={15} />
          Copy link
        </button>
        <a
          className="btn"
          href={'https://wa.me/?text=' + encodeURIComponent(c.name + ' on Grovyn: ' + url)}
          target="_blank"
          rel="noopener"
        >
          <Icon name="msg" size={15} />
          WhatsApp
        </a>
        {typeof navigator !== 'undefined' && 'share' in navigator ? (
          <button
            className="btn"
            type="button"
            onClick={() => navigator.share({ title: c.name, url }).catch(() => undefined)}
          >
            More
          </button>
        ) : null}
      </div>
      <h4>How the link looks when shared</h4>
      <div className="ogp">
        <div className="im" style={{ backgroundColor: c.c }}>
          <b>{c.name}</b>
        </div>
        <div className="tx">
          <b>
            {c.name} · {c.cat} creator in {c.city}
          </b>
          <br />
          <span className="mut">{c.headline} · creator.grovyn.in</span>
        </div>
      </div>
    </DModal>
  );
}
