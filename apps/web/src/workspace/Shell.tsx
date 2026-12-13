import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { Icon } from '@grovyn/ui';
import { useWs } from './context';
import { routeMeta, WS_ROUTES } from './routes';
import { ModalHost } from './Modal';
import { DrawerHost } from './drawers/DrawerHost';
import { FoundingBadge, Badge } from './ui';
import { Gate } from './views/Gate';
import { DemoBanner } from './DemoBanner';
import { FeedbackModal, LogEnquiryModal, QuickAddModal, ShareModal } from './modals/common';
import { copyText } from './clipboard';

const TAB_BAR: [string, string, 'home' | 'search' | 'deal' | 'wallet'][] = [
  ['today', 'Today', 'home'],
  ['discover', 'Discover', 'search'],
  ['deals', 'Deals', 'deal'],
  ['money', 'Money', 'wallet'],
];

export function Shell({ view }: { view: ReactNode }) {
  const ws = useWs();
  const { S, M, route } = ws;
  const navigate = useNavigate();
  const [navOpen, setNavOpen] = useState(false);
  const gated = S.acct !== 'live';
  const meta = routeMeta(route) ?? routeMeta('today')!;

  useEffect(() => {
    document.title = gated ? 'Your application · Grovyn' : meta.t + ' · Grovyn';
  }, [gated, meta.t]);
  useEffect(() => setNavOpen(false), [route]);

  const groups: Record<string, typeof WS_ROUTES> = {};
  WS_ROUTES.forEach((r) => {
    (groups[r.g] = groups[r.g] || []).push(r);
  });
  const unread = S.notif.some((n) => !n.read);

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
    const ok = await copyText('https://creator.grovyn.in/creators/' + S.me.slug);
    if (ok) {
      ws.toast('Profile link copied.');
      await ws.act({ type: 'setup.shared' });
    } else ws.toast('Copy is not available here. Select the text and copy it.', true);
  };

  return (
    <>
      {ws.source.demo ? <DemoBanner /> : null}
      <div className="app" hidden={gated}>
        <aside className={'side' + (navOpen ? ' open' : '')} id="side" aria-label="Workspace navigation">
          <Link className="logo" to="/app/today">
            GROVYN<span>✱</span>
          </Link>
          <div className="me">
            <div className="av">{S.me.initials}</div>
            <div className="grow">
              <b className="sm">{S.me.display}</b>
              <div className="xs mut">
                {S.me.category} · {S.me.city}
              </div>
              {S.vis['Show Founding Creator badge'] ? (
                <div style={{ marginTop: 4 }}>
                  <FoundingBadge show={S.me.founding} />
                </div>
              ) : null}
            </div>
            <Badge text="Public" tone="ok" />
          </div>
          <nav className="nav">
            {Object.keys(groups).map((g) => (
              <SideGroup key={g} title={g}>
                {groups[g]!.map((r) => {
                  const n = r.n ? r.n(M) : 0;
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
              <code>creator.grovyn.in/creators/{S.me.slug}</code>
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
            <button className="btn sm gh" type="button" onClick={() => navigate('/login?signedOut=1')}>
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
          const n = r?.n ? r.n(M) : 0;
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
        {S.brands.map((b) => (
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

/** Top-bar search across the creator's own records (WS L1956–1972). */
function GlobalSearch() {
  const ws = useWs();
  const { S, M } = ws;
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const blurTimer = useRef<number | undefined>(undefined);
  const s = q.trim().toLowerCase();
  const res: [string, string, () => void][] = [];
  if (s) {
    M.newEnquiries().forEach((r) => {
      if ((r.brand + ' ' + r.ask).toLowerCase().includes(s)) res.push(['Brand enquiry', r.brand, () => ws.go('deals')]);
    });
    S.people
      .filter((p) => !S.conn.blocked.includes(p.id))
      .forEach((p) => {
        if ((p.name + ' ' + p.cat + ' ' + p.city).toLowerCase().includes(s))
          res.push(['Creator', p.name + ' · ' + p.cat, () => ws.openDrawer({ kind: 'person', id: p.id })]);
      });
    S.brands.forEach((b) => {
      if (b.name.toLowerCase().includes(s))
        res.push(['Brand', b.name, () => ws.openDrawer({ kind: 'brand', id: b.id })]);
    });
    S.deals.forEach((d) => {
      if ((M.brandName(d.b) + ' ' + d.title).toLowerCase().includes(s))
        res.push(['Deal', M.brandName(d.b) + ': ' + d.title, () => ws.openDrawer({ kind: 'deal', id: d.id })]);
    });
    S.collabs.forEach((c) => {
      if ((M.collabName(c) + ' ' + c.title).toLowerCase().includes(s))
        res.push(['Collaboration', c.title, () => ws.openDrawer({ kind: 'collab', id: c.id }, 'overview')]);
    });
    S.plan.forEach((p) => {
      if (p.t.toLowerCase().includes(s)) res.push(['Content', p.t + ' · ' + p.st, () => ws.go('planner')]);
    });
    S.invoices.forEach((i) => {
      if ((i.no + ' ' + M.invoiceClient(i)).toLowerCase().includes(s))
        res.push(['Invoice', i.no + ' · ' + M.invoiceClient(i), () => ws.go('money')]);
    });
  }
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
          setQ(e.target.value);
          setOpen(!!e.target.value.trim());
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') setOpen(false);
        }}
        onBlur={() => {
          blurTimer.current = window.setTimeout(() => setOpen(false), 120);
        }}
      />
      <div className="sr" id="sr" hidden={!open}>
        {res.length ? (
          res.slice(0, 8).map((r, i) => (
            <button
              key={i}
              type="button"
              onMouseDown={(ev) => {
                ev.preventDefault();
                setOpen(false);
                setQ('');
                r[2]();
              }}
            >
              <span className="xs mut">{r[0]}</span>
              <br />
              {r[1]}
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
