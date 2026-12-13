import type { Request, Response } from 'express';
import type { z } from 'zod';

// One list of routes drives both Express and the OpenAPI document, so the documentation cannot drift from
// what is mounted. Paths use OpenAPI syntax (`/me/deals/{id}`); Express paths are derived from them.

export type HttpMethod = 'get' | 'post' | 'put' | 'patch' | 'delete';

export interface ResponseSpec {
  status: number;
  description: string;
  /** Must carry `.meta({ id })` so it is emitted once under components.schemas. */
  schema?: z.ZodType;
  headers?: Record<string, { description: string }>;
}

export interface RouteSpec {
  method: HttpMethod;
  /** Full path from the server root, e.g. `/api/v1/public/reference` or `/healthz`. */
  path: string;
  operationId: string;
  summary: string;
  tags: string[];
  responses: ResponseSpec[];
  handler: (req: Request, res: Response) => Promise<void> | void;
}

export const toExpressPath = (p: string): string => p.replace(/\{(\w+)\}/g, ':$1');
