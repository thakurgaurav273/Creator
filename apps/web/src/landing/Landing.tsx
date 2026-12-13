// Landing page, ported from legacy/landing.html (P0.5). Markup and CSS are the legacy ones; see ADR-002.
// The static markup below was converted mechanically from the legacy HTML; interactive parts are React.
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { CATEGORIES, CG_DISTRICTS_UI, FINDER_CITIES } from '@grovyn/contracts';
import { useStyleSheet } from '@grovyn/ui';
import css from '../styles/landing.css?inline';
import { ApplyDialog, BrandDialog, type DialogHandle } from './dialogs';

const FINDER_CATS = ['Any creator', ...CATEGORIES];
const FINDER_PLACES = ['Anywhere', ...FINDER_CITIES];
const SLIDE_TITLES = ['Today dashboard', 'Creator profile', 'Brand deals', 'Invoices and payments', 'Content planner'];
const dirUrl = (params: Record<string, string>) => {
  const q = new URLSearchParams();
  Object.keys(params).forEach((k) => {
    if (params[k]) q.set(k, params[k]!);
  });
  const s = q.toString();
  return '/creators' + (s ? '?' + s : '');
};
const TICKER = [...CG_DISTRICTS_UI, ...CG_DISTRICTS_UI].map((d, i) => <span key={i}>{d}</span>);
const SOON_BADGE = (
  <span className="soon-badge">
    <svg
      width="12"
      height="12"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </svg>
    Coming soon
  </span>
);

/** Hero photo: removed when the file is missing, keeping the patterned frame (legacy L721). */
function HeroImg({ src }: { src: string }) {
  const [gone, setGone] = useState(false);
  return gone ? null : <img src={'/' + src} alt="" onError={() => setGone(true)} />;
}
/** Real screenshot wins when present; otherwise the labelled illustration stays (legacy L758). */
function WpShot({ src, alt }: { src: string; alt: string }) {
  const [state, setState] = useState<'wait' | 'shown' | 'gone'>('wait');
  const ref = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const sib = ref.current?.nextElementSibling as HTMLElement | null;
    if (state === 'shown' && sib) sib.hidden = true;
  }, [state]);
  if (state === 'gone') return null;
  return (
    <img
      ref={ref}
      className="wp-shot"
      src={'/' + src}
      alt={alt}
      hidden={state !== 'shown'}
      onLoad={() => setState('shown')}
      onError={() => setState('gone')}
    />
  );
}

function useCarousel() {
  useEffect(() => {
    const track = document.getElementById('wpTrack');
    if (!track) return;
    const slides = Array.from(track.querySelectorAll<HTMLElement>('.wp-slide'));
    const dots = Array.from(document.querySelectorAll<HTMLButtonElement>('#wpDots button'));
    const prev = document.getElementById('wpPrev') as HTMLButtonElement;
    const next = document.getElementById('wpNext') as HTMLButtonElement;
    const cap = document.getElementById('wpCap')!;
    const status = document.getElementById('wpStatus')!;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
    let idx = 0;
    const update = (announce: boolean) => {
      dots.forEach((b, i) => b.setAttribute('aria-current', i === idx ? 'true' : 'false'));
      slides.forEach((s, i) => s.setAttribute('aria-hidden', i === idx ? 'false' : 'true'));
      prev.disabled = idx === 0;
      next.disabled = idx === slides.length - 1;
      cap.textContent = slides[idx]!.dataset.title ?? '';
      if (announce)
        status.textContent = 'Slide ' + (idx + 1) + ' of ' + slides.length + ': ' + slides[idx]!.dataset.title;
    };
    const goTo = (i: number, smooth: boolean) => {
      idx = Math.max(0, Math.min(slides.length - 1, i));
      track.scrollTo({ left: idx * track.clientWidth, behavior: smooth && !reduce.matches ? 'smooth' : 'auto' });
      update(true);
    };
    const onPrev = () => goTo(idx - 1, true);
    const onNext = () => goTo(idx + 1, true);
    const dotHandlers = dots.map((_, i) => () => goTo(i, true));
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        goTo(idx + 1, true);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        goTo(idx - 1, true);
      } else if (e.key === 'Home') {
        e.preventDefault();
        goTo(0, true);
      } else if (e.key === 'End') {
        e.preventDefault();
        goTo(slides.length - 1, true);
      }
    };
    let raf = 0;
    const onScroll = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const w = track.clientWidth || 1;
        const i = Math.round(track.scrollLeft / w);
        if (i !== idx && i >= 0 && i < slides.length) {
          idx = i;
          update(true);
        }
      });
    };
    let rt = 0;
    const onResize = () => {
      window.clearTimeout(rt);
      rt = window.setTimeout(() => goTo(idx, false), 120);
    };
    prev.addEventListener('click', onPrev);
    next.addEventListener('click', onNext);
    dots.forEach((b, i) => b.addEventListener('click', dotHandlers[i]!));
    track.addEventListener('keydown', onKey);
    track.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onResize);
    update(false);
    return () => {
      prev.removeEventListener('click', onPrev);
      next.removeEventListener('click', onNext);
      dots.forEach((b, i) => b.removeEventListener('click', dotHandlers[i]!));
      track.removeEventListener('keydown', onKey);
      track.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onResize);
    };
  }, []);
}

function useEgg(btnId: string, tipId: string) {
  useEffect(() => {
    const btn = document.getElementById(btnId);
    const tip = document.getElementById(tipId);
    if (!btn || !tip) return;
    const show = () => (tip.hidden = false);
    const hide = () => (tip.hidden = true);
    const click = (e: MouseEvent) => {
      e.stopPropagation();
      tip.hidden = !tip.hidden;
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') hide();
    };
    btn.addEventListener('mouseenter', show);
    btn.addEventListener('mouseleave', hide);
    btn.addEventListener('focus', show);
    btn.addEventListener('blur', hide);
    btn.addEventListener('click', click);
    document.addEventListener('click', hide);
    document.addEventListener('keydown', key);
    return () => {
      btn.removeEventListener('mouseenter', show);
      btn.removeEventListener('mouseleave', hide);
      btn.removeEventListener('focus', show);
      btn.removeEventListener('blur', hide);
      btn.removeEventListener('click', click);
      document.removeEventListener('click', hide);
      document.removeEventListener('keydown', key);
    };
  }, [btnId, tipId]);
}

export function Landing() {
  useStyleSheet('landing', css);
  const apply = useRef<DialogHandle>(null);
  const brand = useRef<DialogHandle>(null);
  const [fCat, setFCat] = useState(FINDER_CATS[0]!);
  const [fCity, setFCity] = useState(FINDER_PLACES[0]!);
  const openApply = () => apply.current?.open();
  const openBrand = () => brand.current?.open();
  const onFinder = (e: FormEvent) => {
    e.preventDefault();
    window.location.href = dirUrl({ cat: fCat === 'Any creator' ? '' : fCat, city: fCity === 'Anywhere' ? '' : fCity });
  };
  useCarousel();
  useEgg('eggStar', 'egg1');
  useEgg('eggStar2', 'egg2');
  useEffect(() => {
    document.title = 'Grovyn: Creator network and workspace | Chhattisgarh and India';
    // /?apply=1 opens the application (used by "Join as a creator" in the directory).
    const p = new URLSearchParams(window.location.search);
    if (p.get('apply')) apply.current?.open();
    if (p.get('brand')) brand.current?.open();
  }, []);
  return (
    <>
      <a className="skip" href="#main">
        Skip to content
      </a>{' '}
      <header className="nav">
        <div className="wrap">
          {' '}
          <a className="logo" href="#top" aria-label="Grovyn home">
            GROVYN<span>✱</span>
          </a>{' '}
          <nav className="nav-links" aria-label="Main">
            {' '}
            <a href="#network">Creator network</a>
            <a href="#everything">What you get</a>
            <a href="#brands">For brands</a>
            <a href="#faq">FAQ</a>{' '}
          </nav>{' '}
          <div className="actions">
            {' '}
            <a className="btn sm hide-s" id="signInLink" href="/login">
              Sign in
            </a>{' '}
            <button
              className="btn sm pri"
              type="button"
              onClick={openApply}
              aria-label="Apply for your free creator profile"
            >
              <span className="lbl-long">Apply for your free creator profile</span>
              <span className="lbl-short" aria-hidden="true">
                Apply free
              </span>
            </button>{' '}
          </div>{' '}
        </div>
      </header>{' '}
      <main id="main">
        {' '}
        {/* HERO */}{' '}
        <section className="hero" id="top">
          <div className="wrap">
            {' '}
            <div>
              {' '}
              <p className="greet" lang="hi">
                जय छत्तीसगढ़ महतारी।
              </p>{' '}
              <span className="pill mono">
                <i aria-hidden="true"></i>Founding batch open · Free to join
              </span>{' '}
              <h1>
                CG ke creators.
                <br />
                <span className="v">Ab sab ek jagah.</span>
              </h1>{' '}
              <p className="lead">
                A professional network and workspace for creators. Showcase your work, connect with fellow creators, get
                discovered by brands and manage your collaborations, deliverables and payments in one place.
              </p>{' '}
              <p className="slogan">
                <span>Dikho. Judo. Kamao.</span>
              </p>{' '}
              <p className="scope">
                <b>Starting in Chhattisgarh.</b> Open to creators across India.
              </p>{' '}
              <form className="finder" id="finder" role="search" aria-label="Find creators" onSubmit={onFinder}>
                {' '}
                <div className="f">
                  <label htmlFor="fCat">Find a</label>
                  <select id="fCat" value={fCat} onChange={(e) => setFCat(e.target.value)}>
                    {FINDER_CATS.map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                </div>{' '}
                <div className="f">
                  <label htmlFor="fCity">In</label>
                  <select id="fCity" value={fCity} onChange={(e) => setFCity(e.target.value)}>
                    {FINDER_PLACES.map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                </div>{' '}
                <button className="btn verm" type="submit">
                  Search
                </button>{' '}
              </form>{' '}
              <div className="cta-row">
                {' '}
                <button className="btn pri" type="button" onClick={openApply}>
                  Apply for your free creator profile
                </button>{' '}
                <button className="btn" type="button" onClick={openBrand}>
                  I'm a brand
                </button>{' '}
              </div>{' '}
              <div className="ticks">
                <span>Free to join</span>
                <span>No follower minimum</span>
                <span>Every application reviewed by a person</span>
              </div>{' '}
            </div>{' '}
            <div className="collage" aria-hidden="true">
              {' '}
              <figure className="frame f2">
                <span className="tape"></span>
                <div className="ph">
                  <HeroImg src="assets/hero-photo.jpg" />
                </div>
                <div className="lb">
                  <span>Photography</span>
                  <span>✱</span>
                </div>
              </figure>{' '}
              <figure className="frame f1">
                <span className="tape"></span>
                <div className="ph">
                  <HeroImg src="assets/hero-food.jpg" />
                </div>
                <div className="lb">
                  <span>Food</span>
                  <span>✱</span>
                </div>
              </figure>{' '}
              <figure className="frame f3">
                <span className="tape"></span>
                <div className="ph">
                  <HeroImg src="assets/hero-film.jpg" />
                </div>
                <div className="lb">
                  <span>Film</span>
                  <span>✱</span>
                </div>
              </figure>{' '}
              <div className="toast-chip tc1">
                <b>✱</b>New brand enquiry
              </div>{' '}
              <div className="toast-chip tc2">
                <b>↗</b>Collab request from a creator
              </div>{' '}
              <div className="toast-chip tc3">
                <b>✓</b>Invoice marked paid
              </div>{' '}
              <div className="badge">
                <svg viewBox="0 0 120 120">
                  <defs>
                    <path id="circ" d="M60,60 m-46,0 a46,46 0 1,1 92,0 a46,46 0 1,1 -92,0" />
                  </defs>
                  <circle cx="60" cy="60" r="58" fill="#FFFDF8" stroke="#16130E" strokeWidth="2" />
                  <text
                    fontFamily="JetBrains Mono, monospace"
                    fontSize="9.6"
                    fontWeight="700"
                    letterSpacing="2"
                    fill="#16130E"
                  >
                    <textPath href="#circ">MADE IN CHHATTISGARH · MADE IN CHHATTISGARH ·</textPath>
                  </text>
                </svg>
                <div className="core">✱</div>
              </div>{' '}
            </div>{' '}
          </div>
        </section>{' '}
        {/* DISTRICT TICKER */}{' '}
        <div className="ticker" role="region" aria-label="Chhattisgarh districts">
          {' '}
          {/* Easter egg. Founder note: this phrase was a 2018–2023 state government slogan; keep or remove at your discretion. */}{' '}
          <button className="star" type="button" id="eggStar" aria-describedby="egg1" aria-label="A small surprise">
            ✱
          </button>{' '}
          <span className="egg" id="egg1" role="tooltip" hidden lang="hne">
            छत्तीसगढ़िया सबले बढ़िया!
          </span>{' '}
          <div className="viewport">
            <div className="track" id="track" aria-hidden="true">
              {TICKER}
            </div>
          </div>{' '}
        </div>{' '}
        {/* PAIN -> SOLUTION */}{' '}
        <section id="why">
          <div className="wrap">
            {' '}
            <div className="sec-head">
              <span className="mono">Why creators join</span>
              <h2>Your work deserves more than a scattered inbox.</h2>
            </div>{' '}
            <div className="pain">
              {' '}
              <div className="pc">
                <div className="before">
                  <span className="mono">The reality</span>Getting discovered shouldn't depend only on how many people
                  already follow you.
                </div>
                <div className="after">
                  <span className="mono">With Grovyn</span>
                  <b>Get discovered</b>
                  <p>
                    Your profile appears in the creator directory, where brands and creators search by category, city
                    and language.
                  </p>
                </div>
              </div>{' '}
              <div className="pc">
                <div className="before">
                  <span className="mono">The reality</span>Finding the right creative collaborators often depends on who
                  you already know.
                </div>
                <div className="after">
                  <span className="mono">With Grovyn</span>
                  <b>Build your circle</b>
                  <p>
                    Discover creators and creative professionals, connect, and send collaboration ideas they can accept
                    or decline.
                  </p>
                </div>
              </div>{' '}
              <div className="pc">
                <div className="before">
                  <span className="mono">The reality</span>Your best work deserves a professional space of its own.
                </div>
                <div className="after">
                  <span className="mono">With Grovyn</span>
                  <b>A professional profile</b>
                  <p>
                    Your best work, services and details on one page, plus a media kit PDF you can send to any brand.
                  </p>
                </div>
              </div>{' '}
              <div className="pc">
                <div className="before">
                  <span className="mono">The reality</span>Opportunities, conversations and deadlines can get scattered
                  across different apps.
                </div>
                <div className="after">
                  <span className="mono">With Grovyn</span>
                  <b>One place for your work</b>
                  <p>
                    Brands, deals, follow-ups, deliverables and revision rounds, with a Today list of what needs you.
                  </p>
                </div>
              </div>{' '}
              <div className="pc">
                <div className="before">
                  <span className="mono">The reality</span>Keeping track of invoices, pending payments and follow-ups
                  shouldn't be another full-time job.
                </div>
                <div className="after">
                  <span className="mono">With Grovyn</span>
                  <b>Money, organised</b>
                  <p>
                    Create invoices, record part-payments, see what's due and send polite reminders. Records only;
                    Grovyn doesn't move money.
                  </p>
                </div>
              </div>{' '}
              <div className="pc">
                <div className="before">
                  <span className="mono">The reality</span>It isn't always easy to tell a genuine brand opportunity from
                  a suspicious enquiry.
                </div>
                <div className="after">
                  <span className="mono">With Grovyn</span>
                  <b>Enquiries reviewed first</b>
                  <p>
                    Brand enquiries sent through Grovyn are reviewed by our team before they reach you. Report or block
                    anyone who isn't genuine.
                  </p>
                </div>
              </div>{' '}
            </div>{' '}
          </div>
        </section>{' '}
        {/* BEYOND FOLLOWERS / START HERE */}{' '}
        <section className="beyond">
          <div className="wrap">
            {' '}
            <div className="bgrid">
              {' '}
              <div className="bcard">
                <span className="mono" style={{ color: 'var(--verm)' }}>
                  Our belief
                </span>
                <h2 style={{ marginTop: '10px' }}>Beyond followers. Built around your work.</h2>
                <p>
                  Grovyn welcomes creators for their work, skills and creativity. There's no minimum follower count.
                  Photographers, editors, filmmakers, musicians, writers and every kind of creative professional belong
                  here.
                </p>
              </div>{' '}
              <div className="bcard alt">
                <span className="mono">Start here. Grow anywhere.</span>
                <h2 style={{ marginTop: '10px' }}>Starting in Chhattisgarh. Open to all of India.</h2>
                <p>
                  We're building the network city by city, with real creators, so it stays genuine and useful. Creators
                  from anywhere in India can join today. Chhattisgarh is where we start, not where we stop.
                </p>
              </div>{' '}
            </div>{' '}
          </div>
        </section>{' '}
        {/* NETWORK */}{' '}
        <section className="network" id="network">
          <div className="wrap">
            {' '}
            <div className="sec-head">
              <span className="mono">The creator network</span>
              <h2>A professional network for people who create.</h2>
              <p className="lead">
                Meet creators, photographers, filmmakers, editors and creative professionals. Discover different skills,
                build your professional circle and find people to create something meaningful together.
              </p>
              <p className="net-sub">Your creative network goes beyond your city.</p>
            </div>{' '}
            <div className="net-grid">
              {' '}
              <ul className="net-list">
                <li>
                  <span className="n">01</span>
                  <div>
                    <b>Discover by skill, category, city and language</b>Find people whose work fits your next project,
                    in Chhattisgarh and across India.
                  </div>
                </li>
                <li>
                  <span className="n">02</span>
                  <div>
                    <b>See their best work in seconds</b>Every profile shows featured work, services and what they're
                    open to.
                  </div>
                </li>
                <li>
                  <span className="n">03</span>
                  <div>
                    <b>Connect and collaborate</b>Send connection and collaboration requests. They choose to accept or
                    decline.
                  </div>
                </li>
                <li>
                  <span className="n">04</span>
                  <div>
                    <b>Get found by brands</b>Brands browse the same directory and send enquiries that reach you after
                    review.
                  </div>
                </li>
              </ul>{' '}
              <div>
                {' '}
                <div className="dirmock" aria-label="Illustration of the creator directory">
                  {' '}
                  <span className="note">Illustration</span>{' '}
                  <div className="dm-search">
                    <span className="on">Photography</span>
                    <span>Raipur</span>
                    <span>Pune</span>
                    <span className="on">Hindi</span>
                    <span>Open to collabs</span>
                  </div>{' '}
                  <div className="dm-cards">
                    {' '}
                    <div className="dmc">
                      <div className="cv" style={{ backgroundColor: '#DCE0FF' }}></div>
                      <div className="bd">
                        <div className="av" style={{ background: 'var(--cob)' }}>
                          ✱
                        </div>
                        <div className="l1"></div>
                        <div className="l2">Photography · Bilaspur</div>
                        <div className="bt">
                          <i className="k">Connect</i>
                          <i>View</i>
                        </div>
                      </div>
                    </div>{' '}
                    <div className="dmc">
                      <div className="cv" style={{ backgroundColor: '#FFD3C5' }}></div>
                      <div className="bd">
                        <div className="av">✱</div>
                        <div className="l1"></div>
                        <div className="l2">Food · Raipur</div>
                        <div className="bt">
                          <i className="k">Connect</i>
                          <i>View</i>
                        </div>
                      </div>
                    </div>{' '}
                    <div className="dmc">
                      <div className="cv" style={{ backgroundColor: 'var(--lime)' }}></div>
                      <div className="bd">
                        <div className="av" style={{ background: 'var(--verm)' }}>
                          ✱
                        </div>
                        <div className="l1"></div>
                        <div className="l2">Film · Durg</div>
                        <div className="bt">
                          <i className="k">Connect</i>
                          <i>View</i>
                        </div>
                      </div>
                    </div>{' '}
                    <div className="dmc">
                      <div className="cv" style={{ backgroundColor: '#FBF0D9' }}></div>
                      <div className="bd">
                        <div className="av">✱</div>
                        <div className="l1"></div>
                        <div className="l2">Editing · Pune</div>
                        <div className="bt">
                          <i className="k">Connect</i>
                          <i>View</i>
                        </div>
                      </div>
                    </div>{' '}
                    <div className="dmc">
                      <div className="cv" style={{ backgroundColor: '#E7F3E9' }}></div>
                      <div className="bd">
                        <div className="av" style={{ background: 'var(--cob)' }}>
                          ✱
                        </div>
                        <div className="l1"></div>
                        <div className="l2">Music · Bilaspur</div>
                        <div className="bt">
                          <i className="k">Connect</i>
                          <i>View</i>
                        </div>
                      </div>
                    </div>{' '}
                    <div className="dmc">
                      <div className="cv" style={{ backgroundColor: '#F7C6D9' }}></div>
                      <div className="bd">
                        <div className="av" style={{ background: 'var(--verm)' }}>
                          ✱
                        </div>
                        <div className="l1"></div>
                        <div className="l2">Travel · Jagdalpur</div>
                        <div className="bt">
                          <i className="k">Connect</i>
                          <i>View</i>
                        </div>
                      </div>
                    </div>{' '}
                  </div>{' '}
                </div>{' '}
                <div className="cta-row" style={{ display: 'flex', flexWrap: 'wrap', gap: '12px', marginTop: '26px' }}>
                  {' '}
                  <button className="btn lime" type="button" onClick={openApply}>
                    Apply to join the network
                  </button>{' '}
                  <a className="btn" id="dirLink" href="/creators">
                    Browse creators
                  </a>{' '}
                </div>{' '}
              </div>{' '}
            </div>{' '}
            <div className="cats" id="catLinks" aria-label="Browse by category">
              {CATEGORIES.slice(0, 12).map((c) => (
                <a key={c} href={dirUrl({ cat: c })}>
                  {c}
                </a>
              ))}
            </div>{' '}
          </div>
        </section>{' '}
        {/* WHAT YOU GET */}{' '}
        <section id="everything">
          <div className="wrap">
            {' '}
            <div className="sec-head">
              <span className="mono">What you get</span>
              <h2>Your creator work, in one place.</h2>
              <p className="lead">
                Not just a link in bio. A professional profile, a creator network and a business workspace, built for
                how creators in India work. Free to join.
              </p>
            </div>{' '}
            <div className="stack" id="stack">
              {' '}
              <div className="groupname">Get discovered</div>{' '}
              <div className="ft g1" data-key="profile">
                <div className="ic" aria-hidden="true">
                  ✱
                </div>
                <h3>Creator profile</h3>
                <p>Your page at creator.grovyn.in, ready for your Instagram bio and WhatsApp.</p>
              </div>{' '}
              <div className="ft g1" data-key="portfolio">
                <div className="ic" aria-hidden="true">
                  ▦
                </div>
                <h3>Portfolio and best work</h3>
                <p>Feature your strongest Reels, videos and photos, in the order you choose.</p>
              </div>{' '}
              <div className="ft g1" data-key="mediakit">
                <div className="ic" aria-hidden="true">
                  ⬇
                </div>
                <h3>Media kit PDF</h3>
                <p>Built from your profile. Download and send it to any brand.</p>
              </div>{' '}
              <div className="ft g1" data-key="directory">
                <div className="ic" aria-hidden="true">
                  ⌕
                </div>
                <h3>Directory listing</h3>
                <p>Brands and creators find you by category, city and language.</p>
              </div>{' '}
              <div className="groupname">Grow your network</div>{' '}
              <div className="ft g2" data-key="discover">
                <div className="ic" aria-hidden="true">
                  ◎
                </div>
                <h3>Discover creators</h3>
                <p>Find creative people across Chhattisgarh and India for your next project.</p>
              </div>{' '}
              <div className="ft g2" data-key="connections">
                <div className="ic" aria-hidden="true">
                  ⇄
                </div>
                <h3>Connections</h3>
                <p>Save creators and build your professional circle.</p>
              </div>{' '}
              <div className="ft g2" data-key="collabs">
                <div className="ic" aria-hidden="true">
                  ✦
                </div>
                <h3>Collaboration requests</h3>
                <p>Share a collab idea with another creator, and track it when they say yes.</p>
              </div>{' '}
              <div className="ft g2" data-key="enquiries">
                <div className="ic" aria-hidden="true">
                  ✉
                </div>
                <h3>Brand enquiries</h3>
                <p>Enquiries reviewed by our team reach your workspace. You decide.</p>
              </div>{' '}
              <div className="groupname">Run your business</div>{' '}
              <div className="ft g3" data-key="today">
                <div className="ic" aria-hidden="true">
                  ☀
                </div>
                <h3>Today dashboard</h3>
                <p>Replies, deadlines and payments that need you, in one list.</p>
              </div>{' '}
              <div className="ft g3" data-key="deals">
                <div className="ic" aria-hidden="true">
                  ↗
                </div>
                <h3>Deals and brands</h3>
                <p>Keep track of brand enquiries, conversations and follow-up reminders in one place.</p>
              </div>{' '}
              <div className="ft g3" data-key="work">
                <div className="ic" aria-hidden="true">
                  ☑
                </div>
                <h3>Collaborations</h3>
                <p>Briefs, deliverables, revision rounds, publish dates and usage rights.</p>
              </div>{' '}
              <div className="ft g3" data-key="money">
                <div className="ic" aria-hidden="true">
                  ₹
                </div>
                <h3>Invoices and payments</h3>
                <p>Create invoices, record part-payments and send polite reminders.</p>
              </div>{' '}
              <div className="ft g3" data-key="planner">
                <div className="ic" aria-hidden="true">
                  ▤
                </div>
                <h3>Content planner</h3>
                <p>Plan ideas and posting dates alongside your brand work.</p>
              </div>{' '}
              <div className="ft g3" data-key="insights">
                <div className="ic" aria-hidden="true">
                  ▲
                </div>
                <h3>Profile insights</h3>
                <p>Real profile views and shares. No borrowed or estimated numbers.</p>
              </div>{' '}
              <div className="ft g3" data-key="safety">
                <div className="ic" aria-hidden="true">
                  ⛨
                </div>
                <h3>Report and block</h3>
                <p>Report suspicious enquiries and block anyone who isn't genuine.</p>
              </div>{' '}
              <div className="ft g3 is-soon" data-key="instagramAutomation">
                <div className="ic" aria-hidden="true">
                  ↻
                </div>
                <h3>Instagram Automations</h3>
                <p>
                  Spend less time on repetitive Instagram tasks. Automate parts of your creator workflow and manage
                  interactions more efficiently.
                </p>
                {SOON_BADGE}
              </div>{' '}
              <div className="ft g3 is-soon" data-key="opportunities">
                <div className="ic" aria-hidden="true">
                  ★
                </div>
                <h3>Opportunities</h3>
                <p>Discover relevant brand opportunities matched to your category and location.</p>
                {SOON_BADGE}
              </div>{' '}
            </div>{' '}
            <p className="stack-note">
              New features reach founding creators first. Grovyn keeps your money records; it does not move money.
            </p>{' '}
          </div>
        </section>{' '}
        {/* CREATOR WORKSPACE PREVIEW */}{' '}
        <section style={{ paddingTop: 0 }} id="preview">
          <div className="wrap split">
            {' '}
            <div>
              {' '}
              <span className="mono" style={{ color: 'var(--verm)' }}>
                Your workspace
              </span>{' '}
              <h2 style={{ marginTop: '10px' }}>Open Grovyn. Know what needs you today.</h2>{' '}
              <p className="lead" style={{ marginTop: '14px' }}>
                Which brand needs a reply. Which Reel is due. Which payment is pending. Which creator wants to
                collaborate. Your profile, deals, money and plans sit right alongside.
              </p>{' '}
              <div className="cta-row" style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', marginTop: '22px' }}>
                <button className="btn pri" type="button" onClick={openApply}>
                  Apply for your free creator profile
                </button>
              </div>{' '}
            </div>{' '}
            <div className="wp" role="region" aria-roledescription="carousel" aria-label="Creator workspace preview">
              {' '}
              <div
                className="wp-viewport"
                id="wpTrack"
                tabIndex={0}
                aria-label="Workspace preview slides. Use the left and right arrow keys to move between slides."
              >
                {' '}
                <div
                  className="wp-slide"
                  role="group"
                  aria-roledescription="slide"
                  aria-label="1 of 5: Today dashboard"
                  data-title="Today dashboard"
                >
                  {' '}
                  <WpShot src="assets/preview-today.png" alt="Grovyn Today dashboard with sample data" />{' '}
                  <div className="mock">
                    {' '}
                    <span className="note">Illustration · sample</span> <p className="mono wp-head">Today</p>{' '}
                    <div className="mrow">
                      <span className="w r">Overdue</span>
                      <span className="pl r">Payment</span>
                      <span>Café invoice · send reminder</span>
                    </div>{' '}
                    <div className="mrow">
                      <span className="w">Today</span>
                      <span className="pl y">Reply</span>
                      <span>New brand enquiry · restaurant launch</span>
                    </div>{' '}
                    <div className="mrow">
                      <span className="w">Today</span>
                      <span className="pl b">Collab</span>
                      <span>A photographer wants to shoot together</span>
                    </div>{' '}
                    <div className="mrow">
                      <span className="w">Thu</span>
                      <span className="pl">Deliverable</span>
                      <span>Reel 2 · revision 1 of 2</span>
                    </div>{' '}
                    <div className="mrow">
                      <span className="w">Sat</span>
                      <span className="pl g">Publish</span>
                      <span>Approved Reel goes live</span>
                    </div>{' '}
                  </div>{' '}
                </div>{' '}
                <div
                  className="wp-slide"
                  role="group"
                  aria-roledescription="slide"
                  aria-label="2 of 5: Creator profile"
                  data-title="Creator profile"
                >
                  {' '}
                  <WpShot src="assets/preview-profile.png" alt="Grovyn creator profile with sample data" />{' '}
                  <div className="mock">
                    {' '}
                    <span className="note">Illustration · sample</span> <p className="mono wp-head">Your profile</p>{' '}
                    <div className="pv-head">
                      <div className="pv-av">✱</div>
                      <div>
                        <b>Your name</b>
                        <div className="pv-sub">Food creator · Raipur</div>
                      </div>
                    </div>{' '}
                    <p style={{ fontSize: '.9rem', color: 'var(--ink2)', margin: '10px 0 6px' }}>
                      Home-style recipes and street food stories.
                    </p>{' '}
                    <p className="mono" style={{ fontSize: '.64rem', margin: 0 }}>
                      Featured work
                    </p>{' '}
                    <div className="pv-work">
                      <span style={{ backgroundColor: '#FFD3C5' }}>Reel</span>
                      <span style={{ backgroundColor: '#DCE0FF' }}>Video</span>
                      <span style={{ backgroundColor: 'var(--lime)' }}>Photos</span>
                    </div>{' '}
                    <div className="pv-actions">
                      <span className="pl g">Media kit PDF</span>
                      <span className="pl">Share profile</span>
                      <span className="pl b">Connect</span>
                    </div>{' '}
                  </div>{' '}
                </div>{' '}
                <div
                  className="wp-slide"
                  role="group"
                  aria-roledescription="slide"
                  aria-label="3 of 5: Brand deals"
                  data-title="Brand deals"
                >
                  {' '}
                  <WpShot src="assets/preview-deals.png" alt="Grovyn brand deals with sample data" />{' '}
                  <div className="mock">
                    {' '}
                    <span className="note">Illustration · sample</span> <p className="mono wp-head">Deals</p>{' '}
                    <div className="mrow">
                      <span className="w wide">Talking</span>
                      <span className="pl y">Follow up today</span>
                      <span>Café · menu launch</span>
                    </div>{' '}
                    <div className="mrow">
                      <span className="w wide">Negotiating</span>
                      <span className="pl b">Brief received</span>
                      <span>Hotel · weekend stay</span>
                    </div>{' '}
                    <div className="mrow">
                      <span className="w wide">Won</span>
                      <span className="pl g">2 Reels + 3 Stories</span>
                      <span>Store · festive shoot</span>
                    </div>{' '}
                    <div className="mrow">
                      <span className="w wide">Pitched</span>
                      <span className="pl">Reminder in 3 days</span>
                      <span>Fitness studio · opening</span>
                    </div>{' '}
                  </div>{' '}
                </div>{' '}
                <div
                  className="wp-slide"
                  role="group"
                  aria-roledescription="slide"
                  aria-label="4 of 5: Invoices and payments"
                  data-title="Invoices and payments"
                >
                  {' '}
                  <WpShot src="assets/preview-money.png" alt="Grovyn invoices and payments with sample data" />{' '}
                  <div className="mock">
                    {' '}
                    <span className="note">Illustration · sample</span> <p className="mono wp-head">Money</p>{' '}
                    <div className="mrow">
                      <span className="w r">Overdue</span>
                      <span className="pl r">₹3,500 balance</span>
                      <span>Events company · part-paid</span>
                    </div>{' '}
                    <div className="mrow">
                      <span className="w">Due</span>
                      <span className="pl y">₹12,000</span>
                      <span>Café · due in 5 days</span>
                    </div>{' '}
                    <div className="mrow">
                      <span className="w">Paid</span>
                      <span className="pl g">₹4,000</span>
                      <span>Bakery · received via UPI</span>
                    </div>{' '}
                    <div className="wp-total">
                      <span>Outstanding ₹15,500</span>
                      <span>Received this month ₹4,000</span>
                    </div>{' '}
                  </div>{' '}
                </div>{' '}
                <div
                  className="wp-slide"
                  role="group"
                  aria-roledescription="slide"
                  aria-label="5 of 5: Content planner"
                  data-title="Content planner"
                >
                  {' '}
                  <WpShot src="assets/preview-planner.png" alt="Grovyn content planner with sample data" />{' '}
                  <div className="mock">
                    {' '}
                    <span className="note">Illustration · sample</span> <p className="mono wp-head">Content planner</p>{' '}
                    <div className="mrow">
                      <span className="w">Mon</span>
                      <span className="pl">Idea</span>
                      <span>Monsoon recipe series</span>
                    </div>{' '}
                    <div className="mrow">
                      <span className="w">Wed</span>
                      <span className="pl y">Drafting</span>
                      <span>Street food walk script</span>
                    </div>{' '}
                    <div className="mrow">
                      <span className="w">Fri</span>
                      <span className="pl b">Brand</span>
                      <span>Café Reel · publish</span>
                    </div>{' '}
                    <div className="mrow">
                      <span className="w">Sat</span>
                      <span className="pl g">Scheduled</span>
                      <span>Weekend vlog</span>
                    </div>{' '}
                  </div>{' '}
                </div>{' '}
              </div>{' '}
              <div className="wp-nav">
                {' '}
                <button
                  className="wp-arrow"
                  type="button"
                  id="wpPrev"
                  aria-label="Previous slide"
                  aria-controls="wpTrack"
                >
                  ←
                </button>{' '}
                <div className="wp-mid">
                  <span className="wp-cap" id="wpCap" aria-hidden="true">
                    Today dashboard
                  </span>
                  <div className="wp-dots" id="wpDots" role="group" aria-label="Choose a slide">
                    {SLIDE_TITLES.map((t, i) => (
                      <button key={t} type="button" aria-label={'Show slide ' + (i + 1) + ': ' + t} />
                    ))}
                  </div>
                </div>{' '}
                <button className="wp-arrow" type="button" id="wpNext" aria-label="Next slide" aria-controls="wpTrack">
                  →
                </button>{' '}
              </div>{' '}
              <p className="wp-fine">Preview with sample data.</p>{' '}
              <p className="sr-only" id="wpStatus" aria-live="polite"></p>{' '}
            </div>{' '}
          </div>
        </section>{' '}
        {/* BRANDS */}{' '}
        <section className="brands" id="brands">
          <div className="wrap">
            {' '}
            <div className="sec-head">
              <span className="mono">For brands and businesses</span>
              <h2>Find the right creators for your brand.</h2>
              <p className="lead">
                Restaurants, cafés, hotels, stores, events and agencies: browse creators by category, city and language,
                or tell us what you need and we'll suggest creators who fit.
              </p>
            </div>{' '}
            <div className="offer">
              {' '}
              <div className="oc">
                <div className="big">₹0</div>
                <h3>Browse free</h3>
                <p>See creators' work, services and what each creator is open to.</p>
              </div>{' '}
              <div className="oc">
                <div className="big">1 form</div>
                <h3>Post your requirement</h3>
                <p>Tell us what you need once. Our team reviews it and suggests creators who match.</p>
              </div>{' '}
              <div className="oc">
                <div className="big">Your call</div>
                <h3>Work directly</h3>
                <p>Interested creators accept your enquiry. Then you agree terms and work together directly.</p>
              </div>{' '}
            </div>{' '}
            <div className="cta-row" style={{ display: 'flex', flexWrap: 'wrap', gap: '12px', marginTop: '30px' }}>
              {' '}
              <button className="btn lime" type="button" onClick={openBrand}>
                Post your requirement free
              </button>{' '}
              <a className="btn" id="dirLink2" href="/creators">
                Browse creators
              </a>{' '}
            </div>{' '}
            <p className="fine">
              Browsing and posting a requirement are free at launch. No account needed. Creators' contact details are
              shared only after they accept.
            </p>{' '}
          </div>
        </section>{' '}
        {/* HOW IT WORKS */}{' '}
        <section id="how">
          <div className="wrap">
            {' '}
            <div className="sec-head">
              <span className="mono">How to join</span>
              <h2>Two minutes to apply. Your journey starts here.</h2>
            </div>{' '}
            <div className="steps">
              {' '}
              <div className="step">
                <h3>Apply in 2 minutes</h3>
                <p>Share your name, email, category and a link to your work. You'll receive a reference number.</p>
              </div>{' '}
              <div className="step">
                <h3>A person reviews your application</h3>
                <p>
                  Our team reviews every application before your profile goes public. This is a profile review, not
                  identity verification.
                </p>
              </div>{' '}
              <div className="step">
                <h3>Go live and get discovered</h3>
                <p>
                  Once approved, build your profile, appear in the directory, share your link and start using your
                  workspace.
                </p>
              </div>{' '}
            </div>{' '}
          </div>
        </section>{' '}
        {/* FOUNDING */}{' '}
        <section className="founding">
          <div className="wrap">
            {' '}
            <div className="sec-head">
              <span className="mono">Founding Creator batch</span>
              <h2>Be one of the first creators on Grovyn.</h2>
              <p className="lead" style={{ color: 'var(--ink2)' }}>
                We're building with creators in Raipur, Bhilai and Durg first. Creators from anywhere in India can join
                the founding batch.
              </p>
            </div>{' '}
            <div className="fgrid">
              {' '}
              <div className="fcard">
                <h3>Founding Creator badge</h3>
                <p>A dated badge on your profile that shows you were here from the start.</p>
              </div>{' '}
              <div className="fcard">
                <h3>Free profile setup</h3>
                <p>We help you build your profile and media kit, in person or on a call.</p>
              </div>{' '}
              <div className="fcard">
                <h3>First access</h3>
                <p>New features reach founding creators before anyone else.</p>
              </div>{' '}
              <div className="fcard">
                <h3>Shape what we build</h3>
                <p>A direct line to the team. Your feedback decides what comes next.</p>
              </div>{' '}
            </div>{' '}
            <div className="cta-row" style={{ display: 'flex', flexWrap: 'wrap', gap: '12px', marginTop: '28px' }}>
              <button className="btn pri" type="button" onClick={openApply}>
                Join the founding batch
              </button>
            </div>{' '}
          </div>
        </section>{' '}
        {/* TRUST */}{' '}
        <section>
          <div className="wrap">
            {' '}
            <div className="sec-head">
              <span className="mono">Our promises</span>
              <h2>Built on trust, not tricks.</h2>
            </div>{' '}
            <div className="trust">
              {' '}
              <div className="tcard">
                <h3>Reviewed by a person</h3>
                <p>
                  Every application is reviewed by our team before a profile goes public. That's a profile review, not
                  identity verification or social-account verification. Numbers you share are marked self-reported, with
                  a date.
                </p>
              </div>{' '}
              <div className="tcard">
                <h3>Your data stays yours</h3>
                <p>
                  Your phone, email, invoices and deals are never public and never sold. Export your records any time.
                </p>
              </div>{' '}
              <div className="tcard">
                <h3>No cut of your own work</h3>
                <p>
                  We never take a commission on deals you bring in yourself. Any future fee will be shown before you
                  agree to it.
                </p>
              </div>{' '}
            </div>{' '}
          </div>
        </section>{' '}
        {/* FAQ (keep in sync with the FAQPage JSON-LD in <head>) */}{' '}
        <section className="faq" id="faq" style={{ paddingTop: 0 }}>
          <div className="wrap">
            {' '}
            <div className="sec-head">
              <span className="mono">Questions</span>
              <h2>Seedhe sawaal. Seedhe jawaab.</h2>
            </div>{' '}
            <details>
              <summary>What is Grovyn?</summary>
              <p>
                Grovyn is a professional network and workspace for creators. You can showcase your work, connect with
                fellow creators, get discovered by brands and manage your collaborations, deliverables and payment
                records in one place. Grovyn is starting in Chhattisgarh and is open to creators across India.
              </p>
            </details>{' '}
            <details>
              <summary>Who can join Grovyn?</summary>
              <p>
                Creators, photographers, filmmakers, editors, musicians, artists, educators and other creative
                professionals aged 18 or over. You can join from anywhere in India, and creators outside India are
                welcome to apply. There is no minimum follower count.
              </p>
            </details>{' '}
            <details>
              <summary>Why is Grovyn starting in Chhattisgarh?</summary>
              <p>
                We're building the network city by city, with real creators, so it stays genuine and useful.
                Chhattisgarh is where we start, not where we stop.
              </p>
            </details>{' '}
            <details>
              <summary>Is Grovyn free?</summary>
              <p>
                Joining is free. At launch, your profile, directory listing, network and core workspace are free. If we
                add optional paid features later, prices will be shown clearly before you choose them.
              </p>
            </details>{' '}
            <details>
              <summary>Do I have to connect my Instagram account?</summary>
              <p>
                No. You can add your Instagram handle or any other link to your work. Grovyn never asks for your social
                media password.
              </p>
            </details>{' '}
            <details>
              <summary>Will brands see my phone number or email?</summary>
              <p>
                No. Brands and other creators never see your contact details unless you choose to share them, for
                example after accepting an enquiry.
              </p>
            </details>{' '}
            <details>
              <summary>How do brand enquiries work?</summary>
              <p>
                A brand sends a requirement. The Grovyn team reviews it, then shares it with creators who match. You
                decide whether to accept.
              </p>
            </details>{' '}
            <details>
              <summary>Does Grovyn verify my identity, followers or views?</summary>
              <p>
                Not at launch. Every application is reviewed by a person, but that is a profile review, not identity
                verification or social-account verification. Numbers you add are shown as self-reported, with the date
                you added them.
              </p>
            </details>{' '}
            <details>
              <summary>Does Grovyn handle payments between brands and creators?</summary>
              <p>
                Not at launch. Brands pay creators directly. Grovyn helps you create invoices and keep track of what's
                paid and what's due.
              </p>
            </details>{' '}
            <details>
              <summary>Is Grovyn a government or awards initiative?</summary>
              <p>
                No. Grovyn is an independent platform. It is not run by or affiliated with any government body,
                political party or awards programme.
              </p>
            </details>{' '}
          </div>
        </section>{' '}
        {/* FINAL CTA */}{' '}
        <section className="final">
          <div className="wrap">
            {' '}
            <h2>
              Chhattisgarh ke creators,
              <br />
              ab ek network par.
            </h2>{' '}
            <p className="lead">
              Starting in Chhattisgarh, open to creators across India. Apply for your free profile and join the founding
              batch.
            </p>{' '}
            <div className="cta-row">
              {' '}
              <button className="btn lime" type="button" onClick={openApply}>
                Apply for your free creator profile
              </button>{' '}
              <button className="btn" type="button" onClick={openBrand}>
                I'm a brand
              </button>{' '}
            </div>{' '}
          </div>
        </section>{' '}
      </main>{' '}
      <footer>
        <div className="wrap">
          {' '}
          <div>
            <div className="stmt">Your talent deserves to be discovered.</div>
            <p style={{ marginTop: '10px', color: 'var(--mut)' }}>
              A professional network and workspace for creators. Starting in Chhattisgarh, open to creators across
              India.
            </p>
          </div>{' '}
          <div className="col">
            <b>Grovyn</b>
            <a href="#network">Creator network</a>
            <a href="#everything">What you get</a>
            <a href="#brands">For brands</a>
            <a href="#faq">FAQ</a>
          </div>{' '}
          <div className="col">
            {' '}
            <b>Contact</b> <a href="mailto:contact@grovyn.in">contact@grovyn.in</a>{' '}
            <b style={{ marginTop: '10px' }}>Follow Grovyn</b>{' '}
            {/* Founder: confirm these three URLs are Grovyn's official accounts before publishing. */}{' '}
            <div className="social">
              {' '}
              <a
                href="https://www.linkedin.com/company/grovyn"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Grovyn on LinkedIn (opens in a new tab)"
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path d="M4.98 3.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5zM3 9.5h4V21H3zM9.5 9.5h3.8v1.6h.06c.53-1 1.83-2.06 3.77-2.06 4.03 0 4.77 2.65 4.77 6.1V21h-4v-5.1c0-1.22-.02-2.78-1.7-2.78-1.7 0-1.96 1.33-1.96 2.7V21h-4z" />
                </svg>
                LinkedIn
              </a>{' '}
              <a
                href="https://www.instagram.com/grovyn"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Grovyn on Instagram (opens in a new tab)"
              >
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  aria-hidden="true"
                >
                  <rect x="3" y="3" width="18" height="18" rx="5" />
                  <circle cx="12" cy="12" r="4" />
                  <circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none" />
                </svg>
                Instagram
              </a>{' '}
              <a
                href="https://x.com/grovyn"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Grovyn on X, formerly Twitter (opens in a new tab)"
              >
                <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path d="M18.9 2H22l-7.2 8.2L23 22h-6.6l-5.2-6.8L5.3 22H2.2l7.7-8.8L1.8 2h6.8l4.7 6.2zm-1.2 18h1.8L7.4 3.9H5.5z" />
                </svg>
                X (Twitter)
              </a>{' '}
            </div>{' '}
          </div>{' '}
          <div className="legal">
            <span>
              © <span id="yr">{new Date().getFullYear()}</span> Grovyn. Independent platform; not affiliated with any
              government body.
            </span>
            <span>
              <a id="privacyLink" href="/privacy">
                Privacy
              </a>{' '}
              ·{' '}
              <a id="termsLink" href="/terms">
                Terms
              </a>{' '}
              <button
                className="fstar"
                type="button"
                id="eggStar2"
                aria-describedby="egg2"
                aria-label="A small surprise"
              >
                ✱
                <span className="egg" id="egg2" role="tooltip" hidden lang="hne">
                  छत्तीसगढ़िया सबले बढ़िया!
                </span>
              </button>
            </span>
          </div>{' '}
        </div>
      </footer>
      <ApplyDialog ref={apply} />
      <BrandDialog ref={brand} />
      <noscript>
        <p style={{ textAlign: 'center', padding: 12 }}>
          Forms need JavaScript. Please enable it, or email us at{' '}
          <a href="mailto:contact@grovyn.in">contact@grovyn.in</a>.
        </p>
      </noscript>
    </>
  );
}
