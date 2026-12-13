/** Public creator card/profile shape used by the directory (legacy DIR L128). Public fields only. */
export interface PublicCreator {
  slug: string;
  name: string;
  ini: string;
  handle: string;
  cat: string;
  sub: string[];
  city: string;
  district: string;
  state: string;
  country: string;
  langs: string[];
  plat: string[];
  formats: string[];
  types: string[];
  avail: 'Open' | 'Limited' | 'Not available';
  /** public starting rate in rupees, only when the creator opted in */
  rate: number | null;
  featured: boolean;
  joined: Date;
  updated: Date;
  reviewed: Date;
  headline: string;
  about: string;
  c: string;
  work: { t: string; k: 'Reel' | 'Photo' | 'YouTube'; v?: number; at?: Date }[];
  past: { b: string; w: string }[];
  showPast: boolean;
}

export interface DirectorySource {
  readonly demo: boolean;
  list(): Promise<PublicCreator[]>;
}
