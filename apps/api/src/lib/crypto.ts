import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

// BUILD_SPEC §9: tokens ≥32 random bytes stored as SHA-256 and compared in constant time; field encryption with
// AES-256-GCM and the key id stored with the ciphertext so keys can rotate (rotate-keys CLI).

/** A URL-safe random token (32 bytes → 43 characters). The raw value is only ever sent to the user. */
export const randomToken = (bytes = 32): string => randomBytes(bytes).toString('base64url');

export const sha256 = (value: string): Buffer => createHash('sha256').update(value, 'utf8').digest();

export const sha256Hex = (value: string): string => createHash('sha256').update(value, 'utf8').digest('hex');

export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a, 'utf8');
  const y = Buffer.from(b, 'utf8');
  return x.length === y.length && timingSafeEqual(x, y);
}

/**
 * Pseudonymous identifier for an IP address or email in logs, rate limits and duplicate checks. Keyed, so the
 * value cannot be reversed by hashing a list of addresses without the key.
 */
export const pseudonym = (hashKey: string, kind: 'ip' | 'email', value: string): Buffer =>
  createHmac('sha256', Buffer.from(hashKey, 'base64')).update(`${kind}:${value.trim().toLowerCase()}`).digest();

export interface KeyRing {
  keys: Map<string, Buffer>;
  activeId: string;
}

// Format: v1.<keyId>.<iv>.<tag>.<ciphertext>, each part base64url. The key id lets old data be decrypted after
// a rotation; `v1` leaves room for a future format.
export function encrypt(ring: KeyRing, plaintext: string): string {
  const key = ring.keys.get(ring.activeId);
  if (!key) throw new Error('active encryption key is not in the key ring');
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const ct = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  return ['v1', ring.activeId, iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), ct.toString('base64url')].join('.');
}

export function decrypt(ring: KeyRing, value: string): string {
  const parts = value.split('.');
  if (parts.length !== 5 || parts[0] !== 'v1') throw new Error('unrecognised ciphertext format');
  const [, keyId, iv, tag, ct] = parts as [string, string, string, string, string];
  const key = ring.keys.get(keyId);
  if (!key) throw new Error(`encryption key "${keyId}" is not in the key ring`);
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64url'));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(ct, 'base64url')), decipher.final()]).toString('utf8');
}

export const keyIdOf = (value: string): string | null => {
  const parts = value.split('.');
  return parts.length === 5 && parts[0] === 'v1' ? (parts[1] ?? null) : null;
};

/** "neha@example.com" → "ne***@example.com" (admin email log; the full address is never stored there). */
export function maskEmail(email: string): string {
  const [local = '', domain = ''] = email.split('@');
  return `${local.slice(0, 2)}***@${domain}`;
}
