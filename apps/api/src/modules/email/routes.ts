import { ErrorEnvelope } from '@grovyn/contracts';
import type { Db } from '../../db/pool';
import { AppError } from '../../lib/errors';
import { route, type RouteSpec } from '../../lib/routes';
import { applyProviderEvent, unsubscribe, verifySvix, verifyUnsubscribe } from './suppression';

// Provider webhooks and the unsubscribe page (BUILD_SPEC §21; ADR-022). Both are authenticated by a signature, not by
// a session, so they are exempt from the CSRF check (app.ts) and take no cookies.

export interface EmailEventDeps {
  db: Db;
  hashKey: string;
  /** Resend (Svix) signing secret; without it the webhook answers 404 as if it did not exist. */
  webhookSecret: string | undefined;
}

const page = (title: string, body: string) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title}</title></head>` +
  `<body style="font-family:system-ui,sans-serif;max-width:32rem;margin:4rem auto;padding:0 1rem;line-height:1.5"><h1 style="font-size:1.4rem">${title}</h1>${body}</body></html>`;

export function emailEventRoutes(deps: EmailEventDeps): RouteSpec[] {
  const bad = new AppError('NOT_FOUND');
  return [
    route({
      method: 'post',
      path: '/api/v1/webhooks/resend',
      operationId: 'receiveResendEvent',
      summary: 'Resend delivery events (Svix-signed). A permanent bounce or spam complaint suppresses further email to the address.',
      tags: ['System'],
      auth: 'public',
      responses: [{ status: 200, description: 'Accepted' }, { status: 401, description: 'Bad signature', schema: ErrorEnvelope }],
      handler: async (c) => {
        if (!deps.webhookSecret) throw bad;
        const raw = (c.req as unknown as { rawBody?: Buffer }).rawBody;
        const h = c.req.headers;
        const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
        if (
          !raw ||
          !verifySvix(deps.webhookSecret, { id: one(h['svix-id']), timestamp: one(h['svix-timestamp']), signature: one(h['svix-signature']) }, raw)
        )
          throw new AppError('UNAUTHENTICATED');
        let evt: unknown;
        try {
          evt = JSON.parse(raw.toString('utf8'));
        } catch {
          throw new AppError('INVALID_JSON');
        }
        const result = await applyProviderEvent(deps.db, (evt ?? {}) as Parameters<typeof applyProviderEvent>[1]);
        c.res.json({ result });
      },
    }),
    route({
      method: 'get',
      path: '/api/v1/public/unsubscribe',
      operationId: 'unsubscribePage',
      summary: 'The page behind the unsubscribe link in non-essential email. Shows a confirm button (a link preview alone changes nothing).',
      tags: ['System'],
      auth: 'public',
      responses: [{ status: 200, description: 'HTML page' }],
      handler: async (c) => {
        const { h, s } = c.req.query as Record<string, unknown>;
        if (!verifyUnsubscribe(deps.hashKey, h, s))
          return void c.res.status(400).type('html').send(page('This link is not valid', '<p>The link may be incomplete. Use the link from the email.</p>'));
        c.res
          .type('html')
          .send(
            page(
              'Stop receiving these emails?',
              `<p>You will still get emails you need, such as sign-in and account messages.</p><form method="post" action="/api/v1/public/unsubscribe?h=${String(h)}&amp;s=${String(s)}"><button type="submit" style="padding:.6rem 1rem;font-size:1rem">Stop these emails</button></form>`
            )
          );
      },
    }),
    route({
      method: 'post',
      path: '/api/v1/public/unsubscribe',
      operationId: 'unsubscribe',
      summary: 'Confirms the unsubscribe (also the target of the one-click List-Unsubscribe header). Only non-essential email stops.',
      tags: ['System'],
      auth: 'public',
      responses: [{ status: 200, description: 'HTML page' }],
      handler: async (c) => {
        const { h, s } = c.req.query as Record<string, unknown>;
        const hash = verifyUnsubscribe(deps.hashKey, h, s);
        if (!hash) return void c.res.status(400).type('html').send(page('This link is not valid', '<p>The link may be incomplete. Use the link from the email.</p>'));
        await unsubscribe(deps.db, hash);
        c.res.type('html').send(page('You are unsubscribed', '<p>You will not get these emails any more. Emails you need for your account will still arrive.</p>'));
      },
    }),
  ];
}
