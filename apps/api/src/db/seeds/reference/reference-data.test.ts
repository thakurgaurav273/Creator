import { BUDGET_RANGES, CATEGORIES, CG_DISTRICTS_UI, INDUSTRIES, TIMELINES } from '@grovyn/contracts';
import { describe, expect, it } from 'vitest';
import { COUNTRIES } from './countries';
import { CG_DISTRICTS } from './districts-cg';
import { checksumOf, DATASETS } from './index';
import { GST_STATES } from './states-in';
import {
  BUDGET_RANGE_OPTIONS,
  CATEGORY_OPTIONS,
  FORMAT_OPTIONS,
  INDUSTRY_OPTIONS,
  LANGUAGES,
  slugOf,
  SUBCATEGORIES,
  TIMELINE_OPTIONS,
} from './ui-lists';

const unique = (xs: readonly string[]) => new Set(xs).size === xs.length;
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

describe('reference datasets', () => {
  it('labels are exactly the UI lists', () => {
    expect(CATEGORY_OPTIONS.map((o) => o.label)).toEqual([...CATEGORIES]);
    expect(INDUSTRY_OPTIONS.map((o) => o.label)).toEqual([...INDUSTRIES]);
    expect(BUDGET_RANGE_OPTIONS.map((o) => o.label)).toEqual([...BUDGET_RANGES]);
    expect(TIMELINE_OPTIONS.map((o) => o.label)).toEqual([...TIMELINES]);
    expect(FORMAT_OPTIONS.map((o) => o.label)).toContain('Editing');
    expect(CATEGORIES).not.toContain('Podcasts');
  });

  it('every subcategory belongs to a known category', () => {
    for (const cat of Object.keys(SUBCATEGORIES)) expect(CATEGORIES as readonly string[]).toContain(cat);
  });

  it('slugs are well-formed and unique within each list', () => {
    for (const d of DATASETS) {
      const rows = d.data as { slug?: string }[];
      const slugs = rows.map((r) => r.slug).filter((s): s is string => typeof s === 'string');
      if (!slugs.length) continue;
      expect(slugs.every((s) => SLUG.test(s)), d.name).toBe(true);
      if (d.name !== 'subcategories') expect(unique(slugs), d.name).toBe(true);
    }
  });

  it('Chhattisgarh has 33 districts from the official portal, each with a Devanagari name', () => {
    expect(CG_DISTRICTS).toHaveLength(33);
    expect(unique(CG_DISTRICTS.map((d) => d.name))).toBe(true);
    expect(unique(CG_DISTRICTS.map((d) => slugOf(d.name)))).toBe(true);
    expect(CG_DISTRICTS.every((d) => /^[\u0900-\u097F\s-]+$/.test(d.nameHi))).toBe(true);
  });

  it('every district name the legacy UI shows maps to exactly one official district', () => {
    for (const ui of CG_DISTRICTS_UI) {
      const matches = CG_DISTRICTS.filter((d) => d.name === ui || d.aliases.includes(ui));
      expect(matches, ui).toHaveLength(1);
    }
  });

  it('GST state codes are two digits, unique, and Chhattisgarh is 22', () => {
    expect(GST_STATES.every((s) => /^\d{2}$/.test(s.gstStateCode))).toBe(true);
    expect(unique(GST_STATES.map((s) => s.gstStateCode))).toBe(true);
    expect(unique(GST_STATES.map((s) => s.name))).toBe(true);
    expect(GST_STATES.find((s) => s.gstStateCode === '22')?.name).toBe('Chhattisgarh');
    expect(GST_STATES.map((s) => s.gstStateCode)).not.toContain('96');
  });

  it('countries are ISO alpha-2 codes, unique, and include India', () => {
    expect(COUNTRIES.every((c) => /^[A-Z]{2}$/.test(c.code))).toBe(true);
    expect(unique(COUNTRIES.map((c) => c.code))).toBe(true);
    expect(COUNTRIES.find((c) => c.code === 'IN')?.name).toBe('India');
  });

  it('language codes are ISO 639 (or "other") with a native label', () => {
    expect(LANGUAGES.every((l) => /^([a-z]{2,3}|other)$/.test(l.code) && l.nativeLabel.length > 0)).toBe(true);
    expect(unique(LANGUAGES.map((l) => l.code))).toBe(true);
  });

  it('the checksum changes with the data and with the version', () => {
    const a = checksumOf({ version: '1', data: [{ slug: 'a' }] });
    expect(checksumOf({ version: '1', data: [{ slug: 'a' }] })).toBe(a);
    expect(checksumOf({ version: '2', data: [{ slug: 'a' }] })).not.toBe(a);
    expect(checksumOf({ version: '1', data: [{ slug: 'b' }] })).not.toBe(a);
  });

  it('contains no "verified" wording', () => {
    expect(JSON.stringify(DATASETS.map((d) => d.data)).toLowerCase()).not.toContain('verif');
  });
});
