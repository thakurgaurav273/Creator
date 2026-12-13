import type { Permission, StaffRole } from '@grovyn/contracts';
import type { Request, Response } from 'express';
import type { z } from 'zod';

// One list of routes drives Express, request validation, authorisation and the OpenAPI document, so they cannot
// drift. Paths use OpenAPI syntax (`/me/deals/{id}`); Express paths are derived from them.

export type HttpMethod = 'get' | 'post' | 'put' | 'patch' | 'delete';

/**
 * public: no session needed. creator: a creator session. staffPending: a staff session that has passed the
 * password step but maybe not the second factor (only MFA endpoints). staff: a staff session with MFA done.
 */
export type AuthMode = 'public' | 'creator' | 'staffPending' | 'staff';

export interface ResponseSpec {
  status: number;
  description: string;
  /** Must carry `.meta({ id })` so it is emitted once under components.schemas. */
  schema?: z.ZodType;
  headers?: Record<string, { description: string }>;
}

export interface CreatorAuth {
  userId: string;
  sessionId: string;
  email: string;
  timezone: string;
}

export interface StaffAuth {
  userId: string;
  sessionId: string;
  name: string;
  email: string;
  roles: StaffRole[];
  mfaEnabled: boolean;
  mfaVerified: boolean;
  stepUpUntil: Date | null;
}

export interface RequestContext<B, Q> {
  req: Request;
  res: Response;
  body: B;
  query: Q;
  params: Record<string, string>;
  requestId: string;
  ip: string;
  ipHash: Buffer | null;
  userAgent: string | null;
  /** Set on creator routes; on public routes when a valid creator cookie is present. */
  creator: CreatorAuth | null;
  /** Set on staff and staffPending routes. */
  staff: StaffAuth | null;
  idempotencyKey: string | null;
}

export interface RouteSpec<B = unknown, Q = unknown> {
  method: HttpMethod;
  /** Full path from the server root, e.g. `/api/v1/public/reference` or `/healthz`. */
  path: string;
  operationId: string;
  summary: string;
  tags: string[];
  auth: AuthMode;
  /** Staff permission required (staff routes). */
  permission?: Permission;
  /** Needs a recent step-up (password + code) on top of MFA. */
  stepUp?: boolean;
  /** Request body schema; must carry `.meta({ id })`. */
  body?: z.ZodType<B>;
  query?: z.ZodType<Q>;
  /** Idempotency-Key header. */
  idempotencyKey?: 'required' | 'optional';
  responses: ResponseSpec[];
  handler: (ctx: RequestContext<B, Q>) => Promise<void> | void;
}

/** Type-checks a route's handler against its own body and query schemas, then erases the generics. */
export const route = <B = undefined, Q = undefined>(spec: RouteSpec<B, Q>): RouteSpec =>
  spec as unknown as RouteSpec;

export const toExpressPath = (p: string): string => p.replace(/\{(\w+)\}/g, ':$1');
