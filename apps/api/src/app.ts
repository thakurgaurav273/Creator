import { randomUUID } from 'node:crypto';
import { OUT_OF_SCOPE_PATHS } from '@grovyn/contracts';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type ErrorRequestHandler, type RequestHandler } from 'express';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import { ZodError } from 'zod';
import type { ApiConfig } from './config';
import { buildContext, type AuthResolver } from './http/context';
import { csrfProtection } from './http/csrf';
import { AppError, envelope, validationError } from './lib/errors';
import type { Logger } from './lib/logger';
import { createMetrics } from './lib/metrics';
import { buildOpenApi } from './lib/openapi';
import { toExpressPath, type RouteSpec } from './lib/routes';
import type { AdminApplicationService } from './modules/admin-applications/service';
import { adminApplicationRoutes } from './modules/admin-applications/routes';
import type { AdmissionService } from './modules/admission/service';
import { applicationRoutes } from './modules/applications/routes';
import type { ApplicationService } from './modules/applications/service';
import { authRoutes } from './modules/auth/routes';
import type { AuthService } from './modules/auth/service';
import { referenceRoutes } from './modules/reference/routes';
import type { ReferenceService } from './modules/reference/service';
import { staffRoutes } from './modules/staff/routes';
import type { StaffService } from './modules/staff/service';
import { systemRoutes, type HealthChecks } from './modules/system/routes';
import { adminProfileRoutes } from './modules/admin-profiles/routes';
import type { AdminProfileService } from './modules/admin-profiles/service';
import { mediaRoutes } from './modules/media/routes';
import type { MediaService } from './modules/media/service';
import { presenceRoutes } from './modules/presence/routes';
import type { PresenceService } from './modules/presence/service';
import { moneyRoutes, type MoneyServices } from './modules/money/routes';
import { networkRoutes, type NetworkServices } from './modules/network/routes';
import { leadRoutes } from './modules/leads/routes';
import type { LeadService } from './modules/leads/service';
import { notificationRoutes } from './modules/notifications/routes';
import type { NotificationService } from './modules/notifications/service';
import { emailEventRoutes, type EmailEventDeps } from './modules/email/routes';
import type { FlagService } from './modules/platform/flags';
import { accountRoutes } from './modules/account/routes';
import type { AccountService } from './modules/account/service';
import { privacyRoutes } from './modules/privacy/routes';
import type { PrivacyService } from './modules/privacy/service';
import { opportunityRoutes } from './modules/opportunities/routes';
import type { OpportunityService } from './modules/opportunities/service';
import { adminOpsRoutes, type AdminOpsServices } from './modules/admin-ops/routes';
import { workspaceRoutes, type WorkspaceServices } from './modules/workspace/routes';
import { profileRoutes } from './modules/profiles/routes';
import type { ProfileService } from './modules/profiles/service';
import { publicRoutes } from './modules/public/routes';
import type { PublicService } from './modules/public/service';
import pkg from '../package.json' with { type: 'json' };

/** Version of the API contract (OpenAPI info.version). The running build's version is APP_VERSION. */
export const API_CONTRACT_VERSION: string = pkg.version;

export interface Services {
  emailEvents: EmailEventDeps;
  applications: ApplicationService;
  auth: AuthService;
  staff: StaffService;
  adminApplications: AdminApplicationService;
  admission: AdmissionService;
  profiles: ProfileService;
  presence: PresenceService;
  media: MediaService;
  public: PublicService;
  adminProfiles: AdminProfileService;
  workspace: WorkspaceServices;
  money: MoneyServices;
  network: NetworkServices;
  flags: FlagService;
  notifications: NotificationService;
  leads: LeadService;
  account: AccountService;
  privacy: PrivacyService;
  opportunities: OpportunityService;
  adminOps: AdminOpsServices;
}

export interface RouteDeps {
  config: Pick<ApiConfig, 'APP_VERSION' | 'COOKIE_SECURE'>;
  checks: HealthChecks;
  reference: Pick<ReferenceService, 'get'>;
  /** Absent in tests that only exercise the HTTP layer; then only system and reference routes are mounted. */
  services?: Services;
}

export interface AppDeps extends RouteDeps {
  config: Pick<
    ApiConfig,
    'APP_VERSION' | 'CORS_ORIGINS' | 'TRUST_PROXY_HOPS' | 'BODY_LIMIT_KB' | 'COOKIE_SECURE' | 'APP_ORIGIN' | 'ADMIN_ORIGIN' | 'HASH_KEY'
  >;
  logger: Logger;
  /** Extra numbers measured at each /metrics scrape (queue depth and age, email failures). */
  gauges?: () => Promise<Record<string, number>>;
  /** Required when `services` is given. */
  authResolver?: AuthResolver;
}

export function buildRoutes(deps: RouteDeps): RouteSpec[] {
  const routes: RouteSpec[] = [
    ...systemRoutes({ version: deps.config.APP_VERSION, checks: deps.checks, secureCookies: deps.config.COOKIE_SECURE }),
    ...referenceRoutes({ reference: deps.reference }),
  ];
  if (deps.services) {
    const s = deps.services;
    routes.push(
      ...authRoutes(s.auth),
      ...applicationRoutes(s.applications),
      ...staffRoutes(s.staff),
      ...adminApplicationRoutes(s.adminApplications, s.admission),
      ...profileRoutes(s.profiles),
      ...presenceRoutes(s.presence),
      ...mediaRoutes(s.media, s.flags),
      ...publicRoutes(s.public),
      ...adminProfileRoutes(s.adminProfiles),
      ...workspaceRoutes(() => s.workspace),
      ...moneyRoutes(() => s.money),
      ...networkRoutes(() => s.network),
      ...leadRoutes(s.leads),
      ...notificationRoutes(s.notifications),
      ...accountRoutes(s.account),
      ...privacyRoutes(s.privacy),
      ...opportunityRoutes(s.opportunities),
      ...adminOpsRoutes(() => s.adminOps),
      ...emailEventRoutes(s.emailEvents)
    );
  }
  const doc = { current: null as ReturnType<typeof buildOpenApi> | null };
  routes.push({
    method: 'get',
    path: '/api/v1/openapi.json',
    operationId: 'getOpenApi',
    summary: 'This OpenAPI 3.1 document.',
    tags: ['System'],
    auth: 'public',
    responses: [{ status: 200, description: 'OpenAPI document (JSON)' }],
    handler: ({ res }) => {
      doc.current ??= buildOpenApi(routes, API_CONTRACT_VERSION);
      res.set('Cache-Control', 'public, max-age=300').json(doc.current);
    },
  });
  return routes;
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

// X-Request-Id from a proxy is kept when it looks like an ID; anything else is replaced.
const REQUEST_ID = /^[A-Za-z0-9._:-]{8,128}$/;

export function createApp(deps: AppDeps): express.Express {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', deps.config.TRUST_PROXY_HOPS);
  app.set('etag', 'weak');

  app.use(
    pinoHttp({
      logger: deps.logger,
      genReqId: (req, res) => {
        const incoming = req.headers['x-request-id'];
        const id = typeof incoming === 'string' && REQUEST_ID.test(incoming) ? incoming : randomUUID();
        res.setHeader('X-Request-Id', id);
        return id;
      },
      // Method, path without query string (it can carry tokens or search terms), status. No headers, no body.
      serializers: {
        req: (req: { id: unknown; method: string; url: string }) => ({
          id: req.id,
          method: req.method,
          path: req.url.split('?')[0],
        }),
        res: (res: { statusCode: number }) => ({ statusCode: res.statusCode }),
      },
      autoLogging: { ignore: (req) => req.url === '/healthz' || req.url === '/readyz' },
      // 501 OUT_OF_SCOPE is an expected answer, not a failure.
      customLogLevel: (_req, res) =>
        res.statusCode >= 500 && res.statusCode !== 501 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info',
      // The error handler logs real errors with their own stack; drop pino-http's synthetic
      // "failed with status code" error from the request line.
      customErrorObject: (_req, _res, _err, val: Record<string, unknown>) => {
        const { err: _drop, ...rest } = val;
        return rest;
      },
      customErrorMessage: () => 'request completed',
    })
  );

  const metrics = createMetrics();
  app.use(metrics.middleware);
  // Not part of the API (no OpenAPI entry) and not forwarded by the web and admin proxies: inside the network only.
  app.get('/metrics', async (_req, res) => {
    let gauges: Record<string, number> = {};
    try {
      gauges = (await deps.gauges?.()) ?? {};
    } catch (err) {
      deps.logger.warn({ err }, 'metrics gauges failed');
    }
    res.set('Content-Type', 'text/plain; version=0.0.4; charset=utf-8').set('Cache-Control', 'no-store').send(metrics.render(gauges));
  });

  app.use(helmet());
  app.use((_req, res, next) => {
    res.setHeader('X-Grovyn-Version', deps.config.APP_VERSION);
    next();
  });

  const allowed = new Set(deps.config.CORS_ORIGINS);
  app.use(
    '/api',
    cors({
      // Requests without an Origin (server-to-server, same-origin GET) are allowed; browsers get CORS headers
      // only for listed origins.
      origin: (origin, cb) => cb(null, !origin || allowed.has(origin)),
      credentials: true,
      maxAge: 600,
      allowedHeaders: ['Content-Type', 'X-CSRF-Token', 'Idempotency-Key', 'X-Requested-With', 'X-Request-Id'],
      exposedHeaders: ['X-Request-Id', 'Retry-After', 'Idempotent-Replayed'],
    })
  );
  // API responses are private unless a route says otherwise (BUILD_SPEC §17: never cache /me/* or admin).
  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  app.use(cookieParser());
  const csrf = csrfProtection(new Set([deps.config.APP_ORIGIN, deps.config.ADMIN_ORIGIN, ...deps.config.CORS_ORIGINS]));
  // Provider webhooks and the unsubscribe confirmation prove themselves with a signature in the request, not a cookie.
  const SIGNED_PATHS = ['/v1/webhooks/', '/v1/public/unsubscribe'];
  app.use('/api', (req, res, next) => (SIGNED_PATHS.some((p) => req.path.startsWith(p)) ? next() : csrf(req, res, next)));
  app.use(
    express.json({
      limit: `${deps.config.BODY_LIMIT_KB}kb`,
      strict: true,
      // Webhook signatures are computed over the exact bytes, so keep them for the webhook paths only.
      verify: (req, _res, buf) => {
        if ((req as express.Request).originalUrl.startsWith('/api/v1/webhooks/')) (req as unknown as { rawBody: Buffer }).rawBody = buf;
      },
    })
  );

  // Maintenance mode (BUILD_SPEC §21): with the `writes` kill switch off, every change from creators and visitors
  // answers 503 MAINTENANCE with Retry-After while reads stay up. Staff routes are exempt so staff can turn it back on.
  const flags = deps.services?.flags;
  if (flags) {
    app.use('/api', async (req, _res, next) => {
      if (SAFE_METHODS.has(req.method) || req.path.startsWith('/v1/admin')) return next();
      try {
        if (!(await flags.isOn('writes'))) throw new AppError('MAINTENANCE', { headers: { 'Retry-After': '120' } });
        next();
      } catch (e) {
        next(e);
      }
    });
  }

  const routes = buildRoutes(deps);
  if (routes.some((r) => r.auth !== 'public') && !deps.authResolver) throw new Error('authResolver is required for authenticated routes');
  const unauthenticated: AuthResolver = {
    creator: async () => null,
    staff: async () => null,
  };
  const ctxDeps = { auth: deps.authResolver ?? unauthenticated, hashKey: deps.config.HASH_KEY };
  for (const r of routes) {
    app[r.method](toExpressPath(r.path), async (req, res) => {
      const ctx = await buildContext(r, req, res, ctxDeps);
      await r.handler(ctx);
    });
  }

  const outOfScope: RequestHandler = (_req, _res, next) => next(new AppError('OUT_OF_SCOPE'));
  for (const o of OUT_OF_SCOPE_PATHS) app.all([`/api/v1${o.path}`, `/api/v1${o.path}/*rest`], outOfScope);

  app.use((_req, _res, next) => next(new AppError('NOT_FOUND')));
  app.use(errorHandler);
  return app;
}

interface BodyParserError extends Error {
  type: string;
  status: number;
}
const isBodyParserError = (e: unknown): e is BodyParserError =>
  e instanceof Error && typeof (e as Partial<BodyParserError>).type === 'string' && typeof (e as Partial<BodyParserError>).status === 'number';

const errorHandler: ErrorRequestHandler = (err, req, res, next) => {
  if (res.headersSent) return next(err);
  let e: AppError;
  if (err instanceof AppError) e = err;
  else if (err instanceof ZodError) e = validationError(err);
  else if (isBodyParserError(err) && err.type === 'entity.too.large') e = new AppError('PAYLOAD_TOO_LARGE');
  else if (isBodyParserError(err) && err.status >= 400 && err.status < 500) e = new AppError('INVALID_JSON');
  else {
    req.log.error({ err }, 'unhandled error');
    e = new AppError('INTERNAL_ERROR');
  }
  if (e.headers) for (const [k, v] of Object.entries(e.headers)) res.setHeader(k, v);
  res.status(e.status).json(envelope(e, String(req.id)));
};
