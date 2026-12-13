import { randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import { hasPermission, PERMISSIONS, STAFF_ROLES } from '@grovyn/contracts';
import { describe, expect, it } from 'vitest';
import { assertAcceptablePassword, hashPassword, loadPasswordPolicy, verifyPassword } from '../modules/auth/passwords';
import { decrypt, encrypt, keyIdOf, maskEmail, pseudonym, randomToken, safeEqual, sha256 } from './crypto';
import { addDays, dateIn } from './dates';
import { AppError } from './errors';
import { canonicalJson } from './idempotency';
import { TOKEN_TTL_MINUTES } from './tokens';

const ring = { keys: new Map([['a', randomBytes(32)]]), activeId: 'a' };

describe('crypto', () => {
  it('tokens are 32 random bytes, URL-safe, and stored as SHA-256', () => {
    const t = randomToken();
    expect(t).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(randomToken()).not.toBe(t);
    expect(sha256(t)).toHaveLength(32);
  });

  it('AES-256-GCM round-trips, uses a fresh IV, records the key id and detects tampering', () => {
    const c1 = encrypt(ring, 'ABCDE1234F');
    const c2 = encrypt(ring, 'ABCDE1234F');
    expect(c1).not.toBe(c2);
    expect(keyIdOf(c1)).toBe('a');
    expect(decrypt(ring, c1)).toBe('ABCDE1234F');
    const parts = c1.split('.');
    const ct = Buffer.from(parts[4] as string, 'base64url');
    ct[0] = (ct[0] as number) ^ 1;
    parts[4] = ct.toString('base64url');
    expect(() => decrypt(ring, parts.join('.'))).toThrow();
    expect(() => decrypt({ keys: new Map(), activeId: 'a' }, c1)).toThrow(/not in the key ring/);
  });

  it('pseudonyms are keyed and case-insensitive', () => {
    const k1 = randomBytes(32).toString('base64');
    const k2 = randomBytes(32).toString('base64');
    expect(pseudonym(k1, 'email', 'A@Example.com').equals(pseudonym(k1, 'email', 'a@example.com'))).toBe(true);
    expect(pseudonym(k1, 'email', 'a@example.com').equals(pseudonym(k2, 'email', 'a@example.com'))).toBe(false);
    expect(pseudonym(k1, 'ip', '1.2.3.4').equals(pseudonym(k1, 'email', '1.2.3.4'))).toBe(false);
  });

  it('safeEqual and maskEmail', () => {
    expect(safeEqual('abc', 'abc')).toBe(true);
    expect(safeEqual('abc', 'abd')).toBe(false);
    expect(safeEqual('abc', 'abcd')).toBe(false);
    expect(maskEmail('neha@example.com')).toBe('ne***@example.com');
  });
});

describe('one-time link lifetimes (BUILD_SPEC §10: unit-test 72h / 30m / 24h)', () => {
  it.each([
    ['CLAIM', 72 * 60],
    ['PASSWORD_RESET', 30],
    ['STAFF_INVITE', 24 * 60],
    ['EMAIL_CHANGE', 24 * 60],
    ['APPLICATION_CONFIRM', 24 * 60],
    ['APPLICATION_STATUS', 24 * 60],
  ] as const)('%s lasts %i minutes', (purpose, minutes) => {
    expect(TOKEN_TTL_MINUTES[purpose]).toBe(minutes);
  });
});

describe('passwords', () => {
  const policy = loadPasswordPolicy(resolve(import.meta.dirname, '../../data'));

  it('argon2id hashes verify, and the wrong password or a missing hash fails', async () => {
    const h = await hashPassword('correct horse battery staple');
    expect(h.startsWith('$argon2id$')).toBe(true);
    expect(await verifyPassword(h, 'correct horse battery staple')).toBe(true);
    expect(await verifyPassword(h, 'wrong horse battery staple')).toBe(false);
    expect(await verifyPassword(null, 'anything')).toBe(false);
    expect(await verifyPassword('not-a-hash', 'anything')).toBe(false);
  });

  it('rejects common passwords (case-insensitive) and passwords containing the email name', () => {
    expect(policy.isCommon('qwertyuiop')).toBe(true);
    expect(policy.isCommon('QwertyUIOP')).toBe(true);
    expect(policy.isCommon('1234567890')).toBe(true);
    expect(policy.isCommon('a-long-unusual-passphrase-001')).toBe(false);
    expect(() => assertAcceptablePassword(policy, 'qwertyuiop', 'x@example.com')).toThrow(AppError);
    try {
      assertAcceptablePassword(policy, 'nehasharma-2026', 'nehasharma@example.com');
      expect.unreachable();
    } catch (e) {
      expect((e as AppError).fields?.password).toBe('Choose a password that does not contain your email address.');
    }
    expect(() => assertAcceptablePassword(policy, 'a-long-unusual-passphrase-001', 'neha@example.com')).not.toThrow();
  });
});

describe('dates', () => {
  it('calendar date in Asia/Kolkata crosses midnight at 18:30 UTC', () => {
    expect(dateIn('Asia/Kolkata', new Date('2026-12-12T18:29:59Z'))).toBe('2026-12-12');
    expect(dateIn('Asia/Kolkata', new Date('2026-12-12T18:30:00Z'))).toBe('2026-12-13');
  });
  it('adds calendar days across month and year ends', () => {
    expect(addDays('2026-12-12', 30)).toBe('2027-01-11');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
  });
});

describe('idempotency body hash', () => {
  it('ignores key order but not values', () => {
    expect(canonicalJson({ b: 1, a: [1, { y: 2, x: 1 }] })).toBe(canonicalJson({ a: [1, { x: 1, y: 2 }], b: 1 }));
    expect(canonicalJson({ a: 1 })).not.toBe(canonicalJson({ a: 2 }));
  });
});

describe('staff permissions (Q1)', () => {
  it('matches the admin panel map', () => {
    expect(PERMISSIONS.decide).toEqual(['SUPER_ADMIN', 'ADMIN', 'REVIEWER']);
    expect(hasPermission(['SUPPORT'], 'review')).toBe(true);
    expect(hasPermission(['SUPPORT'], 'decide')).toBe(false);
    expect(hasPermission(['LEAD_MANAGER'], 'review')).toBe(false);
    expect(hasPermission(['REVIEWER', 'LEAD_MANAGER'], 'leadsW')).toBe(true);
    expect(STAFF_ROLES.filter((r) => hasPermission([r], 'super'))).toEqual(['SUPER_ADMIN']);
  });
});
