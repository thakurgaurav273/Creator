import { INVITE_CODE_PATTERN, normaliseInviteCode } from '@grovyn/contracts';
import { describe, expect, it } from 'vitest';
import { hashInviteCode, newInviteCode } from './service';

describe('invite codes', () => {
  it('are GRV-XXXXX-XXXXX in Crockford base32 and do not repeat', () => {
    const codes = Array.from({ length: 500 }, newInviteCode);
    for (const c of codes) expect(c).toMatch(INVITE_CODE_PATTERN);
    expect(new Set(codes).size).toBe(500);
  });

  it('match however they were typed: case and spacing do not matter', () => {
    const c = newInviteCode();
    expect(normaliseInviteCode(` ${c.toLowerCase().replace(/-/g, ' - ')} `)).toBe(c);
    expect(hashInviteCode(c.toLowerCase())).toEqual(hashInviteCode(c));
  });

  it('hash to 32 bytes and differ per code', () => {
    const a = hashInviteCode(newInviteCode());
    expect(a).toHaveLength(32);
    expect(a.equals(hashInviteCode(newInviteCode()))).toBe(false);
  });
});
