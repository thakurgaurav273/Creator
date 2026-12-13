import { randomUUID } from 'node:crypto';
import { OUT_OF_SCOPE_PATHS } from '@grovyn/contracts';
import cors from 'cors';
import express, { type ErrorRequestHandler, type RequestHandler } from 'express';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import { ZodError } from 'zod';
import type { ApiConfig } from './config';
import { AppError, envelope, validationError } from './lib/errors';
import type { Logger } from './lib/logger';
import { buildOpenApi } from './lib/openapi';
import { toExpressPath, type RouteSpec } from './lib/routes';
import { referenceRoutes } from './modules/reference/routes';
import type { ReferenceService } from './modules/reference/service';
import { systemRoutes, type HealthChecks } from './modules/system/routes';
import pkg from '../package.json' with { type: 'json' };

/** Version of the API contract (OpenAPI info.version). The running build's version is APP_VERSION. */
export const API_CONTRACT_VERSION: string = pkg.version;

export interface AppDeps {
  config: Pick<ApiConfig, 'APP_VERSION' | 'CORS_ORIGINS' | 'TRUST_PROXY_HOPS' | 'BODY_LIMIT_KB'>;
  logger: Logger;
  checks: HealthChecks;
  reference: Pick<ReferenceService, 'get'>;
}

export function buildRoutes(deps: Pick<AppDeps, 'config' | 'checks' | 'reference'>): RouteSpec[] {
  const routes: RouteSpec[] = [
    ...systemRoutes({ version: deps.config.APP_VERSION, checks: deps.checks }),
    ...referenceRoutes({ reference: deps.reference }),
  ];
  const doc = { current: null as ReturnType<typeof buildOpenApi> | null };
  routes.push({
    method: 'get',
    path: '/api/v1/openapi.json',
    operationId: 'getOpenApi',
    summary: 'This OpenAPI 3.1 document.',
    tags: ['System'],
    responses: [{ status: 200, description: 'OpenAPI document (JSON)' }],
    handler: (_req, res) => {
      doc.current ??= buildOpenApi(routes, API_CONTRACT_VERSION);
      res.set('Cache-Control', 'public, max-age=300').json(doc.current);
    },
  });
  return routes;
}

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
    })
  );
  // API responses are private unless a route says otherwise (BUILD_SPEC §17: never cache /me/* or admin).
  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  app.use(express.json({ limit: `${deps.config.BODY_LIMIT_KB}kb`, strict: true }));

  for (const r of buildRoutes(deps)) app[r.method](toExpressPath(r.path), r.handler);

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
  res.status(e.status).json(envelope(e, String(req.id)));
};
