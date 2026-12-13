import { describe, expect, it } from 'vitest';
import { backoffSeconds } from './runner';

describe('backoffSeconds', () => {
  it('doubles from 30 s with no jitter at the midpoint', () => {
    const mid = () => 0.5;
    expect([1, 2, 3, 4, 5].map((a) => backoffSeconds(a, mid))).toEqual([30, 60, 120, 240, 480]);
  });

  it('is capped at 6 hours', () => {
    expect(backoffSeconds(30, () => 0.5)).toBe(6 * 60 * 60);
  });

  it('jitters within ±20 %', () => {
    expect(backoffSeconds(1, () => 0)).toBe(24);
    expect(backoffSeconds(1, () => 1)).toBe(36);
  });
});
