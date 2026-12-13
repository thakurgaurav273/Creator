import { CsrfResponse, HealthResponse, ReadinessResponse } from '@grovyn/contracts';
import { issueCsrfCookie } from '../../http/csrf';
import { route, type RouteSpec } from '../../lib/routes';

export interface HealthChecks {
  /** true when `SELECT 1` succeeds. */
  database(): Promise<boolean>;
  /** true when no migration is pending; null when it could not be determined. */
  migrationsUpToDate(): Promise<boolean | null>;
}

export function systemRoutes(deps: { version: string; checks: HealthChecks; secureCookies: boolean }): RouteSpec[] {
  return [
    route({
      method: 'get',
      path: '/api/v1/auth/csrf',
      operationId: 'getCsrfToken',
      summary: 'Sets the grovyn_csrf cookie and returns its value. Send it as X-CSRF-Token on every POST/PUT/PATCH/DELETE.',
      tags: ['Auth'],
      auth: 'public',
      responses: [{ status: 200, description: 'CSRF token', schema: CsrfResponse }],
      handler: ({ res }) => {
        res.json({ csrfToken: issueCsrfCookie(res, deps.secureCookies) });
      },
    }),

    {
      method: 'get',
      path: '/healthz',
      operationId: 'getHealth',
      summary: 'Liveness: the process is up. Does not touch the database.',
      tags: ['System'],
      auth: 'public',
      responses: [{ status: 200, description: 'Process is running', schema: HealthResponse }],
      handler: ({ res }) => {
        res.set('Cache-Control', 'no-store').json({ status: 'ok', version: deps.version });
      },
    },
    {
      method: 'get',
      path: '/readyz',
      operationId: 'getReadiness',
      summary: 'Readiness: the database answers and no migration is pending (BUILD_SPEC §20).',
      tags: ['System'],
      auth: 'public',
      responses: [
        { status: 200, description: 'Ready to serve traffic', schema: ReadinessResponse },
        { status: 503, description: 'Not ready; `checks` says why', schema: ReadinessResponse },
      ],
      handler: async ({ res }) => {
        const [db, migrations] = await Promise.all([
          orNull(() => deps.checks.database()),
          orNull(() => deps.checks.migrationsUpToDate()),
        ]);
        const body: ReadinessResponse = {
          status: db && migrations === true ? 'ready' : 'not_ready',
          checks: {
            database: db ? 'ok' : 'unreachable',
            migrations: migrations === null ? 'unknown' : migrations ? 'ok' : 'pending',
          },
        };
        res
          .status(body.status === 'ready' ? 200 : 503)
          .set('Cache-Control', 'no-store')
          .json(body);
      },
    },
  ];
}

/** A check that throws counts as "could not determine". */
async function orNull(f: () => Promise<boolean | null>): Promise<boolean | null> {
  try {
    return await f();
  } catch {
    return null;
  }
}
