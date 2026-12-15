import { AppError, fieldError } from './errors';

// Cloudflare Turnstile (BUILD_SPEC §21): server-side check of the token the browser widget produces, for the public
// application and brand enquiry forms. Off when no secret is configured (local, tests). When it is on, a missing or
// rejected token is a field error on `turnstileToken`; if Cloudflare cannot be reached the form fails closed with
// 503 rather than letting unchecked submissions through.

const VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

export interface Captcha {
  enabled: boolean;
  verify(token: string | null | undefined): Promise<void>;
}

export function createCaptcha(secret: string | undefined, fetchImpl: typeof fetch = fetch): Captcha {
  if (!secret) return { enabled: false, verify: async () => undefined };
  return {
    enabled: true,
    async verify(token) {
      if (!token) throw fieldError('turnstileToken', 'Please complete the check and try again.');
      const ok = await (async () => {
        try {
          const res = await fetchImpl(VERIFY_URL, {
            method: 'POST',
            headers: { 'content-type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({ secret, response: token }),
            signal: AbortSignal.timeout(5000),
          });
          if (!res.ok) throw new Error(`siteverify answered ${res.status}`);
          return ((await res.json()) as { success?: unknown }).success === true;
        } catch {
          throw new AppError('SERVICE_UNAVAILABLE');
        }
      })();
      if (!ok) throw fieldError('turnstileToken', 'The check did not pass. Please try again.');
    },
  };
}
