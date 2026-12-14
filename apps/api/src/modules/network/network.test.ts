import {
  buildSearchDocument,
  CATEGORIES,
  CATEGORY_SEARCH_ALIASES,
  COLLAB_REQUEST_ACTIONS,
  COLLAB_REQUEST_STATUSES,
  collabRequestAfter,
  CONNECTION_ACTIONS,
  CONNECTION_STATUSES,
  connectionAfter,
  featuredActive,
  foldText,
  matchesSearch,
  parseSearchQuery,
  phoneticKey,
  relationshipOf,
  trackedCollaboration,
  transliterate,
  type CollabRequestActor,
  type RequestSide,
} from '@grovyn/contracts';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { addDays } from '../../lib/dates';

// P6 rules: search in English, Devanagari and Hinglish (ADR-016) and the network state machines.

const doc = (name: string[], other: string[]) => buildSearchDocument({ name, other });
const food = (cat = 'Food and Culinary') => [cat, ...(CATEGORY_SEARCH_ALIASES[cat] ?? [])];
const aarohi = doc(
  ['Aarohi Cooks', 'aarohi-cooks', 'aarohi.cooks'],
  [
    'Home recipes from Raipur',
    'Raipur',
    'Raipur',
    'रायपुर',
    'Chhattisgarh',
    'India',
    ...food(),
    'Recipes',
    'Hindi हिन्दी',
  ]
);
const lata = doc(
  ['Lata Sings', 'lata-sings'],
  ['Folk songs from Bastar', 'Jagdalpur', 'Bastar', 'बस्तर', 'Chhattisgarh', ...food('Music')]
);

describe('folding and transliteration', () => {
  it('folds case, accents and punctuation and keeps Devanagari', () => {
    expect(foldText('Café-RAIPUR!  @aarohi.cooks')).toBe('cafe raipur aarohi cooks');
    expect(foldText('रायपुर, छत्तीसगढ़')).toBe('रायपुर छत्तीसगढ़');
  });

  it('romanises Devanagari, with matras, virama, anusvara and nukta forms', () => {
    expect(transliterate('रायपुर')).toBe('raayapura');
    expect(transliterate('खाना')).toBe('khaanaa');
    expect(transliterate('संगीत')).toBe('sangeeta');
    expect(transliterate('सफ़र')).toBe('safara');
    expect(transliterate('पढ़ाई')).toBe('parhaaee');
    expect(transliterate('क्या')).toBe('kyaa');
    expect(transliterate('२०२६')).toBe('2026');
  });

  it('gives Hinglish spellings and their Devanagari the same phonetic key', () => {
    const same = [
      ['raipur', 'रायपुर'],
      ['khana', 'खाना'],
      ['khaana', 'खाना'],
      ['bilaspur', 'बिलासपुर'],
      ['chhattisgarh', 'छत्तीसगढ़'],
      ['chattisgarh', 'छत्तीसगढ़'],
      ['sangeet', 'संगीत'],
      ['safar', 'सफ़र'],
    ] as const;
    for (const [latin, deva] of same)
      expect(phoneticKey(latin), `${latin} / ${deva}`).toBe(phoneticKey(transliterate(deva)));
    expect(phoneticKey('aarohi')).not.toBe(phoneticKey('rohi'));
  });

  it('never throws and always folds to the allowed alphabet (property)', () => {
    fc.assert(
      fc.property(fc.string(), (s) => {
        // eslint-disable-next-line no-misleading-character-class -- the whole Devanagari block, signs included
        expect(foldText(s)).toMatch(/^[a-z0-9\u0900-\u097F ]*$/);
        expect(phoneticKey(s)).toMatch(/^[a-z0-9]*$/);
        expect(() => parseSearchQuery(s)).not.toThrow();
      })
    );
  });
});

describe('matching', () => {
  it('finds by English, Devanagari and Hinglish', () => {
    for (const q of [
      'raipur',
      'RAIPUR',
      'रायपुर',
      'raipr',
      'Aarohi',
      'आरोही',
      'aarohi.cooks',
      'food',
      'khana',
      'khaana',
      'खाना',
      'recipes',
      'रसोई',
      'chattisgarh',
      'छत्तीसगढ़',
      'हिन्दी',
    ])
      expect(matchesSearch(aarohi, q), q).toBe(true);
    for (const q of ['sangeet', 'संगीत', 'gaana', 'bastar', 'बस्तर', 'jagdalpur', 'lata'])
      expect(matchesSearch(lata, q), q).toBe(true);
  });

  it('needs every word to match', () => {
    expect(matchesSearch(aarohi, 'khana raipur')).toBe(true);
    expect(matchesSearch(aarohi, 'khana bastar')).toBe(false);
    expect(matchesSearch(aarohi, 'sangeet')).toBe(false);
    expect(matchesSearch(lata, 'khana')).toBe(false);
  });

  it('ignores one-letter Latin words and empty queries match everything', () => {
    expect(parseSearchQuery('a b  c')).toEqual([]);
    expect(matchesSearch(aarohi, '  ')).toBe(true);
    expect(parseSearchQuery('क')).toHaveLength(1);
  });

  it('short keys match whole words only; long keys may match the start of a word', () => {
    // "rp" would match "rpr" (Raipur) as a prefix; short keys are exact so it does not.
    expect(matchesSearch(doc(['X'], ['Raipur']), 'rupa')).toBe(false);
    expect(matchesSearch(doc(['X'], ['Bilaspur']), 'bilas')).toBe(true);
  });

  it('has Hindi and Hinglish words for every category', () => {
    expect(Object.keys(CATEGORY_SEARCH_ALIASES).sort()).toEqual([...CATEGORIES].sort());
    for (const words of Object.values(CATEGORY_SEARCH_ALIASES)) expect(words.length).toBeGreaterThan(0);
  });
});

describe('connection state machine', () => {
  const sides: RequestSide[] = ['REQUESTER', 'RECIPIENT'];
  const allowed: Record<string, string> = {
    'PENDING ACCEPT RECIPIENT': 'ACCEPTED',
    'PENDING DECLINE RECIPIENT': 'DECLINED',
    'PENDING WITHDRAW REQUESTER': 'WITHDRAWN',
    'ACCEPTED REMOVE REQUESTER': 'REMOVED',
    'ACCEPTED REMOVE RECIPIENT': 'REMOVED',
  };
  it('allows exactly the listed transitions', () => {
    for (const s of CONNECTION_STATUSES)
      for (const a of CONNECTION_ACTIONS)
        for (const side of sides)
          expect(connectionAfter(s, a, side), `${s} ${a} ${side}`).toBe(allowed[`${s} ${a} ${side}`] ?? null);
  });
});

describe('collaboration request state machine', () => {
  const actors: CollabRequestActor[] = ['REQUESTER', 'RECIPIENT', 'SYSTEM'];
  const allowed: Record<string, string> = {
    'PENDING ACCEPT RECIPIENT': 'ACCEPTED',
    'PENDING DECLINE RECIPIENT': 'DECLINED',
    'PENDING WITHDRAW REQUESTER': 'WITHDRAWN',
    'PENDING EXPIRE SYSTEM': 'EXPIRED',
  };
  it('allows exactly the listed transitions', () => {
    for (const s of COLLAB_REQUEST_STATUSES)
      for (const a of COLLAB_REQUEST_ACTIONS)
        for (const by of actors)
          expect(collabRequestAfter(s, a, by), `${s} ${a} ${by}`).toBe(allowed[`${s} ${a} ${by}`] ?? null);
  });

  it('tracks as a zero-fee collaboration with one deliverable in 14 days', () => {
    expect(
      trackedCollaboration({
        kind: 'JOINT_SHOOT',
        partnerName: 'Lata Sings',
        idea: 'A monsoon shoot in Bastar',
        today: '2026-12-14',
        addDays,
      })
    ).toEqual({
      title: 'Joint shoot with Lata Sings',
      brief: 'A monsoon shoot in Bastar',
      agreedFeePaise: 0,
      deliverable: { title: 'Joint shoot', quantity: 1, dueOn: '2026-12-28', revisionLimit: 0 },
      usageScope: 'Shared between both creators',
      usageMonths: 0,
      advancePct: 0,
      payWithinDays: 0,
    });
  });
});

describe('relationship and featured', () => {
  it('derives where the viewer stands', () => {
    expect(relationshipOf(null)).toBe('NONE');
    expect(relationshipOf({ status: 'ACCEPTED', viewerIsRequester: false })).toBe('CONNECTED');
    expect(relationshipOf({ status: 'PENDING', viewerIsRequester: true })).toBe('REQUESTED');
    expect(relationshipOf({ status: 'PENDING', viewerIsRequester: false })).toBe('INCOMING');
  });

  it('is featured only between its dates and while not ended', () => {
    const f = { startsOn: '2026-12-10', endsOn: '2026-12-20', endedAt: null };
    expect(featuredActive(f, '2026-12-09')).toBe(false);
    expect(featuredActive(f, '2026-12-10')).toBe(true);
    expect(featuredActive(f, '2026-12-20')).toBe(true);
    expect(featuredActive(f, '2026-12-21')).toBe(false);
    expect(featuredActive({ ...f, endsOn: null }, '2030-01-01')).toBe(true);
    expect(featuredActive({ ...f, endedAt: new Date() }, '2026-12-14')).toBe(false);
  });
});
