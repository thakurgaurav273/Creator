export type IconName =
  | 'home'
  | 'inbox'
  | 'eye'
  | 'brief'
  | 'users'
  | 'gauge'
  | 'mail'
  | 'list'
  | 'shield'
  | 'flag'
  | 'chart'
  | 'cog'
  | 'lock'
  | 'search'
  | 'x'
  | 'check'
  | 'menu'
  | 'ext'
  | 'alert'
  | 'info'
  | 'link'
  | 'copy'
  | 'plus'
  | 'dl';

const PATHS: Record<IconName, string> = {
  home: 'M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
  inbox: 'M3 13l3-8h12l3 8v6H3zM3 13h5l1 3h6l1-3h5',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  brief: 'M3 8h18v12H3zM8 8V5h8v3M3 13h18',
  users: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21c1-4 4-6 7-6s6 2 7 6M16 3a4 4 0 0 1 0 8M18 15c2 1 3.5 3 4 6',
  gauge: 'M12 21a9 9 0 1 1 9-9M12 12l5-4',
  mail: 'M3 5h18v14H3zM3 6l9 7 9-7',
  list: 'M8 6h13M8 12h13M8 18h13M3 6h0M3 12h0M3 18h0',
  shield: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z',
  flag: 'M5 21V4h11l-2 4 2 4H5',
  chart: 'M4 20V11M10 20V5M16 20v-7M2 20h20',
  cog: 'M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1M15 4v4M9 10v4M17 16v4',
  lock: 'M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM21 21l-5-5',
  x: 'M6 6l12 12M18 6L6 18',
  check: 'M5 12l5 5 9-10',
  menu: 'M4 7h16M4 12h16M4 17h16',
  ext: 'M14 4h6v6M20 4l-9 9M18 14v6H4V6h6',
  alert: 'M12 3l10 18H2zM12 10v4M12 17h0',
  info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v6M12 7h0',
  link: 'M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1',
  copy: 'M8 8h12v12H8zM4 16V4h12',
  plus: 'M12 5v14M5 12h14',
  dl: 'M12 4v12M6 11l6 6 6-6M4 20h16',
};

export function Icon({ name, size = 16 }: { name: IconName; size?: number }) {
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
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
