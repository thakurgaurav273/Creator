import { useLayoutEffect, type CSSProperties } from 'react';

/** Icon paths ported from the legacy `P` objects (WS L235–259, DIR L113–117). Same 24×24 stroke icons. */
export const ICON_PATHS = {
  home: 'M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c1.4-4 4.4-6 8-6s6.6 2 8 6',
  users: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21c1-4 4-6 7-6s6 2 7 6M16 3a4 4 0 0 1 0 8M18 15c2 1 3.5 3 4 6',
  deal: 'M3 12l4-4 5 5 4-4 5 5M3 20h18',
  brief: 'M3 8h18v12H3zM8 8V5h8v3M3 13h18',
  store: 'M4 9l2-5h12l2 5M4 9v11h16V9M4 9h16M9 20v-6h6v6',
  wallet: 'M3 7h18v12H3zM3 7l3-3h12M16 13h2',
  grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  spark: 'M12 3l2.4 6.6L21 12l-6.6 2.4L12 21l-2.4-6.6L3 12l6.6-2.4z',
  cal: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
  chart: 'M4 20V11M10 20V5M16 20v-7M2 20h20',
  auto: 'M4 12a8 8 0 0 1 14-5.3M20 4v4h-4M20 12a8 8 0 0 1-14 5.3M4 20v-4h4',
  bell: 'M6 16v-5a6 6 0 1 1 12 0v5l2 2H4zM10 21h4',
  cog: 'M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1M15 4v4M9 10v4M17 16v4',
  share: 'M4 12v8h16v-8M12 3v12M7 8l5-5 5 5',
  plus: 'M12 5v14M5 12h14',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM21 21l-5-5',
  x: 'M6 6l12 12M18 6L6 18',
  up: 'M12 19V5M6 11l6-6 6 6',
  down: 'M12 5v14M6 13l6 6 6-6',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
  copy: 'M8 8h12v12H8zM4 16V4h12',
  msg: 'M4 5h16v11H8l-4 4z',
  menu: 'M4 7h16M4 12h16M4 17h16',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  print: 'M6 9V3h12v6M6 17H3v-8h18v8h-3M6 14h12v7H6z',
  info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v6M12 7h0',
  inbox: 'M3 13l3-8h12l3 8v6H3zM3 13h5l1 3h6l1-3h5',
  link: 'M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1',
  shield: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z',
  check: 'M5 12l5 5 9-10',
  hand: 'M7 11V6a2 2 0 0 1 4 0v5M11 10V4a2 2 0 0 1 4 0v6M15 10V6a2 2 0 0 1 4 0v7a7 7 0 0 1-7 7h-1a6 6 0 0 1-5-3l-3-5a2 2 0 0 1 3-2l1 1',
  star: 'M12 3l2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3l-5.5 2.9 1-6.2L3 9.6l6.2-.9z',
  clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2',
  phone: 'M5 4h4l2 5-3 2a11 11 0 0 0 5 5l2-3 5 2v4a2 2 0 0 1-2 2A17 17 0 0 1 3 6a2 2 0 0 1 2-2',
  gift: 'M4 11h16v9H4zM3 7h18v4H3zM12 7v13M12 7c-2-4-6-3-5 0M12 7c2-4 6-3 5 0',
  heart: 'M12 20s-8-5-8-11a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 9c0 6-8 11-8 11z',
  filter: 'M4 6h16M7 12h10M10 18h4',
  back: 'M15 6l-6 6 6 6',
  pin: 'M12 21s-7-6.5-7-12a7 7 0 0 1 14 0c0 5.5-7 12-7 12zM12 11a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
  ext: 'M14 4h6v6M20 4l-9 9M18 14v6H4V6h6',
  flag: 'M5 21V4h11l-2 4 2 4H5',
} as const;
export type IconName = keyof typeof ICON_PATHS;

/** Same markup as the legacy `ic(name, size)` helper. */
export function Icon({ name, size = 17, style }: { name: IconName; size?: number; style?: CSSProperties }) {
  return (
    <svg
      className="i"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={style}
    >
      <path d={ICON_PATHS[name]} />
    </svg>
  );
}

/** Legacy `bdg(text, tone)` badge. */
export function Badge({ text, tone = '' }: { text: string; tone?: string }) {
  return <span className={'bdg ' + tone}>{text}</span>;
}

/**
 * Mounts a stylesheet while the calling component is mounted. Each surface (landing, directory, workspace) ships
 * its legacy CSS verbatim, including global selectors, so only one surface's sheet may be active at a time.
 */
export function useStyleSheet(id: string, css: string): void {
  useLayoutEffect(() => {
    let el = document.getElementById('sheet-' + id) as HTMLStyleElement | null;
    if (!el) {
      el = document.createElement('style');
      el.id = 'sheet-' + id;
      el.textContent = css;
      document.head.appendChild(el);
    }
    return () => {
      el?.remove();
    };
  }, [id, css]);
}

/** Brand tokens (do not restyle). */
export const TOKENS = {
  paper: '#F4EEE1',
  ink: '#16130E',
  vermilion: '#FF4A1C',
  cobalt: '#2A3BF5',
  lime: '#D6FF3F',
} as const;
