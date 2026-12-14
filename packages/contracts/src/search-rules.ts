// Directory search rules (BUILD_SPEC §14 P6: "search works for English, Devanagari and Hinglish"; ADR-016).
// The API stores, per creator, a folded search document (searchText), a phonetic key per word (searchKeys) and the
// folded name and handles (searchName). A query matches when every token is found in the document, either as text
// or by its phonetic key, so "Raipur", "रायपुर" and "raipur" find the same creators, and "khaana", "khana" and
// "खाना" find food creators. Pure functions: the server and tests use the same code.

// ---------------------------------------------------------------------------------------------------------------
// Devanagari → Latin (a simple, Hinglish-style romanisation; it only feeds matching, it is never shown)

const CONSONANTS: Record<string, string> = {
  क: 'k',
  ख: 'kh',
  ग: 'g',
  घ: 'gh',
  ङ: 'ng',
  च: 'ch',
  छ: 'chh',
  ज: 'j',
  झ: 'jh',
  ञ: 'ny',
  ट: 't',
  ठ: 'th',
  ड: 'd',
  ढ: 'dh',
  ण: 'n',
  त: 't',
  थ: 'th',
  द: 'd',
  ध: 'dh',
  न: 'n',
  प: 'p',
  फ: 'ph',
  ब: 'b',
  भ: 'bh',
  म: 'm',
  य: 'y',
  र: 'r',
  ल: 'l',
  ळ: 'l',
  व: 'v',
  श: 'sh',
  ष: 'sh',
  स: 's',
  ह: 'h',
};
/** Consonant + nukta (U+093C): the Urdu/borrowed sounds. */
const NUKTA_FORMS: Record<string, string> = { क: 'q', ख: 'kh', ग: 'g', ज: 'z', ड: 'r', ढ: 'rh', फ: 'f', य: 'y' };
const VOWELS: Record<string, string> = {
  अ: 'a',
  आ: 'aa',
  इ: 'i',
  ई: 'ee',
  उ: 'u',
  ऊ: 'oo',
  ऋ: 'ri',
  ए: 'e',
  ऐ: 'ai',
  ओ: 'o',
  औ: 'au',
  ऑ: 'o',
  ऍ: 'e',
};
const MATRAS: Record<string, string> = {
  'ा': 'aa',
  'ि': 'i',
  'ी': 'ee',
  'ु': 'u',
  'ू': 'oo',
  'ृ': 'ri',
  'े': 'e',
  'ै': 'ai',
  'ो': 'o',
  'ौ': 'au',
  'ॉ': 'o',
  'ॅ': 'e',
};
const SIGNS: Record<string, string> = { 'ं': 'n', 'ँ': 'n', 'ः': 'h', ॐ: 'om', '।': ' ', '॥': ' ' };
const VIRAMA = '्';
const NUKTA = '़';
const DEVANAGARI_RE = /[\u0900-\u097F]/;

export const hasDevanagari = (s: string): boolean => DEVANAGARI_RE.test(s);

/** Romanises Devanagari letters; everything else passes through. "रायपुर" → "raayapura", "खाना" → "khaanaa". */
export function transliterate(input: string): string {
  const s = input.normalize('NFD');
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const ch = s[i] as string;
    const code = ch.charCodeAt(0);
    if (code >= 0x966 && code <= 0x96f) {
      out += String(code - 0x966);
      continue;
    }
    const cons = CONSONANTS[ch];
    if (cons !== undefined) {
      let base = cons;
      let j = i + 1;
      if (s[j] === NUKTA) {
        base = NUKTA_FORMS[ch] ?? cons;
        j++;
      }
      const next = s[j];
      if (next === VIRAMA) {
        out += base;
        i = j;
      } else if (next !== undefined && MATRAS[next] !== undefined) {
        out += base + MATRAS[next];
        i = j;
      } else {
        out += base + 'a';
        i = j - 1;
      }
      continue;
    }
    if (VOWELS[ch] !== undefined) out += VOWELS[ch];
    else if (MATRAS[ch] !== undefined) out += MATRAS[ch];
    else if (SIGNS[ch] !== undefined) out += SIGNS[ch];
    else if (ch === NUKTA || ch === VIRAMA) continue;
    else out += ch;
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// Folding and phonetic keys

/**
 * Lower case, Latin accents removed (é → e), punctuation to spaces; Devanagari letters and signs are kept.
 * "Café-Raipur!" → "cafe raipur".
 */
export function foldText(input: string): string {
  return (
    input
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      // The whole Devanagari block on purpose, combining signs (matras, nukta, virama) included.
      // eslint-disable-next-line no-misleading-character-class
      .replace(/[^a-z0-9\u0900-\u097F]+/g, ' ')
      .trim()
      .replace(/\s+/g, ' ')
  );
}

/** Words of a folded text; Devanagari words also give their romanised form. */
export function searchWords(input: string): string[] {
  const words = foldText(input).split(' ').filter(Boolean);
  const out: string[] = [];
  for (const w of words) {
    out.push(w);
    if (hasDevanagari(w)) {
      const t = foldText(transliterate(w));
      if (t) out.push(...t.split(' '));
    }
  }
  return out;
}

/**
 * A spelling-tolerant key for one Latin word: common Hinglish digraphs are merged (chh/ch → c, sh → s, kh → k, ph → f,
 * bh → b, th → t, dh → d, gh → g, jh → j, w → v, z → j, q → k), then vowels, y and h are dropped and doubled letters
 * collapsed. A leading vowel leaves a "0" so "aarohi" (0r) and "rohi" (r) differ. Digits are kept.
 * "khaana" and "khana" → "kn"; "raipur" and "raayapura" → "rpr"; "chhattisgarh" → "ctsgr".
 */
export function phoneticKey(word: string): string {
  let w = foldText(word).replace(/[^a-z0-9]/g, '');
  if (!w) return '';
  const lead = /^[aeiou]/.test(w) ? '0' : '';
  w = w
    .replace(/ck/g, 'k')
    .replace(/chh|ch/g, 'C')
    .replace(/c/g, 'k')
    .replace(/C/g, 'c')
    .replace(/sh/g, 's')
    .replace(/kh/g, 'k')
    .replace(/ph/g, 'f')
    .replace(/bh/g, 'b')
    .replace(/th/g, 't')
    .replace(/dh/g, 'd')
    .replace(/gh/g, 'g')
    .replace(/jh/g, 'j')
    .replace(/x/g, 'ks')
    .replace(/w/g, 'v')
    .replace(/z/g, 'j')
    .replace(/q/g, 'k')
    .replace(/[aeiouyh]/g, '')
    .replace(/(.)\1+/g, '$1');
  return lead + w;
}

// ---------------------------------------------------------------------------------------------------------------
// Category words in Hindi and Hinglish (so "khana", "safar" or "संगीत" find the right creators)

export const CATEGORY_SEARCH_ALIASES: Record<string, readonly string[]> = {
  'Food and Culinary': [
    'food',
    'foodie',
    'khana',
    'khaana',
    'rasoi',
    'recipe',
    'recipes',
    'cooking',
    'chef',
    'खाना',
    'भोजन',
    'रसोई',
    'व्यंजन',
    'खानपान',
  ],
  'Travel and Tourism': [
    'travel',
    'safar',
    'ghumna',
    'ghoomna',
    'yatra',
    'tourism',
    'trip',
    'सफ़र',
    'सफर',
    'यात्रा',
    'घूमना',
    'पर्यटन',
  ],
  Photography: ['photo', 'photos', 'photographer', 'tasveer', 'फोटो', 'फ़ोटो', 'तस्वीर', 'फोटोग्राफी'],
  'Film and Production': ['film', 'filmmaker', 'movie', 'cinema', 'फिल्म', 'फ़िल्म', 'सिनेमा'],
  Videography: ['video', 'videographer', 'वीडियो'],
  'Fashion and Style': ['fashion', 'style', 'kapde', 'kapda', 'फैशन', 'कपड़े', 'स्टाइल'],
  Beauty: ['beauty', 'makeup', 'skincare', 'saundarya', 'सौंदर्य', 'मेकअप'],
  'Fitness and Wellness': ['fitness', 'gym', 'yoga', 'vyayam', 'sehat', 'health', 'फिटनेस', 'योग', 'व्यायाम', 'सेहत'],
  Lifestyle: ['lifestyle', 'vlog', 'vlogger', 'जीवनशैली', 'व्लॉग'],
  Music: ['music', 'gaana', 'gana', 'sangeet', 'geet', 'singer', 'गाना', 'संगीत', 'गीत'],
  'Art and Illustration': ['art', 'artist', 'kala', 'chitra', 'painting', 'कला', 'चित्र', 'चित्रकारी'],
  'Comedy and Entertainment': ['comedy', 'funny', 'hasya', 'mazaak', 'मज़ाक', 'मजाक', 'कॉमेडी', 'हास्य', 'मनोरंजन'],
  Education: ['education', 'padhai', 'shiksha', 'teacher', 'study', 'शिक्षा', 'पढ़ाई'],
  Technology: ['tech', 'technology', 'gadget', 'gadgets', 'तकनीक', 'टेक'],
  Gaming: ['gaming', 'gamer', 'game', 'khel', 'गेमिंग', 'खेल'],
  Business: ['business', 'vyapar', 'startup', 'व्यापार', 'बिज़नेस', 'बिजनेस'],
  'Culture and Community': ['culture', 'sanskriti', 'lok', 'folk', 'parampara', 'संस्कृति', 'लोक', 'परंपरा'],
  'Other Creative Fields': ['creative', 'रचनात्मक'],
};

// ---------------------------------------------------------------------------------------------------------------
// Documents and queries

export interface SearchDocument {
  /** Folded words, with romanised Devanagari: for substring matches in any script. */
  searchText: string;
  /** " k1 k2 … ": one phonetic key per word, padded with spaces for whole-word and prefix matches. */
  searchKeys: string;
  /** Folded name, link and handles: a match here ranks first. */
  searchName: string;
}

/** Builds the stored document from the public, searchable fields of a profile (never private data). */
export function buildSearchDocument(v: {
  name: readonly (string | null | undefined)[];
  other: readonly (string | null | undefined)[];
}): SearchDocument {
  const nameWords = [...new Set(v.name.flatMap((x) => (x ? searchWords(x) : [])))];
  const words = [...new Set([...nameWords, ...v.other.flatMap((x) => (x ? searchWords(x) : []))])];
  const keys = [
    ...new Set(
      words
        .filter((w) => !hasDevanagari(w))
        .map(phoneticKey)
        .filter(Boolean)
    ),
  ];
  return {
    searchText: words.join(' '),
    searchKeys: keys.length ? ` ${keys.join(' ')} ` : '',
    searchName: nameWords.join(' '),
  };
}

export interface QueryToken {
  /** Folded text to find as a substring (any script). */
  texts: string[];
  /** Phonetic key; null when too short to be useful. */
  key: string | null;
  /** true: the key must equal a word's key; false: a word's key may start with it. */
  exactKey: boolean;
}

/** Keys of at most this length must match a whole word; longer keys may match a word's start. */
export const EXACT_KEY_MAX = 3;
/** At most this many tokens are used from one query. */
export const MAX_QUERY_TOKENS = 6;

/**
 * Splits a query into tokens. Single Latin letters are ignored (they match everything); Devanagari tokens carry their
 * romanised form too. "Raipur khana" → two tokens; "रायपुर" → texts ["रायपुर", "raayapura"], key "rpr".
 */
export function parseSearchQuery(q: string): QueryToken[] {
  const out: QueryToken[] = [];
  for (const w of foldText(q).split(' ')) {
    if (!w || (w.length < 2 && !hasDevanagari(w))) continue;
    const latin = hasDevanagari(w) ? foldText(transliterate(w)).replace(/ /g, '') : w;
    const key = phoneticKey(latin);
    out.push({
      texts: [...new Set([w, latin])].filter(Boolean),
      key: key.length >= 2 ? key : null,
      exactKey: key.length <= EXACT_KEY_MAX,
    });
    if (out.length === MAX_QUERY_TOKENS) break;
  }
  return out;
}

/** The same match the database runs, for tests and in-memory lists: every token in the text or by key. */
export function matchesSearch(doc: SearchDocument, q: string): boolean {
  const tokens = parseSearchQuery(q);
  if (!tokens.length) return true;
  return tokens.every(
    (t) =>
      t.texts.some((x) => doc.searchText.includes(x)) ||
      (t.key !== null && doc.searchKeys.includes(t.exactKey ? ` ${t.key} ` : ` ${t.key}`))
  );
}
