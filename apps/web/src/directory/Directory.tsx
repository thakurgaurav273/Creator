// Public creator directory, profile and shortlist (legacy/directory.html markup and CSS), on the Grovyn API (P8a).
// Everything shown comes from the server: lists, counts, facets and profiles. Nothing is invented on this page.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useInfiniteQuery } from '@tanstack/react-query';
import type {
  BrandEnquirySubmitRequest,
  CreatorCard,
  DirectoryFacets,
  Location,
  PublicProfile,
  ReferenceResponse,
} from '@grovyn/api-client';
import {
  BUDGET_RANGES,
  CATEGORIES,
  COLLAB_BUDGET_LABELS,
  COLLAB_BUDGETS,
  COLLAB_REQUEST_FOOTER,
  COLLAB_REQUEST_KIND_LABELS,
  COLLAB_REQUEST_KINDS,
  collabRequestSchema,
  CONSENT_VERSION,
  CREATOR_CATEGORY_NOT_SURE,
  directoryEnquirySchema,
  fmtDayLong,
  INDUSTRIES,
  num,
  PUBLIC_REPORT_REASON_CODES,
  REPORT_REASON_LABELS,
  stripPhone,
  TIMELINES,
} from '@grovyn/contracts';
import { Badge, Icon, useStyleSheet } from '@grovyn/ui';
import css from '../styles/directory.css?inline';
import { ApiError, client, errorMessage, keys, newKey, useApi } from '../api';
import { Turnstile, turnstileEnabled } from '../shared/Turnstile';

const inr = (n: number | string) => '₹' + Math.round(Number(n)).toLocaleString('en-IN');
const rupees = (paise: number | null) => (paise == null ? null : Math.round(paise / 100));
const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('');
const AVAIL_LABEL = { OPEN: 'Open to work', LIMITED: 'Limited availability', NOT_AVAILABLE: 'Not available right now' };
const KIND_LABEL = { REEL: 'Reel', YOUTUBE: 'YouTube', PHOTO: 'Photo', LINK: 'Link' } as const;
const PLAIN_BG = { backgroundColor: 'var(--sf2, #efe9dc)' };
const imageBg = (url: string) => ({ backgroundImage: `url(${url})`, backgroundSize: 'cover', backgroundPosition: 'center' });
/** "Raipur" for Chhattisgarh, "Pune, Maharashtra" elsewhere in India, "Dubai, United Arab Emirates" abroad. */
function place(l: Location): string {
  const town = l.city ?? l.district?.name ?? '';
  const region =
    l.country && l.country.code !== 'IN'
      ? l.country.name
      : l.state && l.state.gstStateCode !== '22'
        ? l.state.name
        : '';
  return [town, region].filter(Boolean).join(', ');
}
const describe = (c: { category: { label: string } | null; location: Location }) => {
  const where = place(c.location);
  return c.category ? c.category.label + ' creator' + (where ? ' in ' + where : '') : where;
};

/** URL filter keys (legacy names), the facet list for each, and the label shown above it. */
const FIELDS = [
  ['cat', 'categories', 'Category'],
  ['sub', 'subcategories', 'Subcategory'],
  ['country', 'countries', 'Country'],
  ['state', 'states', 'State'],
  ['district', 'districts', 'District'],
  ['city', 'cities', 'City'],
  ['lang', 'languages', 'Language'],
  ['plat', 'platforms', 'Platform'],
  ['format', 'formats', 'Content format'],
  ['type', 'collabTypes', 'Collaboration type'],
  ['avail', 'availability', 'Availability'],
] as const;
type FilterKey = (typeof FIELDS)[number][0];
const PAGE = 9;
const SHORTLIST_KEY = 'grovyn_shortlist';
const COLLAB_TYPE_FOR_CREATORS = 'creator-collaborations';

function readShortlist(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(SHORTLIST_KEY) || '[]');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string' && /^[a-z0-9-]+$/.test(x)) : [];
  } catch {
    return [];
  }
}

/* ---------------- Legacy URL values → API values ---------------- */
// Old links carry labels ("?cat=Food and Culinary|Music", "?state=Chhattisgarh"). The API takes slugs and codes.
const slugOf = (label: string) =>
  label
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
const AVAIL_BY_LABEL: Record<string, string> = { open: 'OPEN', limited: 'LIMITED', 'not available': 'NOT_AVAILABLE' };
function needsReference(k: FilterKey, v: string): boolean {
  if (k === 'country') return !/^[A-Za-z]{2}$/.test(v);
  if (k === 'state') return !/^[0-9]{2}$/.test(v);
  if (k === 'lang') return !/^[a-z]{2,3}$/.test(v);
  return false;
}
function toApiValue(k: FilterKey, v: string, ref: ReferenceResponse | null): string | null {
  const t = v.trim();
  if (!t) return null;
  switch (k) {
    case 'city':
      return t;
    case 'avail':
      return AVAIL_BY_LABEL[t.toLowerCase()] ?? t.toUpperCase();
    case 'country':
      if (/^[A-Za-z]{2}$/.test(t)) return t.toUpperCase();
      return ref?.countries.find((c) => c.name.toLowerCase() === t.toLowerCase())?.code ?? null;
    case 'state':
      if (/^[0-9]{2}$/.test(t)) return t;
      return ref?.states.find((s) => s.name.toLowerCase() === t.toLowerCase())?.gstStateCode ?? null;
    case 'lang':
      if (/^[a-z]{2,3}$/.test(t)) return t;
      return ref?.languages.find((l) => l.label.toLowerCase() === t.toLowerCase())?.code ?? null;
    default:
      return slugOf(t);
  }
}

interface FilterState {
  q: string;
  f: Partial<Record<FilterKey, string[]>>;
  rmin: string;
  rmax: string;
  sort: string;
}
function useFilters() {
  const [sp, setSp] = useSearchParams();
  const st: FilterState = {
    q: sp.get('q') || '',
    f: {},
    rmin: sp.get('rmin') || '',
    rmax: sp.get('rmax') || '',
    sort: sp.get('sort') || '',
  };
  FIELDS.forEach(([k]) => {
    const v = sp.get(k);
    if (v) st.f[k] = v.split('|').filter(Boolean);
  });
  const write = (n: FilterState) => {
    const p = new URLSearchParams();
    if (n.q) p.set('q', n.q);
    FIELDS.forEach(([k]) => {
      const vals = n.f[k];
      if (vals && vals.length) p.set(k, vals.join('|'));
    });
    if (n.rmin) p.set('rmin', n.rmin);
    if (n.rmax) p.set('rmax', n.rmax);
    if (n.sort) p.set('sort', n.sort);
    setSp(p, { replace: true });
  };
  const ready = !FIELDS.some(([k]) => (st.f[k] ?? []).some((v) => toApiValue(k, v, null) !== v));
  // Rewrite label values from old links into API values once, so filters, chips and counts line up.
  const raw = sp.toString();
  useEffect(() => {
    if (ready) return;
    let alive = true;
    const needRef = FIELDS.some(([k]) => (st.f[k] ?? []).some((v) => needsReference(k, v)));
    void (needRef ? client.getPublicReference({}).catch(() => null) : Promise.resolve(null)).then((ref) => {
      if (!alive) return;
      const f: FilterState['f'] = {};
      FIELDS.forEach(([k]) => {
        const vals = (st.f[k] ?? []).map((v) => toApiValue(k, v, ref)).filter((v): v is string => !!v);
        if (vals.length) f[k] = Array.from(new Set(vals));
      });
      write({ ...st, f });
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [raw]);
  return { st, write, ready };
}
function toQuery(st: FilterState) {
  const q: Record<string, string | number> = {};
  if (st.q.trim()) q.q = st.q.trim();
  FIELDS.forEach(([k]) => {
    const vals = st.f[k];
    if (vals && vals.length) q[k] = vals.join('|');
  });
  if (st.rmin !== '' && Number.isFinite(Number(st.rmin))) q.rmin = Math.max(0, Math.round(Number(st.rmin)));
  if (st.rmax !== '' && Number.isFinite(Number(st.rmax))) q.rmax = Math.max(0, Math.round(Number(st.rmax)));
  return q;
}

/* ---------------- Viewer ---------------- */
interface Viewer {
  signedIn: boolean;
  ownSlug: string | null;
}
function useViewer(): Viewer | undefined {
  const session = useApi(keys.session, () => client.getSession({}), { retry: false, staleTime: 60_000 });
  const signedIn = !!session.data?.authenticated;
  const me = useApi(keys.me, () => client.getMe({}), { enabled: signedIn, retry: false, staleTime: 60_000 });
  if (session.isPending) return undefined;
  if (!signedIn) return { signedIn: false, ownSlug: null };
  if (me.isPending) return undefined;
  return { signedIn: true, ownSlug: me.data?.profile?.slug ?? null };
}

/** One card as the list shows it: the public card, the same for every viewer. */
type CardData = CreatorCard;

interface Dir {
  viewer: Viewer;
  shortlist: string[];
  toggleShortlist: (slug: string) => void;
  clearShortlist: () => void;
  /** Saved state the viewer changed on this page, by slug (the server list is the starting point). */
  savedNow: Record<string, { saved: boolean; id: string | null }>;
  /** A signed-in creator's saved creators (slug → creator id), from GET /me/saved. */
  savedIds: Map<string, string>;
  toggleSaved: (slug: string, id: string | null, saved: boolean) => void;
  toast: (m: string) => void;
  openModal: (n: ReactNode) => void;
  closeModal: () => void;
}

export function DirectoryApp({ page }: { page: 'list' | 'profile' | 'shortlist' }) {
  useStyleSheet('directory', css);
  const viewer = useViewer();
  const savedList = useApi(
    keys.of('listSavedCreators', 'directory'),
    async () => {
      const ids = new Map<string, string>();
      let cursor: string | undefined;
      for (let i = 0; i < 20; i++) {
        const p = await client.listSavedCreators({ query: { limit: 50, ...(cursor ? { cursor } : {}) } });
        p.items.forEach((x) => ids.set(x.person.slug, x.person.id));
        if (!p.nextCursor) break;
        cursor = p.nextCursor;
      }
      return ids;
    },
    { enabled: !!viewer?.signedIn, retry: false }
  );
  const [shortlist, setShortlist] = useState<string[]>(readShortlist);
  const [savedNow, setSavedNow] = useState<Dir['savedNow']>({});
  const [modal, setModal] = useState<ReactNode>(null);
  const dlg = useRef<HTMLDialogElement>(null);
  const toastTimer = useRef<number | undefined>(undefined);
  const busySave = useRef(new Set<string>());
  useEffect(() => {
    const d = dlg.current;
    if (!d) return;
    if (modal && !d.open) d.showModal();
    if (!modal && d.open) d.close();
  }, [modal]);
  const toast = (m: string) => {
    const t = document.getElementById('toast');
    if (!t) return;
    t.textContent = m;
    t.classList.add('on');
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => t.classList.remove('on'), 2800);
  };
  const persist = (l: string[]) => {
    try {
      localStorage.setItem(SHORTLIST_KEY, JSON.stringify(l));
    } catch {
      /* storage unavailable: the shortlist lasts for this visit */
    }
  };
  const ctx: Dir | null = viewer
    ? {
        viewer,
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
        savedNow,
        savedIds: savedList.data ?? new Map(),
        toggleSaved: (slug, id, saved) => {
          if (busySave.current.has(slug)) return;
          busySave.current.add(slug);
          const done = () => {
            busySave.current.delete(slug);
          };
          if (saved && id)
            void client
              .unsaveCreator({ id })
              .then(
                () => {
                  setSavedNow((m) => ({ ...m, [slug]: { saved: false, id } }));
                  toast('Removed from saved.');
                },
                (e: unknown) => toast(errorMessage(e))
              )
              .finally(done);
          else
            void client
              .saveCreator({ body: { slug } })
              .then(
                (r) => {
                  setSavedNow((m) => ({ ...m, [slug]: { saved: true, id: r.person.id } }));
                  toast('Saved to My network in your workspace.');
                },
                (e: unknown) => toast(errorMessage(e))
              )
              .finally(done);
        },
        toast,
        openModal: setModal,
        closeModal: () => setModal(null),
      }
    : null;
  const body = !ctx ? (
    <p className="sm mut">Loading…</p>
  ) : page === 'profile' ? (
    <ProfilePage d={ctx} />
  ) : page === 'shortlist' ? (
    <ShortlistPage d={ctx} />
  ) : (
    <ListPage d={ctx} />
  );
  return (
    <>
      <header className="hdr">
        <div className="in-w">
          <Link className="logo" to="/creators">
            GROVYN<span>✱</span>
            <small>Creators</small>
          </Link>
          <span className="grow" />
          {viewer?.signedIn ? (
            <Link className="btn only-d" to="/app/today">
              My workspace
            </Link>
          ) : (
            <a className="btn pri only-d" href="/?apply=1">
              Join as a creator
            </a>
          )}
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
        {viewer && !viewer.signedIn && shortlist.length ? (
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

function Avatar({ name, avatar }: { name: string; avatar: CreatorCard['avatar'] }) {
  return (
    <div className="av" style={avatar ? imageBg(avatar.urls.small) : undefined}>
      {avatar ? null : initials(name)}
    </div>
  );
}

function Card({ c, d }: { c: CardData; d: Dir }) {
  const creator = d.viewer.signedIn;
  const local = d.savedNow[c.slug];
  const saved = creator ? (local ? local.saved : d.savedIds.has(c.slug)) : d.shortlist.includes(c.slug);
  const savedId = local?.id ?? d.savedIds.get(c.slug) ?? null;
  const rate = rupees(c.publicRateFromPaise);
  const own = c.slug === d.viewer.ownSlug;
  return (
    <article className="cc">
      <Link
        to={'/creators/' + c.slug}
        style={{ textDecoration: 'none', color: 'inherit', display: 'flex', flexDirection: 'column', flex: 1 }}
        aria-label={[c.displayName, c.category?.label, place(c.location)].filter(Boolean).join(', ')}
      >
        <div className="th" style={c.cover ? imageBg(c.cover.urls.small) : PLAIN_BG}>
          {c.featured ? (
            <span className="feat">
              <Badge text="Featured by Grovyn" tone="lm" />
            </span>
          ) : null}
          {c.firstWorkTitle ? <span className="t">{c.firstWorkTitle}</span> : null}
        </div>
        <div className="b">
          <Avatar name={c.displayName} avatar={c.avatar} />
          <h3>{c.displayName}</h3>
          <p className="xs mut" style={{ margin: 0 }}>
            {[c.category?.label, place(c.location)].filter(Boolean).join(' · ')}
          </p>
          {c.headline ? (
            <p className="sm" style={{ margin: 0 }}>
              {c.headline}
            </p>
          ) : null}
          <div className="row">
            {c.platforms.map((p) => (
              <Badge key={p} text={p} />
            ))}
            {c.availability === 'OPEN' ? (
              <Badge text="Open to work" tone="ok" />
            ) : c.availability === 'LIMITED' ? (
              <Badge text="Limited availability" />
            ) : null}
            {rate ? <Badge text={'From ' + inr(rate)} /> : null}
          </div>
        </div>
      </Link>
      <div className="row" style={{ padding: '0 14px 14px' }}>
        {own ? null : (
          <button
            className="btn sm"
            type="button"
            aria-pressed={saved}
            onClick={() => (creator ? d.toggleSaved(c.slug, savedId, saved) : d.toggleShortlist(c.slug))}
          >
            {saved ? '★ ' + (creator ? 'Saved' : 'Shortlisted') : '☆ ' + (creator ? 'Save' : 'Shortlist')}
          </button>
        )}
        <Link className="btn sm gh" to={'/creators/' + c.slug}>
          View profile
        </Link>
      </div>
    </article>
  );
}

/**
 * One page of cards. The public directory shows every viewer the same list (a signed-in creator sees themselves
 * too, as visitors do), so the count from the facets and the list always agree.
 */
async function fetchCards(query: Record<string, string | number>, cursor?: string) {
  const p = await client.listCreators({ query: { ...query, ...(cursor ? { cursor } : {}) } as never });
  return { items: p.items, nextCursor: p.nextCursor };
}

function CardRow({ title, d, query }: { title: string; d: Dir; query: Record<string, string | number> }) {
  const r = useApi(keys.of('listCreators', 'row', query), () => fetchCards({ ...query, limit: 6 }));
  const items = r.data?.items ?? [];
  if (!items.length) return null;
  return (
    <>
      <h4>{title}</h4>
      <div className="row-h">
        {items.map((c) => (
          <Card key={c.slug} c={c} d={d} />
        ))}
      </div>
    </>
  );
}

const SUG_KIND = {
  CATEGORY: ['Category', 'cat'],
  DISTRICT: ['District', 'district'],
  CITY: ['City', 'city'],
  CREATOR: ['Creator', null],
} as const;

function ListPage({ d }: { d: Dir }) {
  const { st, write, ready } = useFilters();
  const [qInput, setQInput] = useState(st.q);
  const [sugOpen, setSugOpen] = useState(false);
  const [sq, setSq] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const debounce = useRef<number | undefined>(undefined);
  const sugDebounce = useRef<number | undefined>(undefined);
  const navigate = useNavigate();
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
  const query = toQuery(st);
  const qKey = JSON.stringify(query);
  const sort = st.sort || (st.q ? 'relevance' : 'new');
  const list = useInfiniteQuery({
    queryKey: ['listCreators', qKey, st.sort],
    enabled: ready,
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      fetchCards({ ...query, ...(st.sort ? { sort: st.sort } : {}), limit: PAGE }, pageParam),
    getNextPageParam: (p) => p.nextCursor ?? undefined,
  });
  const facets = useApi(
    keys.of('getDirectoryFacets', qKey),
    () => client.getDirectoryFacets({ query: query as never }),
    { enabled: ready, placeholderData: (prev) => prev }
  );
  const sugg = useApi(keys.of('suggestSearch', sq), () => client.suggestSearch({ query: { q: sq } }), {
    enabled: sq.length >= 2,
    staleTime: 60_000,
  });
  const set = (patch: Partial<FilterState>) => write({ ...st, ...patch });
  const toggleIn = (k: FilterKey, v: string) => {
    const arr = st.f[k] || [];
    set({ f: { ...st.f, [k]: arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v] } });
  };
  const F: DirectoryFacets | undefined = facets.data;
  const labelOf = (k: FilterKey, v: string) => {
    const fk = FIELDS.find((x) => x[0] === k)![1];
    return F?.[fk].find((o) => o.value === v)?.label ?? v;
  };
  const results = useMemo(() => list.data?.pages.flatMap((p) => p.items) ?? [], [list.data]);
  const total = F?.total;
  const activeCount =
    FIELDS.reduce((a, [k]) => a + (st.f[k]?.length ?? 0), 0) + (st.rmin || st.rmax ? 1 : 0) + (st.q ? 1 : 0);
  const pristine = activeCount === 0;
  const chips: [string, string | null, string][] = [];
  if (st.q) chips.push(['q', null, '"' + st.q + '"']);
  FIELDS.forEach(([k]) => (st.f[k] || []).forEach((v) => chips.push([k, v, labelOf(k, v)])));
  if (st.rmin || st.rmax)
    chips.push(['rate', null, 'Rate ' + (st.rmin ? inr(st.rmin) : '₹0') + ' to ' + (st.rmax ? inr(st.rmax) : 'any')]);
  const reset = () => {
    setQInput('');
    write({ q: '', f: {}, rmin: '', rmax: '', sort: '' });
  };
  const suggestions = sq.length >= 2 ? (sugg.data?.items ?? []) : [];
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
              window.clearTimeout(sugDebounce.current);
              sugDebounce.current = window.setTimeout(() => setSq(v.trim()), 150);
              debounce.current = window.setTimeout(() => set({ q: v.trim() }), 300);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                window.clearTimeout(debounce.current);
                setSugOpen(false);
                set({ q: qInput.trim() });
              }
            }}
            onBlur={() => window.setTimeout(() => setSugOpen(false), 150)}
          />
          <div className="sugg" id="sugg" role="listbox" hidden={!sugOpen || qInput.trim().length < 2}>
            {suggestions.length ? (
              suggestions.map((x, i) => (
                <button
                  key={i}
                  type="button"
                  role="option"
                  aria-selected={false}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    setSugOpen(false);
                    window.clearTimeout(debounce.current);
                    const field = SUG_KIND[x.kind][1];
                    if (!field) navigate('/creators/' + x.value);
                    else {
                      setQInput('');
                      set({ q: '', f: { ...st.f, [field]: [x.value] } });
                    }
                  }}
                >
                  <span className="xs mut" style={{ width: 70 }}>
                    {SUG_KIND[x.kind][0]}
                  </span>
                  <span className="sm">{x.label}</span>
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
          {(F?.categories ?? []).map((cat) => (
            <button
              className="cat"
              type="button"
              key={cat.value}
              aria-pressed={(st.f.cat || []).includes(cat.value)}
              onClick={() => toggleIn('cat', cat.value)}
            >
              {cat.label}
              <b>{cat.count}</b>
            </button>
          ))}
        </div>
        {F && F.cities.length ? (
          <div className="row" style={{ marginTop: 4 }}>
            <span className="xs mut">
              <Icon name="pin" size={13} />
            </span>
            {F.cities.slice(0, 8).map((c) => (
              <button
                className={'btn sm' + ((st.f.city || []).includes(c.value) ? ' pri' : '')}
                type="button"
                key={c.value}
                onClick={() => toggleIn('city', c.value)}
              >
                {c.label}
              </button>
            ))}
          </div>
        ) : null}
      </section>
      {pristine ? (
        <>
          <CardRow title="Featured by the Grovyn team" d={d} query={{ featured: 'true' }} />
          <CardRow title="Open to collaborations" d={d} query={{ avail: 'OPEN', type: COLLAB_TYPE_FOR_CREATORS }} />
          <CardRow title="Recently joined" d={d} query={{ sort: 'new' }} />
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
          {FIELDS.map(([k, fk, label]) => {
            const opts = F?.[fk] ?? [];
            const selected = st.f[k] ?? [];
            const shown = [
              ...opts,
              ...selected
                .filter((v) => !opts.some((o) => o.value === v))
                .map((v) => ({ value: v, label: v, count: 0 })),
            ];
            if (!shown.length) return null;
            return (
              <div className="fg" key={k}>
                <span className="t">{label}</span>
                {shown.map((o) => (
                  <label className="o" key={o.value}>
                    <input
                      type="checkbox"
                      value={o.value}
                      checked={selected.includes(o.value)}
                      onChange={() => toggleIn(k, o.value)}
                    />
                    {o.label} <span className="xs mut">{o.count}</span>
                  </label>
                ))}
              </div>
            );
          })}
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
              {total !== undefined ? (
                <span className="sm">
                  <b>{total}</b> creator{total === 1 ? '' : 's'}
                </span>
              ) : null}
            </div>
            <select
              className="in"
              id="sort"
              style={{ width: 'auto', padding: '6px 10px', fontSize: '.84rem' }}
              aria-label="Sort"
              value={sort}
              onChange={(e) => set({ sort: e.target.value === (st.q ? 'relevance' : 'new') ? '' : e.target.value })}
            >
              {st.q ? <option value="relevance">Best match</option> : null}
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
                      else {
                        const k = x[0] as FilterKey;
                        set({ f: { ...st.f, [k]: (st.f[k] || []).filter((v) => v !== x[1]) } });
                      }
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
          {list.isError ? (
            <div className="empty mt" role="alert">
              <b>We couldn&apos;t load creators.</b>
              <p className="sm mut">{errorMessage(list.error)}</p>
              <button className="btn" type="button" onClick={() => void list.refetch()}>
                Try again
              </button>
            </div>
          ) : list.isPending ? (
            <p className="sm mut mt">Loading creators…</p>
          ) : results.length ? (
            <>
              <div className="grid mt">
                {results.map((c) => (
                  <Card key={c.slug} c={c} d={d} />
                ))}
              </div>
              {list.hasNextPage ? (
                <div className="row mt" style={{ justifyContent: 'center' }}>
                  <button
                    className="btn"
                    type="button"
                    disabled={list.isFetchingNextPage}
                    onClick={() => void list.fetchNextPage()}
                  >
                    {list.isFetchingNextPage
                      ? 'Loading…'
                      : 'Show more' +
                        (total !== undefined && total > results.length
                          ? ' (' + (total - results.length) + ' more)'
                          : '')}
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
              <b>{pristine ? 'No creator profiles are published yet.' : 'No creators match these filters yet.'}</b>
              <p className="sm mut">
                {pristine
                  ? 'Creators appear here once the Grovyn team approves their profile and they publish it.'
                  : 'Try removing a filter. Grovyn is growing city by city, so check back soon.'}
              </p>
              <div className="row" style={{ justifyContent: 'center' }}>
                {pristine ? null : (
                  <button className="btn" type="button" onClick={reset}>
                    Clear filters
                  </button>
                )}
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

/** Whether the signed-in creator saved this creator: reads their saved list (paged, 50 at a time). */
function useSavedId(slug: string, enabled: boolean) {
  return useApi(
    keys.of('listSavedCreators', 'find', slug),
    async () => {
      let cursor: string | undefined;
      for (let i = 0; i < 20; i++) {
        const p = await client.listSavedCreators({ query: { limit: 50, ...(cursor ? { cursor } : {}) } });
        const hit = p.items.find((s) => s.person.slug === slug);
        if (hit) return hit.person.id;
        if (!p.nextCursor) return null;
        cursor = p.nextCursor;
      }
      return null;
    },
    { enabled, retry: false }
  );
}

/** Counts a view or click for the creator's Insights. Fire and forget: tracking never gets in a visitor's way. */
function track(slug: string, kind: 'PROFILE_VIEW' | 'PORTFOLIO_VIEW' | 'SHARE' | 'ENQUIRY_CLICK') {
  const referrer = kind === 'PROFILE_VIEW' ? document.referrer.slice(0, 500) || null : null;
  void client.recordInsightEvent({ body: { slug, kind, referrer } }).catch(() => undefined);
}

const forEnquiry = (p: PublicProfile) => ({ slug: p.slug, name: p.displayName, category: p.category?.label ?? null });

function ProfilePage({ d }: { d: Dir }) {
  const { slug = '' } = useParams();
  const r = useApi(keys.of('getCreator', slug), () => client.getCreator({ slug }), { retry: false });
  const c = r.data;
  const creator = d.viewer.signedIn;
  const own = creator && d.viewer.ownSlug === slug;
  const savedQ = useSavedId(slug, creator && !own && !!c);
  useEffect(() => {
    if (!c) return;
    document.title = [c.displayName, describe(c)].filter(Boolean).join(' · ') + ' · Grovyn';
    document
      .querySelector('meta[name=description]')
      ?.setAttribute('content', [c.headline, describe(c)].filter(Boolean).join('. '));
  }, [c]);
  const viewed = c?.slug;
  useEffect(() => {
    if (viewed) track(viewed, 'PROFILE_VIEW');
  }, [viewed]);
  if (r.isPending) return <p className="sm mut">Loading profile…</p>;
  if (!c)
    return r.error instanceof ApiError && r.error.status === 404 ? (
      <div className="empty">
        <b>This profile is not available.</b>
        <p className="sm mut">It may have been unpublished or the link is wrong.</p>
        <Link className="btn" to="/creators">
          Browse creators
        </Link>
      </div>
    ) : (
      <div className="empty" role="alert">
        <b>We couldn&apos;t load this profile.</b>
        <p className="sm mut">{errorMessage(r.error)}</p>
        <button className="btn" type="button" onClick={() => void r.refetch()}>
          Try again
        </button>
      </div>
    );
  const firstName = c.displayName.split(' ')[0];
  const local = d.savedNow[c.slug];
  const savedId = local ? (local.saved ? local.id : null) : (savedQ.data ?? null);
  const isSaved = local ? local.saved : !!savedQ.data;
  const rate = rupees(c.publicRateFromPaise);
  const platforms = Array.from(new Set(c.socials.map((s) => s.platform)));
  const where = place(c.location);
  const enquire = () => {
    track(c.slug, 'ENQUIRY_CLICK');
    d.openModal(<EnquiryModal people={[forEnquiry(c)]} d={d} />);
  };
  const actions = own ? (
    <Link className="btn pri" to="/app/profile">
      Edit my profile
    </Link>
  ) : creator ? (
    <>
      {c.allows.connections ? (
        <button className="btn pri" type="button" onClick={() => d.openModal(<ConnectModal c={c} d={d} />)}>
          Connect
        </button>
      ) : null}
      {c.allows.collabRequests ? (
        <button className="btn" type="button" onClick={() => d.openModal(<CollabRequestModal c={c} d={d} />)}>
          Request a collaboration
        </button>
      ) : null}
      <button
        className="btn"
        type="button"
        disabled={savedQ.isPending}
        aria-pressed={isSaved}
        onClick={() => d.toggleSaved(c.slug, savedId, isSaved)}
      >
        {isSaved ? '★ Saved' : '☆ Save'}
      </button>
    </>
  ) : (
    <>
      {c.allows.enquiries ? (
        <button className="btn pri" type="button" onClick={enquire}>
          Send an enquiry
        </button>
      ) : null}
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
      <div className="prof-cv" style={c.cover ? imageBg(c.cover.urls.large) : PLAIN_BG} />
      <div className="prof-h">
        <Avatar name={c.displayName} avatar={c.avatar} />
        <div className="grow" style={{ paddingBottom: 6 }}>
          <h1 className="prof-n">{c.displayName}</h1>
          <p className="mut" style={{ margin: '2px 0 0' }}>
            {[c.category?.label, c.subcategories.map((s) => s.label).join(', ')].filter(Boolean).join(' · ')}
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
          {c.headline ? (
            <p style={{ fontSize: '1.1rem' }}>
              <b>{c.headline}</b>
            </p>
          ) : null}
          <div className="row">
            {where ? <Badge text={where} /> : null}
            {c.languages.map((x) => (
              <Badge key={x.code} text={x.label} />
            ))}
            {c.availability === 'OPEN' ? (
              <Badge text={AVAIL_LABEL.OPEN} tone="ok" />
            ) : (
              <Badge text={AVAIL_LABEL[c.availability]} tone="dash" />
            )}
            {c.foundingBadge ? <Badge text="Founding creator" tone="lm" /> : null}
          </div>
          <h4>Best work</h4>
          {c.work.length ? (
            <div className="work">
              {c.work.map((w) => (
                <div className="wk" key={w.id}>
                  <div className="tile" style={w.media ? imageBg(w.media.urls.small) : PLAIN_BG}>
                    <span className="k">
                      <Badge text={KIND_LABEL[w.kind]} />
                    </span>
                  </div>
                  <div className="b">
                    <b className="sm">{w.title}</b>
                    {w.brandName ? (
                      <p className="xs mut" style={{ margin: '4px 0 0' }}>
                        For {w.brandName}
                      </p>
                    ) : null}
                    <p className="xs mut" style={{ margin: '4px 0 0' }}>
                      {w.views
                        ? num(w.views.count) + ' views · self-reported, ' + fmtDayLong(new Date(w.views.recordedOn))
                        : 'No figures shared'}
                    </p>
                    {w.url ? (
                      <a
                        className="xs"
                        href={w.url}
                        target="_blank"
                        rel="noopener noreferrer nofollow"
                        onClick={() => track(c.slug, 'PORTFOLIO_VIEW')}
                      >
                        Open the post <Icon name="ext" size={11} style={{ display: 'inline' }} />
                      </a>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="sm mut">This creator has not added work yet.</p>
          )}
          {c.pastCollaborations.length ? (
            <>
              <h4>Previous collaborations</h4>
              <ul className="trust">
                {c.pastCollaborations.map((p, i) => (
                  <li key={i}>
                    <b>{p.brandName}</b> · {p.title}
                  </li>
                ))}
              </ul>
              <p className="xs mut">Listed by the creator.</p>
            </>
          ) : null}
          {c.services.length ? (
            <>
              <h4>Services</h4>
              <ul className="trust">
                {c.services.map((s, i) => (
                  <li key={i}>
                    <span>
                      <b>{s.name}</b>
                      {s.description ? ' · ' + s.description : ''}
                      {s.includes.length ? ' · Includes ' + s.includes.join(', ') : ''}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          ) : null}
          {c.audience ? (
            <>
              <h4>Audience</h4>
              <dl className="kv">
                {c.audience.rows.map((row, i) => (
                  <div key={i} style={{ display: 'contents' }}>
                    <dt>{row.label}</dt>
                    <dd>{row.value}</dd>
                  </div>
                ))}
              </dl>
              <p className="xs mut">
                Self-reported by the creator as of {fmtDayLong(new Date(c.audience.asOf))}
                {c.audience.sourceNote ? ' · ' + c.audience.sourceNote : ''}.
              </p>
            </>
          ) : null}
          {c.about ? (
            <>
              <h4>About</h4>
              <p style={{ whiteSpace: 'pre-line' }}>{c.about}</p>
            </>
          ) : null}
          {c.links.length ? (
            <>
              <h4>Links</h4>
              <ul className="trust">
                {c.links.map((l, i) => (
                  <li key={i}>
                    <a href={l.url} target="_blank" rel="noopener noreferrer nofollow">
                      {l.title}
                    </a>
                  </li>
                ))}
              </ul>
            </>
          ) : null}
        </div>
        <aside className="stack" style={{ display: 'grid', gap: 16, alignContent: 'start' }}>
          <div className="box">
            <h2>Working with {firstName}</h2>
            <dl className="kv">
              {c.formats.length ? (
                <>
                  <dt>Formats</dt>
                  <dd>{c.formats.map((x) => x.label).join(', ')}</dd>
                </>
              ) : null}
              {c.openTo.length ? (
                <>
                  <dt>Open to</dt>
                  <dd>{c.openTo.map((x) => x.label).join(', ')}</dd>
                </>
              ) : null}
              {c.socials.length ? (
                <>
                  <dt>Platforms</dt>
                  <dd>
                    {c.socials.map((s, i) => (
                      <span key={i}>
                        {i ? ', ' : ''}
                        <a href={s.url} target="_blank" rel="noopener noreferrer nofollow">
                          {s.handle ? s.platform + ' ' + s.handle : s.platform}
                        </a>
                      </span>
                    ))}
                  </dd>
                </>
              ) : null}
              <dt>Starting rate</dt>
              <dd>{rate ? 'From ' + inr(rate) : 'On request'}</dd>
            </dl>
            {!creator && c.allows.enquiries ? (
              <>
                <button className="btn pri mt" type="button" style={{ width: '100%' }} onClick={enquire}>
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
              {c.reviewedAt ? (
                <li>
                  <Icon name="check" size={15} />
                  <span>
                    Profile reviewed by the Grovyn team on {fmtDayLong(new Date(c.reviewedAt))}. A review is not an
                    endorsement.
                  </span>
                </li>
              ) : null}
              {platforms.length ? (
                <li>
                  <Icon name="info" size={15} />
                  <span>
                    {c.socials.every((s) => s.ownership === 'OWNERSHIP_CHECKED')
                      ? 'The Grovyn team checked that the creator controls these social links (' +
                        platforms.join(', ') +
                        ').'
                      : 'Social links (' + platforms.join(', ') + ') were added by the creator. Ownership not checked.'}
                  </span>
                </li>
              ) : null}
              <li>
                <Icon name="info" size={15} />
                <span>Views and other figures are self-reported by the creator, with the date they were recorded.</span>
              </li>
              <li>
                <Icon name="info" size={15} />
                <span>
                  On Grovyn since {fmtDayLong(new Date(c.joinedAt))} · last updated {fmtDayLong(new Date(c.updatedAt))}.
                </span>
              </li>
            </ul>
            {own ? null : (
              <button
                className="btn sm gh mt"
                type="button"
                onClick={() => d.openModal(<ReportModal slug={c.slug} d={d} />)}
              >
                <Icon name="flag" size={13} />
                Report this profile
              </button>
            )}
          </div>
        </aside>
      </div>
    </>
  );
}

function ShortlistPage({ d }: { d: Dir }) {
  useEffect(() => {
    document.title = 'Your shortlist · Grovyn';
  }, []);
  const r = useApi(keys.of('getCreator', 'shortlist', d.shortlist), async () => {
    const got = await Promise.all(
      d.shortlist.map((slug) =>
        client.getCreator({ slug }).catch((e: unknown) => {
          if (e instanceof ApiError && e.status === 404) return null;
          throw e;
        })
      )
    );
    return got.filter((p): p is PublicProfile => !!p);
  });
  const l = r.data ?? [];
  const cards: CardData[] = l.map((p) => ({
    slug: p.slug,
    displayName: p.displayName,
    headline: p.headline,
    category: p.category,
    location: p.location,
    platforms: Array.from(new Set(p.socials.map((s) => s.platform))),
    availability: p.availability,
    avatar: p.avatar,
    cover: p.cover,
    firstWorkTitle: p.work[0]?.title ?? null,
    publicRateFromPaise: p.publicRateFromPaise,
    featured: false,
    joinedAt: p.joinedAt,
    updatedAt: p.updatedAt,
  }));
  const enquirable = l.filter((p) => p.allows.enquiries);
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
      {r.isError ? (
        <div className="empty mt" role="alert">
          <b>We couldn&apos;t load your shortlist.</b>
          <p className="sm mut">{errorMessage(r.error)}</p>
          <button className="btn" type="button" onClick={() => void r.refetch()}>
            Try again
          </button>
        </div>
      ) : r.isPending ? (
        <p className="sm mut mt">Loading…</p>
      ) : cards.length ? (
        <>
          <div className="grid mt">
            {cards.map((c) => (
              <Card key={c.slug} c={c} d={d} />
            ))}
          </div>
          {l.length < d.shortlist.length ? (
            <p className="xs mut mt">Some creators on your shortlist are no longer listed, so they are not shown.</p>
          ) : null}
          <div className="row mt">
            {enquirable.length ? (
              <button
                className="btn pri"
                type="button"
                onClick={() => d.openModal(<EnquiryModal people={enquirable.map(forEnquiry)} d={d} />)}
              >
                Send an enquiry for {enquirable.length} creator{enquirable.length > 1 ? 's' : ''}
              </button>
            ) : null}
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
const Submit = ({ busy, label }: { busy: boolean; label: string }) => (
  <button className="btn pri" type="submit" disabled={busy}>
    {busy ? 'Sending…' : label}
  </button>
);
const ErrLine = ({ text }: { text: string }) => (
  <div id="merr" className="err" role="alert">
    {text}
  </div>
);

type EnquiryValues = z.input<typeof directoryEnquirySchema>;
interface EnquiryPerson {
  slug: string;
  name: string;
  category: string | null;
}
function EnquiryModal({ people, d }: { people: EnquiryPerson[]; d: Dir }) {
  const cats = Array.from(new Set(people.map((p) => p.category).filter((x): x is string => !!x)));
  const sid = useRef(newKey());
  const [token, setToken] = useState<string | null>(null);
  const [tsReset, setTsReset] = useState(0);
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
    if (turnstileEnabled && !token) {
      setErr('Please complete the check below, then send again.');
      return;
    }
    setBusy(true);
    setErr('');
    try {
      await client.submitBrandEnquiry({
        idempotencyKey: sid.current,
        body: {
          submissionId: sid.current,
          name: v.name.trim(),
          company: v.company.trim(),
          email: v.email.trim().toLowerCase(),
          phone: stripPhone(v.phone ?? '') || null,
          website: (v.website ?? '').trim() || null,
          city: v.city.trim(),
          industry: v.industry as BrandEnquirySubmitRequest['industry'],
          creatorCategory: v.creatorCategory as BrandEnquirySubmitRequest['creatorCategory'],
          budget: v.budget as BrandEnquirySubmitRequest['budget'],
          timeline: v.timeline as BrandEnquirySubmitRequest['timeline'],
          message: v.message.trim(),
          creatorSlugs: people.map((p) => p.slug),
          consentVersion: CONSENT_VERSION,
          website_hp: '',
          turnstileToken: token,
          source: 'directory',
        },
      });
      d.closeModal();
      d.toast('Enquiry received. The Grovyn team will reply to ' + v.email.trim() + '.');
    } catch (e) {
      if (e instanceof ApiError && e.code === 'VALIDATION_FAILED') {
        Object.entries(e.fields).forEach(([k, m]) => {
          if (k in f.getValues()) f.setError(k as keyof EnquiryValues, { message: m });
        });
        setErr('Please check the highlighted fields.');
      } else if (e instanceof ApiError && e.code === 'DUPLICATE_ENQUIRY')
        setErr('We already received a similar enquiry from this email in the last day. We will be in touch soon.');
      else setErr(errorMessage(e) + ' Your details are still here.');
    } finally {
      setBusy(false);
      setTsReset((n) => n + 1);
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
      onSubmit={() => void submit()}
      foot={
        <>
          <Cancel d={d} />
          <Submit busy={busy} label="Send enquiry" />
        </>
      }
    >
      <p className="sm">
        About: <b>{people.map((p) => p.name).join(', ')}</b>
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
      <Turnstile onToken={setToken} resetKey={tsReset} />
      <div style={{ position: 'absolute', left: -9999 }} aria-hidden="true">
        <input tabIndex={-1} autoComplete="off" {...f.register('website_hp')} />
      </div>
      <label className="row sm mt" style={{ alignItems: 'flex-start', flexWrap: 'nowrap' }}>
        <input type="checkbox" style={{ marginTop: 3 }} {...f.register('consent')} />
        <span>I agree that Grovyn may contact me about this enquiry and share it with the creators named above.</span>
      </label>
      <ErrLine text={err || first || ''} />
    </DModal>
  );
}

function ConnectModal({ c, d }: { c: PublicProfile; d: Dir }) {
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <DModal
      d={d}
      title={'Connect with ' + c.displayName}
      onSubmit={() => {
        if (busy) return;
        setBusy(true);
        setErr('');
        client.sendConnectionRequest({ body: { slug: c.slug, note: note.trim() || null } }).then(
          () => {
            d.closeModal();
            d.toast('Request sent to ' + c.displayName + '.');
          },
          (e: unknown) => {
            setErr(errorMessage(e));
            setBusy(false);
          }
        );
      }}
      foot={
        <>
          <Cancel d={d} />
          <Submit busy={busy} label="Send request" />
        </>
      }
    >
      <label className="lbl" htmlFor="cn1">
        Add a note (optional)
      </label>
      <textarea className="in" id="cn1" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />
      <p className="xs mut">They can accept or decline. You can follow it in My network.</p>
      <ErrLine text={err} />
    </DModal>
  );
}

interface CollabValues {
  type: string;
  idea: string;
  when: string;
  budget: string;
}
function CollabRequestModal({ c, d }: { c: PublicProfile; d: Dir }) {
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const f = useForm<CollabValues>({
    resolver: zodResolver(collabRequestSchema) as never,
    defaultValues: {
      type: COLLAB_REQUEST_KIND_LABELS[COLLAB_REQUEST_KINDS[0]],
      idea: '',
      when: '',
      budget: COLLAB_BUDGET_LABELS[COLLAB_BUDGETS[0]],
    },
  });
  const first = Object.values(f.formState.errors)[0]?.message;
  const submit = f.handleSubmit(async (v) => {
    if (busy) return;
    setBusy(true);
    setErr('');
    try {
      await client.sendCollabRequest({
        body: {
          slug: c.slug,
          kind: COLLAB_REQUEST_KINDS.find((k) => COLLAB_REQUEST_KIND_LABELS[k] === v.type),
          idea: v.idea.trim(),
          timing: v.when.trim() || null,
          budget: COLLAB_BUDGETS.find((k) => COLLAB_BUDGET_LABELS[k] === v.budget),
        },
      });
      d.closeModal();
      d.toast('Collaboration request sent to ' + c.displayName + '.');
    } catch (e) {
      setErr(errorMessage(e));
      setBusy(false);
    }
  });
  return (
    <DModal
      d={d}
      title={'Collaboration request to ' + c.displayName}
      onSubmit={() => void submit()}
      foot={
        <>
          <Cancel d={d} />
          <Submit busy={busy} label="Send request" />
        </>
      }
    >
      <label className="lbl" htmlFor="cr0">
        What kind of collaboration?
      </label>
      <select className="in" id="cr0" {...f.register('type')}>
        {COLLAB_REQUEST_KINDS.map((k) => (
          <option key={k}>{COLLAB_REQUEST_KIND_LABELS[k]}</option>
        ))}
      </select>
      <label className="lbl" htmlFor="cr1">
        Your idea
      </label>
      <textarea className="in" id="cr1" maxLength={600} {...f.register('idea')} />
      <label className="lbl" htmlFor="cr2">
        When
      </label>
      <input className="in" id="cr2" placeholder="Flexible" {...f.register('when')} />
      <label className="lbl" htmlFor="cr3">
        Budget
      </label>
      <select className="in" id="cr3" {...f.register('budget')}>
        {COLLAB_BUDGETS.map((k) => (
          <option key={k}>{COLLAB_BUDGET_LABELS[k]}</option>
        ))}
      </select>
      <p className="xs mut">{COLLAB_REQUEST_FOOTER}</p>
      <ErrLine text={err || first || ''} />
    </DModal>
  );
}

function ReportModal({ slug, d }: { slug: string; d: Dir }) {
  const [reason, setReason] = useState<(typeof PUBLIC_REPORT_REASON_CODES)[number]>(PUBLIC_REPORT_REASON_CODES[0]);
  const [details, setDetails] = useState('');
  const [email, setEmail] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [tsReset, setTsReset] = useState(0);
  const needsCheck = turnstileEnabled && !d.viewer.signedIn;
  return (
    <DModal
      d={d}
      title="Report this profile"
      onSubmit={() => {
        if (busy) return;
        if (needsCheck && !token) {
          setErr('Please complete the check below, then send again.');
          return;
        }
        setBusy(true);
        setErr('');
        client
          .createReport({
            body: {
              target: { type: 'CREATOR', slug },
              reason,
              details: details.trim() || null,
              ...(!d.viewer.signedIn && email.trim() ? { email: email.trim().toLowerCase() } : {}),
              ...(needsCheck ? { turnstileToken: token } : {}),
            },
          })
          .then(
            () => {
              d.closeModal();
              d.toast('Report sent. The Grovyn team will review it.');
            },
            (e: unknown) => {
              setErr(errorMessage(e));
              setBusy(false);
              setTsReset((n) => n + 1);
            }
          );
      }}
      foot={
        <>
          <Cancel d={d} />
          <Submit busy={busy} label="Send report" />
        </>
      }
    >
      <label className="lbl" htmlFor="rp1">
        Reason
      </label>
      <select className="in" id="rp1" value={reason} onChange={(e) => setReason(e.target.value as typeof reason)}>
        {PUBLIC_REPORT_REASON_CODES.map((x) => (
          <option key={x} value={x}>
            {REPORT_REASON_LABELS[x]}
          </option>
        ))}
      </select>
      <label className="lbl" htmlFor="rp2">
        Details (optional)
      </label>
      <textarea
        className="in"
        id="rp2"
        maxLength={2000}
        value={details}
        onChange={(e) => setDetails(e.target.value)}
      />
      {d.viewer.signedIn ? null : (
        <>
          <label className="lbl" htmlFor="rp3">
            Your email, if you want a reply (optional)
          </label>
          <input
            className="in"
            id="rp3"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </>
      )}
      {needsCheck ? <Turnstile onToken={setToken} resetKey={tsReset} /> : null}
      <p className="xs mut">The Grovyn team reviews every report.</p>
      <ErrLine text={err} />
    </DModal>
  );
}

function ShareModal({ c, d }: { c: PublicProfile; d: Dir }) {
  const url = c.url;
  useEffect(() => track(c.slug, 'SHARE'), [c.slug]);
  return (
    <DModal
      d={d}
      title={'Share ' + c.displayName + "'s profile"}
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
          href={'https://wa.me/?text=' + encodeURIComponent(c.displayName + ' on Grovyn: ' + url)}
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
            onClick={() => navigator.share({ title: c.displayName, url }).catch(() => undefined)}
          >
            More
          </button>
        ) : null}
      </div>
      <h4>How the link looks when shared</h4>
      <div className="ogp">
        <div className="im" style={c.cover ? imageBg(c.cover.urls.small) : PLAIN_BG}>
          <b>{c.displayName}</b>
        </div>
        <div className="tx">
          <b>{[c.displayName, describe(c)].filter(Boolean).join(' · ')}</b>
          <br />
          <span className="mut">{[c.headline, 'creator.grovyn.in'].filter(Boolean).join(' · ')}</span>
        </div>
      </div>
    </DModal>
  );
}
