import { describe, expect, it, vi } from 'vitest';
import { AppError } from './errors';
import { createCaptcha } from './captcha';

const answer = (body: unknown, ok = true) =>
  vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => ({ ok, status: ok ? 200 : 500, json: async () => body }) as Response);

describe('captcha', () => {
  it('is off without a secret and accepts anything', async () => {
    const c = createCaptcha(undefined);
    expect(c.enabled).toBe(false);
    await expect(c.verify(undefined)).resolves.toBeUndefined();
  });

  it('requires a token when on', async () => {
    const f = answer({ success: true });
    await expect(createCaptcha('secret-key-1', f).verify(null)).rejects.toMatchObject({ fields: { turnstileToken: expect.any(String) } });
    expect(f).not.toHaveBeenCalled();
  });

  it('passes on success, sends the secret and token, and fails on a rejected token', async () => {
    const f = answer({ success: true });
    await createCaptcha('secret-key-1', f).verify('tok');
    const init = f.mock.calls[0]?.[1];
    expect(String(init?.body)).toBe('secret=secret-key-1&response=tok');
    await expect(createCaptcha('secret-key-1', answer({ success: false })).verify('tok')).rejects.toMatchObject({
      fields: { turnstileToken: expect.any(String) },
    });
  });

  it('fails closed with 503 when Cloudflare cannot be reached or answers an error', async () => {
    const down = vi.fn(async () => {
      throw new Error('network');
    });
    await expect(createCaptcha('secret-key-1', down).verify('tok')).rejects.toMatchObject({ status: 503 });
    await expect(createCaptcha('secret-key-1', answer({}, false)).verify('tok')).rejects.toBeInstanceOf(AppError);
  });
});
