import { ErrorEnvelope } from '@grovyn/contracts';
import { AppError } from './errors';
import type { CreatorAuth, RequestContext } from './routes';

// Small helpers shared by route modules.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A path id that must be a UUID; anything else is a 404, like an id that does not exist (§5). */
export function uuidParam(c: { params: Record<string, string> }, name = 'id'): string {
  const v = c.params[name];
  if (!v || !UUID.test(v)) throw new AppError('NOT_FOUND');
  return v.toLowerCase();
}

type AnyCtx = Pick<RequestContext<unknown, unknown>, 'creator' | 'ipHash' | 'requestId'>;

/** The signed-in creator's user id (creator routes always have one). */
export const creatorUserId = (c: AnyCtx): string => (c.creator as CreatorAuth).userId;

/** Audit metadata from the request. */
export const requestMeta = (c: AnyCtx) => ({ ipHash: c.ipHash, requestId: c.requestId });

/** The IP pseudonym as text, for rate-limit subjects; requests without one share a bucket. */
export const ipKey = (c: AnyCtx): string => (c.ipHash ? c.ipHash.toString('hex') : 'no-ip');

export const err = (status: number, description: string) => ({ status, description, schema: ErrorEnvelope });
export const noContent = { status: 204, description: 'Done' };
