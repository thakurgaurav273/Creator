import {
  canProfileTransition,
  isValidSlug,
  parseAudienceLines,
  PROFILE_ACTIONS,
  PROFILE_STATUSES,
  profileStrength,
  publishChecklist,
  referrerBucket,
  slugCandidate,
  slugify,
  type ProfileAction,
  type ProfileFacts,
  type ProfileStatus,
} from '@grovyn/contracts';
import { describe, expect, it } from 'vitest';
import { sniffImage } from '../media/service';
import { mediaLinks } from '../media/urls';
import { compose, esc, scriptJson } from '../public/service';

// P3 pure rules: profile state machine, slugs, referrer buckets, publish checklist and strength, audience lines,
// signed media URLs, image sniffing, SSR escaping.

describe('profile state machine', () => {
  const allowed: [ProfileStatus, ProfileAction, ProfileStatus][] = [
    ['DRAFT', 'SUBMIT', 'IN_REVIEW'],
    ['DRAFT', 'HIDE', 'HIDDEN_BY_ADMIN'],
    ['IN_REVIEW', 'WITHDRAW', 'DRAFT'],
    ['IN_REVIEW', 'APPROVE', 'PUBLISHED'],
    ['IN_REVIEW', 'REQUEST_CHANGES', 'CHANGES_REQUESTED'],
    ['IN_REVIEW', 'HIDE', 'HIDDEN_BY_ADMIN'],
    ['CHANGES_REQUESTED', 'SUBMIT', 'IN_REVIEW'],
    ['CHANGES_REQUESTED', 'HIDE', 'HIDDEN_BY_ADMIN'],
    ['PUBLISHED', 'UNPUBLISH', 'HIDDEN_BY_CREATOR'],
    ['PUBLISHED', 'HIDE', 'HIDDEN_BY_ADMIN'],
    ['HIDDEN_BY_CREATOR', 'REPUBLISH', 'PUBLISHED'],
    ['HIDDEN_BY_CREATOR', 'HIDE', 'HIDDEN_BY_ADMIN'],
    ['HIDDEN_BY_ADMIN', 'RESTORE', 'PUBLISHED'],
    ['HIDDEN_BY_ADMIN', 'RESTORE', 'DRAFT'],
  ];
  const key = (f: string, a: string, t: string) => `${f} ${a} ${t}`;
  const ok = new Set(allowed.map(([f, a, t]) => key(f, a, t)));

  it('allows exactly the listed transitions and nothing else', () => {
    for (const from of PROFILE_STATUSES)
      for (const action of PROFILE_ACTIONS)
        for (const to of PROFILE_STATUSES) expect(canProfileTransition(from, action, to), key(from, action, to)).toBe(ok.has(key(from, action, to)));
  });

  it('only staff actions leave HIDDEN_BY_ADMIN, and a profile becomes public only by APPROVE, REPUBLISH or RESTORE', () => {
    for (const a of ['SUBMIT', 'REPUBLISH', 'WITHDRAW', 'UNPUBLISH'] as const)
      for (const to of PROFILE_STATUSES) expect(canProfileTransition('HIDDEN_BY_ADMIN', a, to)).toBe(false);
    const intoPublished = allowed.filter(([, , t]) => t === 'PUBLISHED').map(([f, a]) => `${f}:${a}`);
    expect(intoPublished.sort()).toEqual(['HIDDEN_BY_ADMIN:RESTORE', 'HIDDEN_BY_CREATOR:REPUBLISH', 'IN_REVIEW:APPROVE']);
  });
});

describe('slugs', () => {
  it.each([
    ['Test Creator 001', 'test-creator-001'],
    ['  Ánanya  Ñúñez  ', 'ananya-nunez'],
    ['Tom & Jerry', 'tom-and-jerry'],
    ['राहुल', 'raahul'],
    ['प्रिया शर्मा', 'priyaa-sharmaa'],
    ['ज़ैनब', 'zainab'],
    ['A', 'creator-a'],
    ['!!!', 'creator'],
    ['Admin', 'admin-creator'],
    ['x'.repeat(80), 'x'.repeat(50)],
  ])('slugify(%j) = %j', (name, slug) => {
    expect(slugify(name)).toBe(slug);
    expect(isValidSlug(slug)).toBe(true);
  });

  it('tries base, base-2, base-3 within 50 characters', () => {
    expect(slugCandidate('asha', 1)).toBe('asha');
    expect(slugCandidate('asha', 2)).toBe('asha-2');
    const long = 'a'.repeat(50);
    expect(slugCandidate(long, 12)).toHaveLength(50);
    expect(slugCandidate(long, 12).endsWith('-12')).toBe(true);
  });

  it('rejects reserved and malformed slugs', () => {
    for (const s of ['admin', 'verified', 'creators', '-abc', 'abc-', 'ab', 'Abc', 'a_b']) expect(isValidSlug(s), s).toBe(false);
  });
});

describe('referrer buckets', () => {
  it.each([
    [null, 'DIRECT'],
    ['', 'DIRECT'],
    ['https://l.instagram.com/?u=x', 'INSTAGRAM'],
    ['https://www.instagram.com/p/1', 'INSTAGRAM'],
    ['https://wa.me/91', 'WHATSAPP'],
    ['https://web.whatsapp.com/', 'WHATSAPP'],
    ['https://m.youtube.com/watch?v=1', 'YOUTUBE'],
    ['https://youtu.be/x', 'YOUTUBE'],
    ['https://www.google.co.in/', 'SEARCH'],
    ['https://creator.test/creators', 'GROVYN'],
    ['https://grovyn.in/', 'GROVYN'],
    ['https://notinstagram.com/', 'OTHER'],
    ['android-app://com.example', 'OTHER'],
    ['not a url', 'OTHER'],
  ])('%j → %s', (ref, bucket) => {
    expect(referrerBucket(ref, 'creator.test')).toBe(bucket);
  });
});

describe('publish checklist and strength', () => {
  const empty: ProfileFacts = {
    displayName: 'Asha',
    primaryCategory: false,
    city: null,
    headline: '  ',
    about: null,
    hasAvatar: false,
    portfolioCount: 0,
    featuredCount: 0,
    caseStudyCount: 0,
    enabledLinkCount: 0,
    activeServiceCount: 0,
    audienceRowCount: 0,
  };

  it('needs display name, category, city, headline and a piece of work or a link', () => {
    const missing = (f: ProfileFacts) => publishChecklist(f).filter((c) => !c.done).map((c) => c.key);
    expect(missing(empty)).toEqual(['category', 'city', 'headline', 'workOrLink']);
    expect(missing({ ...empty, primaryCategory: true, city: 'Raipur', headline: 'Food', enabledLinkCount: 1 })).toEqual([]);
    expect(missing({ ...empty, primaryCategory: true, city: 'Raipur', headline: 'Food', portfolioCount: 1 })).toEqual([]);
  });

  it('scores 8 checks; the photo counts only with an avatar', () => {
    expect(profileStrength(empty).percent).toBe(0);
    const full: ProfileFacts = {
      ...empty,
      hasAvatar: true,
      headline: 'Food',
      about: 'x'.repeat(41),
      featuredCount: 3,
      activeServiceCount: 1,
      enabledLinkCount: 1,
      caseStudyCount: 1,
      audienceRowCount: 1,
    };
    expect(profileStrength(full).percent).toBe(100);
    expect(profileStrength({ ...full, hasAvatar: false }).percent).toBe(88);
    expect(profileStrength({ ...full, about: 'x'.repeat(40) }).checks.find((c) => c.key === 'about')?.done).toBe(false);
  });
});

it('parses audience lines at the first colon and skips blanks', () => {
  expect(parseAudienceLines('Raipur: 40%\n\n  Age 18–24 : 55%\r\nTime: 10:30 pm\nNo value')).toEqual([
    { label: 'Raipur', value: '40%' },
    { label: 'Age 18–24', value: '55%' },
    { label: 'Time', value: '10:30 pm' },
    { label: 'No value', value: '' },
  ]);
});

describe('signed media URLs', () => {
  const key = Buffer.alloc(32, 7).toString('base64');
  const now = Date.UTC(2026, 11, 14, 10, 20);
  const links = mediaLinks('https://creator.test', key, () => now);
  const id = '11111111-2222-4333-8444-555555555555';
  const parts = (url: string) => Object.fromEntries(new URL(url).searchParams) as { exp: string; sig: string };

  it('public URLs carry no signature', () => {
    expect(links.publicUrl(id, 'small')).toBe(`https://creator.test/api/v1/media/${id}/small`);
  });

  it('a signed URL works for its id and variant until it expires, and is stable within the hour', () => {
    const url = links.signed(id, 'large');
    const { exp, sig } = parts(url);
    expect(links.verify(id, 'large', exp, sig, now)).toBe(true);
    expect(links.signed(id, 'large')).toBe(mediaLinks('https://creator.test', key, () => now + 60_000).signed(id, 'large'));
    expect(Number(exp) * 1000 - now).toBeGreaterThan(3600_000);
    expect(Number(exp) * 1000 - now).toBeLessThanOrEqual(7200_000);
    expect(links.verify(id, 'small', exp, sig, now)).toBe(false);
    expect(links.verify('11111111-2222-4333-8444-555555555556', 'large', exp, sig, now)).toBe(false);
    expect(links.verify(id, 'large', String(Number(exp) + 3600), sig, now)).toBe(false);
    expect(links.verify(id, 'large', exp, sig, Number(exp) * 1000 + 1)).toBe(false);
    expect(links.verify(id, 'large', undefined, sig, now)).toBe(false);
    expect(mediaLinks('https://creator.test', Buffer.alloc(32, 8).toString('base64'), () => now).verify(id, 'large', exp, sig, now)).toBe(false);
  });
});

it('recognises JPEG, PNG and WebP by their first bytes only', () => {
  expect(sniffImage(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg');
  expect(sniffImage(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]))).toBe('image/png');
  expect(sniffImage(Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBPVP8 ')]))).toBe('image/webp');
  expect(sniffImage(Buffer.from('GIF89a'))).toBeNull();
  expect(sniffImage(Buffer.from('<svg/>'))).toBeNull();
  expect(sniffImage(Buffer.alloc(0))).toBeNull();
});

describe('SSR HTML', () => {
  it('escapes text and keeps script JSON inside its block', () => {
    expect(esc(`<a href="x">'&'</a>`)).toBe('&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;');
    const json = scriptJson({ t: '</script><script>alert(1)</script>', u: 'a b' });
    expect(json).not.toContain('</script>');
    expect(json).not.toContain(' ');
    expect(JSON.parse(json)).toEqual({ t: '</script><script>alert(1)</script>', u: 'a b' });
  });

  it('injects into the web shell when it has a root, otherwise makes a standalone page', () => {
    const shell = '<!doctype html><html><head><title>Grovyn</title><script type="module" src="/a.js"></script></head><body><div id="root"></div></body></html>';
    const out = compose(shell, '<title>T</title>', '<main>$& body</main>');
    expect(out).toContain('<title>T</title>');
    expect(out).not.toContain('<title>Grovyn</title>');
    expect(out).toContain('<div id="root"><main>$& body</main></div>');
    expect(out).toContain('src="/a.js"');
    const alone = compose(null, '<title>T</title>', '<main>b</main>');
    expect(alone.startsWith('<!doctype html>')).toBe(true);
    expect(compose('<html>no root</html>', '<title>T</title>', 'b')).toContain('<!doctype html>');
  });
});
