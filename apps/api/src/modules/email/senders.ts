import nodemailer from 'nodemailer';
import type { Rendered } from './templates';

// Email provider adapters (BUILD_SPEC §4: Resend default, Mailpit locally via SMTP).

export interface OutgoingEmail extends Rendered {
  from: string;
  to: string;
  /** Stable per email_log row, so a provider that supports it drops a retried duplicate. */
  idempotencyKey: string;
  /** Extra headers (List-Unsubscribe on non-essential email). */
  headers?: Record<string, string>;
}

export interface EmailSender {
  readonly name: 'smtp' | 'resend' | 'log' | 'test';
  /** Resolves with the provider's message id; rejects when the provider did not accept the email. */
  send(e: OutgoingEmail): Promise<{ messageId: string }>;
  /** true when the adapter really delivers; false for "log", which sends nothing (status SKIPPED). */
  readonly delivers: boolean;
}

export function smtpSender(url: string): EmailSender {
  const transport = nodemailer.createTransport(url);
  return {
    name: 'smtp',
    delivers: true,
    async send(e) {
      const info = await transport.sendMail({
        from: e.from,
        to: e.to,
        subject: e.subject,
        text: e.text,
        html: e.html,
        headers: { 'X-Grovyn-Email-Id': e.idempotencyKey, ...e.headers },
      });
      return { messageId: String(info.messageId) };
    },
  };
}

export function resendSender(apiKey: string, fetchImpl: typeof fetch = fetch): EmailSender {
  return {
    name: 'resend',
    delivers: true,
    async send(e) {
      const res = await fetchImpl('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': e.idempotencyKey,
        },
        body: JSON.stringify({ from: e.from, to: [e.to], subject: e.subject, text: e.text, html: e.html, ...(e.headers ? { headers: e.headers } : {}) }),
        signal: AbortSignal.timeout(15_000),
      });
      const data = (await res.json().catch(() => ({}))) as { id?: string; message?: string; name?: string };
      if (!res.ok || !data.id) throw new Error(`Resend answered ${res.status}: ${String(data.name ?? data.message ?? 'no id').slice(0, 200)}`);
      return { messageId: data.id };
    },
  };
}

/** Development only (refused in production by config): sends nothing; the email is logged as SKIPPED. */
export function logSender(): EmailSender {
  return {
    name: 'log',
    delivers: false,
    async send(e) {
      return { messageId: `log-${e.idempotencyKey}` };
    },
  };
}
