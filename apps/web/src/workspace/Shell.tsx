import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import type { MeSearchResults } from '@grovyn/api-client';
import { Icon } from '@grovyn/ui';
import { client, keys, useApi } from '../api';
import { useWs } from './context';
import { routeMeta, WS_ROUTES } from './routes';
import { ModalHost } from './Modal';
import { DrawerHost } from './drawers/DrawerHost';
import { FoundingBadge, Badge } from './ui';
import { Gate, gateState, routeOpenWhileGated } from './views/Gate';
import { FeedbackModal, LogEnquiryModal, QuickAddModal, ShareModal } from './modals/common';
import { copyText } from './clipboard';
import { initials, useLabels } from './data/server';

/** Badge counts for the sidebar and tab bar (server numbers). Refreshed after every write and once a minute. */
export function useNavCounts() {
  return useApi(keys.navCounts, () => client.getNavCounts({}), { refetchInterval: 60_000 }).data;
}

/** Signs out on the server first; the page changes only after the session is gone. */
export function useSignOut() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  return async () => {
    try {
      await client.logout({});
    } finally {
      qc.clear();
      navigate('/login?signedOut=1');
    }
  };
}

const STATUS_BADGE = {
  PUBLISHED: ['Public', 'ok'],
  HIDDEN_BY_CREATOR: ['Hidden', 'dash'],
  HIDDEN_BY_ADMIN: ['Hidden by Grovyn', 'bd'],
  IN_REVIEW: ['In review', 'dash'],
  CHANGES_REQUESTED: ['Changes needed', 'wn'],
  DRAFT: ['Not public yet', 'dash'],
} as const;

const TAB_BAR: [string, string, 'home' | 'search' | 'deal' | 'wallet'][] = [
  ['today', 'Today', 'home'],
  ['discover', 'Discover', 'search'],
  ['deals', 'Deals', 'deal'],
  ['money', 'Money', 'wallet'],
];

export function Shell({ view }: { view: ReactNode }) {
  const ws = useWs();
  const { profile, route } = ws;
  const signOut = useSignOut();
  const counts = useNavCounts();
  const L = useLabels();
  const brands = useApi(keys.of('listBrands', 'datalist'), () => client.listBrands({ query: { limit: 100 } }));
  const [navOpen, setNavOpen] = useState(false);
  const gate = gateState(ws.me, profile);
  const gated = !!gate && !routeOpenWhileGated(gate, route);
  const [statusText, statusTone] = STATUS_BADGE[profile.status];
  const meta = routeMeta(route) ?? routeMeta('today')!;

  useEffect(() => {
    document.title = gated ? 'Your application · Grovyn' : meta.t + ' · Grovyn';
  }, [gated, meta.t]);
  useEffect(() => setNavOpen(false), [route]);

  const groups: Record<string, typeof WS_ROUTES> = {};
  WS_ROUTES.forEach((r) => {
    (groups[r.g] = groups[r.g] || []).push(r);
  });
  const unread = (counts?.unreadNotifications ?? 0) > 0;
  const place = profile.location.city ?? profile.location.district?.name ?? '';

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        ws.closeDrawer();
        setNavOpen(false);
      }
      const tag = ((e.target as HTMLElement)?.tagName || '').toLowerCase();
      const modalOpen = (document.getElementById('modal') as HTMLDialogElement | null)?.open;
      if (e.key === '/' && !['input', 'textarea', 'select'].includes(tag) && !modalOpen && !gated) {
        const q = document.getElementById('q');
        if (q && q.offsetParent !== null) {
          e.preventDefault();
          q.focus();
        }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [ws, gated]);

  const shareLink = async () => {
    const ok = await copyText(profile.publicUrl);
    if (ok) {
      ws.toast('Profile link copied.');
      await ws.run(() => client.markProfileShared({})).catch(() => undefined);
    } else ws.toast('Copy is not available here. Select the text and copy it.', true);
  };

  return (
    <>
      <div className="app" hidden={gated}>
        <aside className={'side' + (navOpen ? ' open' : '')} id="side" aria-label="Workspace navigation">
          <Link className="logo" to="/app/today">
            GROVYN<span>✱</span>
          </Link>
          <div className="me">
            <div
              className="av"
              style={
                profile.avatar?.urls
                  ? { backgroundImage: `url(${profile.avatar.urls.small})`, backgroundSize: 'cover' }
                  : undefined
              }
            >
              {profile.avatar?.urls ? null : initials(profile.displayName)}
            </div>
            <div className="grow">
              <b className="sm">{profile.displayName}</b>
              <div className="xs mut">
                {[L.category(profile.primaryCategory), place].filter(Boolean).join(' · ')}
              </div>
              {profile.visibility.showFoundingBadge && profile.foundingBadgeAt ? (
                <div style={{ marginTop: 4 }}>
                  <FoundingBadge show />
                </div>
              ) : null}
            </div>
            <Badge text={statusText} tone={statusTone} />
          </div>
          <nav className="nav">
            {Object.keys(groups).map((g) => (
              <SideGroup key={g} title={g}>
                {groups[g]!.map((r) => {
                  const n = r.n && counts ? r.n(counts) : 0;
                  return (
                    <Link key={r.key} to={'/app/' + r.key} aria-current={r.key === route ? 'page' : undefined}>
                      <Icon name={r.i} />
                      {r.t}
                      {n ? <span className="cnt">{n}</span> : r.soon ? <span className="ph-tag">Soon</span> : null}
                    </Link>
                  );
                })}
              </SideGroup>
            ))}
          </nav>
          <div className="side-foot">
            <div className="lk">
              <b>Your public profile</b>
              <code>{profile.publicUrl.replace(/^https?:\/\//, '')}</code>
              <div className="row">
                <button className="btn sm" type="button" onClick={shareLink}>
                  <Icon name="copy" size={13} />
                  Copy
                </button>
                <button className="btn sm" type="button" onClick={() => ws.openModal(<ShareModal />)}>
                  <Icon name="share" size={13} />
                  Share
                </button>
              </div>
            </div>
            <button className="btn sm" type="button" onClick={() => ws.openModal(<FeedbackModal />)}>
              <Icon name="msg" size={13} />
              Send feedback
            </button>
            <button className="btn sm gh" type="button" onClick={() => void signOut()}>
              Sign out
            </button>
          </div>
        </aside>
        <div className="scrim" id="scrim" hidden={!navOpen} onClick={() => setNavOpen(false)} />
        <div className="main">
          <header className="top">
            <button className="ib only-m" type="button" aria-label="Open menu" id="mb" onClick={() => setNavOpen(true)}>
              <Icon name="menu" size={20} />
            </button>
            <div className="crumb" id="crumb">
              {meta.g} / <b>{meta.t}</b>
            </div>
            <GlobalSearch />
            <button className="btn sm gh only-d" type="button" onClick={() => ws.openModal(<FeedbackModal />)}>
              Feedback
            </button>
            <button className="btn pri only-d" type="button" id="leb" onClick={() => ws.openModal(<LogEnquiryModal />)}>
              <Icon name="plus" size={15} />
              Log an enquiry
            </button>
            <Link className="ib" to="/app/notifications" aria-label="Notifications" id="bell">
              <Icon name="bell" />
              {unread ? <span className="dot" /> : null}
            </Link>
          </header>
          <main className="view" id="view" tabIndex={-1}>
            {gate && !gated ? (
              <div className="phase" role="note" style={{ marginBottom: 16 }}>
                <span>
                  Your profile isn&apos;t public yet. <Link to="/app/today">Back to setup</Link>
                </span>
              </div>
            ) : null}
            {gated ? null : view}
          </main>
        </div>
      </div>
      <div className="gate" id="gate" hidden={!gated}>
        {gated ? <Gate /> : null}
      </div>
      <nav className="tabbar" id="tabbar" aria-label="Quick navigation" hidden={gated}>
        {TAB_BAR.map(([k, label, icon]) => {
          const r = routeMeta(k);
          const n = r?.n && counts ? r.n(counts) : 0;
          return (
            <Link key={k} to={'/app/' + k} aria-current={route === k ? 'page' : undefined}>
              <Icon name={icon} size={20} />
              {label}
              {n ? <span className="cnt">{n}</span> : null}
            </Link>
          );
        })}
        <button type="button" onClick={() => setNavOpen(true)}>
          <Icon name="menu" size={20} />
          More
        </button>
      </nav>
      <button
        className="fab"
        id="fab"
        type="button"
        aria-label="Quick add"
        hidden={gated}
        onClick={() => ws.openModal(<QuickAddModal />)}
      >
        +
      </button>
      <div className="scrim" id="dscrim" hidden={!ws.drawer} onClick={ws.closeDrawer} />
      <DrawerHost />
      <ModalHost />
      <datalist id="brandlist">
        {(brands.data?.items ?? []).map((b) => (
          <option key={b.id} value={b.name} />
        ))}
      </datalist>
      <div id="toast" role="status" aria-live="polite" />
    </>
  );
}

function SideGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <>
      <h6>{title}</h6>
      {children}
    </>
  );
}

/** Top-bar search across the creator's own records (GET /me/search; WS L1956–1972). */
const SEARCH_KIND: Record<MeSearchResults['items'][number]['kind'], string> = {
  ENQUIRY: 'Brand enquiry',
  CREATOR: 'Creator',
  BRAND: 'Brand',
  DEAL: 'Deal',
  COLLABORATION: 'Collaboration',
  CONTENT: 'Content',
  INVOICE: 'Invoice',
};
function GlobalSearch() {
  const ws = useWs();
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [term, setTerm] = useState('');
  const [open, setOpen] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const r = useApi(keys.of('searchWorkspace', term), () => client.searchWorkspace({ query: { q: term } }), {
    enabled: term.length >= 2,
    staleTime: 30_000,
  });
  const pick = (it: MeSearchResults['items'][number]) => {
    if (it.kind === 'DEAL') ws.openDrawer({ kind: 'deal', id: it.id });
    else if (it.kind === 'BRAND') ws.openDrawer({ kind: 'brand', id: it.id });
    else if (it.kind === 'COLLABORATION') ws.openDrawer({ kind: 'collab', id: it.id }, 'overview');
    else if (it.kind === 'CREATOR') {
      const slug = new URLSearchParams(it.link.split('?')[1] ?? '').get('creator');
      if (slug) ws.openDrawer({ kind: 'person', slug });
    }
    else navigate(it.link);
  };
  const items = term.length >= 2 ? (r.data?.items ?? []) : [];
  return (
    <div className="srch only-d" role="search">
      <span id="sic">
        <Icon name="search" size={15} />
      </span>
      <input
        id="q"
        type="search"
        placeholder="Search brands, deals, creators, ideas  ( / )"
        aria-label="Search"
        value={q}
        onChange={(e) => {
          const v = e.target.value;
          setQ(v);
          setOpen(!!v.trim());
          window.clearTimeout(timer.current);
          timer.current = window.setTimeout(() => setTerm(v.trim()), 200);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') setOpen(false);
        }}
        onBlur={() => {
          window.setTimeout(() => setOpen(false), 120);
        }}
      />
      <div className="sr" id="sr" hidden={!open}>
        {q.trim().length < 2 ? (
          <p className="sm mut" style={{ padding: 8 }}>
            Type at least 2 letters.
          </p>
        ) : r.isFetching && !items.length ? (
          <p className="sm mut" style={{ padding: 8 }}>
            Searching…
          </p>
        ) : items.length ? (
          items.map((it) => (
            <button
              key={it.kind + it.id}
              type="button"
              onMouseDown={(ev) => {
                ev.preventDefault();
                setOpen(false);
                setQ('');
                setTerm('');
                pick(it);
              }}
            >
              <span className="xs mut">{SEARCH_KIND[it.kind]}</span>
              <br />
              {it.subtitle ? it.title + ' · ' + it.subtitle : it.title}
            </button>
          ))
        ) : (
          <p className="sm mut" style={{ padding: 8 }}>
            No results.
          </p>
        )}
      </div>
    </div>
  );
}
