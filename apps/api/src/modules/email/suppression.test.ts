import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { unsubscribeUrl, verifySvix, verifyUnsubscribe } from './suppression';

const secretBytes = Buffer.from('0123456789abcdef0123456789abcdef');
const secret = 'whsec_' + secretBytes.toString('base64');
const body = Buffer.from(JSON.stringify({ type: 'email.bounced', data: { email_id: 'abc' } }));
const signed = (id: string, ts: number, raw: Buffer) =>
  'v1,' + createHmac('sha256', secretBytes).update(`${id}.${ts}.`).update(raw).digest('base64');

describe('verifySvix', () => {
  const now = 1_800_000_000_000;
  const ts = String(now / 1000);

  it('accepts a genuine signature, including among several', () => {
    const sig = signed('msg_1', now / 1000, body);
    expect(verifySvix(secret, { id: 'msg_1', timestamp: ts, signature: sig }, body, now)).toBe(true);
    expect(verifySvix(secret, { id: 'msg_1', timestamp: ts, signature: `v1,AAAA ${sig}` }, body, now)).toBe(true);
  });

  it('rejects a changed body, id, secret, missing headers and old timestamps', () => {
    const sig = signed('msg_1', now / 1000, body);
    expect(verifySvix(secret, { id: 'msg_1', timestamp: ts, signature: sig }, Buffer.from('{}'), now)).toBe(false);
    expect(verifySvix(secret, { id: 'msg_2', timestamp: ts, signature: sig }, body, now)).toBe(false);
    expect(verifySvix('whsec_' + Buffer.from('another secret value 1234567890').toString('base64'), { id: 'msg_1', timestamp: ts, signature: sig }, body, now)).toBe(false);
    expect(verifySvix(secret, { id: undefined, timestamp: ts, signature: sig }, body, now)).toBe(false);
    expect(verifySvix(secret, { id: 'msg_1', timestamp: String(now / 1000 - 600), signature: signed('msg_1', now / 1000 - 600, body) }, body, now)).toBe(false);
    expect(verifySvix(secret, { id: 'msg_1', timestamp: ts, signature: 'v2,' + sig.slice(3) }, body, now)).toBe(false);
  });
});

describe('unsubscribe links', () => {
  const hashKey = Buffer.alloc(32, 7).toString('base64');
  const toHash = Buffer.alloc(32, 9);

  it('round-trip, and a changed address or signature is refused', () => {
    const u = new URL(unsubscribeUrl('https://creator.example', hashKey, toHash));
    expect(u.pathname).toBe('/api/v1/public/unsubscribe');
    const h = u.searchParams.get('h');
    const s = u.searchParams.get('s');
    expect(verifyUnsubscribe(hashKey, h, s)?.equals(toHash)).toBe(true);
    expect(verifyUnsubscribe(hashKey, Buffer.alloc(32, 8).toString('hex'), s)).toBeNull();
    expect(verifyUnsubscribe(hashKey, h, 'x'.repeat(43))).toBeNull();
    expect(verifyUnsubscribe(Buffer.alloc(32, 1).toString('base64'), h, s)).toBeNull();
    expect(verifyUnsubscribe(hashKey, undefined, s)).toBeNull();
    expect(verifyUnsubscribe(hashKey, 'not-hex', s)).toBeNull();
  });
});
