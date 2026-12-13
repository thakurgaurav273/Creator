import {
  AcceptedResponse,
  ClaimRequest,
  EmailChangeRequest,
  EmailOnlyRequest,
  ErrorEnvelope,
  LoginRequest,
  MeResponse,
  PasswordChangeRequest,
  PasswordResetRequest,
  SessionResponse,
  SessionUser,
  TokenRequest,
} from '@grovyn/contracts';
import { route, type CreatorAuth, type RequestContext, type RouteSpec } from '../../lib/routes';
import type { AuthService } from './service';

const err = (status: number, description: string) => ({ status, description, schema: ErrorEnvelope });
const meta = (c: RequestContext<unknown, unknown>) => ({ ipHash: c.ipHash, userAgent: c.userAgent, requestId: c.requestId });

export function authRoutes(s: AuthService): RouteSpec[] {
  return [
    route({
      method: 'get',
      path: '/api/v1/auth/session',
      operationId: 'getSession',
      summary: 'Who is signed in (creator), or authenticated: false.',
      tags: ['Auth'],
      auth: 'public',
      responses: [{ status: 200, description: 'Session state', schema: SessionResponse }],
      handler: async ({ res, creator }) => {
        res.json(await s.session(creator));
      },
    }),
    route({
      method: 'post',
      path: '/api/v1/auth/claim',
      operationId: 'claimAccount',
      summary: 'Create the account for an approved application from the claim link (72 h) and sign in.',
      tags: ['Auth'],
      auth: 'public',
      body: ClaimRequest,
      responses: [
        { status: 201, description: 'Account created; session cookie set', schema: SessionResponse },
        err(400, 'Validation failed (password too short or too common) or TOKEN_INVALID'),
        err(409, 'ACCOUNT_EXISTS'),
        err(410, 'TOKEN_EXPIRED or TOKEN_USED'),
        err(429, 'RATE_LIMITED'),
      ],
      handler: async (c) => {
        c.res.status(201).json(await s.claim(c.body, meta(c), c.res));
      },
    }),
    route({
      method: 'post',
      path: '/api/v1/auth/login',
      operationId: 'login',
      summary: 'Creator sign-in. Errors do not reveal whether the email has an account.',
      tags: ['Auth'],
      auth: 'public',
      body: LoginRequest,
      responses: [
        { status: 200, description: 'Signed in; a new session cookie is set', schema: SessionResponse },
        err(401, 'INVALID_CREDENTIALS'),
        err(403, 'ACCOUNT_SUSPENDED'),
        err(429, 'RATE_LIMITED (too many attempts; Retry-After)'),
      ],
      handler: async (c) => {
        c.res.json(await s.login(c.body, meta(c), c.res));
      },
    }),
    route({
      method: 'post',
      path: '/api/v1/auth/logout',
      operationId: 'logout',
      summary: 'Sign out this session.',
      tags: ['Auth'],
      auth: 'creator',
      responses: [{ status: 204, description: 'Signed out' }, err(401, 'UNAUTHENTICATED')],
      handler: async ({ res, creator }) => {
        await s.logout(creator as CreatorAuth, res);
        res.status(204).end();
      },
    }),
    route({
      method: 'post',
      path: '/api/v1/auth/logout-all',
      operationId: 'logoutAll',
      summary: 'Sign out every session of this account.',
      tags: ['Auth'],
      auth: 'creator',
      responses: [{ status: 204, description: 'All sessions signed out' }, err(401, 'UNAUTHENTICATED')],
      handler: async (c) => {
        await s.logoutAll(c.creator as CreatorAuth, meta(c), c.res);
        c.res.status(204).end();
      },
    }),
    route({
      method: 'post',
      path: '/api/v1/auth/password/forgot',
      operationId: 'forgotPassword',
      summary: 'Email a reset link (30 min). Same answer whether or not the email has an account.',
      tags: ['Auth'],
      auth: 'public',
      body: EmailOnlyRequest,
      responses: [{ status: 202, description: 'Accepted', schema: AcceptedResponse }, err(429, 'RATE_LIMITED')],
      handler: async (c) => {
        await s.forgotPassword(c.body.email, meta(c));
        c.res.status(202).json({ accepted: true });
      },
    }),
    route({
      method: 'post',
      path: '/api/v1/auth/password/reset',
      operationId: 'resetPassword',
      summary: 'Set a new password from a reset link. Signs out every session of the account.',
      tags: ['Auth'],
      auth: 'public',
      body: PasswordResetRequest,
      responses: [
        { status: 200, description: 'Password changed; sign in again', schema: AcceptedResponse },
        err(400, 'Validation failed or TOKEN_INVALID'),
        err(410, 'TOKEN_EXPIRED or TOKEN_USED'),
      ],
      handler: async (c) => {
        await s.resetPassword(c.body, meta(c));
        c.res.json({ accepted: true });
      },
    }),
    route({
      method: 'post',
      path: '/api/v1/auth/password/change',
      operationId: 'changePassword',
      summary: 'Change the password (current password required). Other sessions are signed out; this one is renewed.',
      tags: ['Auth'],
      auth: 'creator',
      body: PasswordChangeRequest,
      responses: [
        { status: 200, description: 'Password changed', schema: SessionResponse },
        err(400, 'Validation failed (wrong current password, new one too common)'),
        err(401, 'UNAUTHENTICATED'),
      ],
      handler: async (c) => {
        c.res.json(await s.changePassword(c.creator as CreatorAuth, c.body, meta(c), c.res));
      },
    }),
    route({
      method: 'post',
      path: '/api/v1/auth/email/change',
      operationId: 'requestEmailChange',
      summary: 'Ask to change the account email; a confirmation link (24 h) goes to the new address.',
      tags: ['Auth'],
      auth: 'creator',
      body: EmailChangeRequest,
      responses: [
        { status: 202, description: 'Confirmation email queued', schema: AcceptedResponse },
        err(400, 'Validation failed (wrong password)'),
        err(409, 'EMAIL_TAKEN'),
        err(429, 'RATE_LIMITED'),
      ],
      handler: async (c) => {
        await s.requestEmailChange(c.creator as CreatorAuth, c.body, meta(c));
        c.res.status(202).json({ accepted: true });
      },
    }),
    route({
      method: 'post',
      path: '/api/v1/auth/email/verify',
      operationId: 'confirmEmailChange',
      summary: 'Confirm a new account email from the link sent to it. The old address is told.',
      tags: ['Auth'],
      auth: 'public',
      body: TokenRequest,
      responses: [
        { status: 200, description: 'Email changed', schema: SessionUser },
        err(400, 'TOKEN_INVALID'),
        err(409, 'EMAIL_TAKEN'),
        err(410, 'TOKEN_EXPIRED or TOKEN_USED'),
      ],
      handler: async (c) => {
        c.res.json(await s.confirmEmailChange(c.body.token, meta(c)));
      },
    }),
    route({
      method: 'get',
      path: '/api/v1/me',
      operationId: 'getMe',
      summary: 'The signed-in creator account, its application and whether onboarding is open.',
      tags: ['Me'],
      auth: 'creator',
      responses: [{ status: 200, description: 'Account', schema: MeResponse }, err(401, 'UNAUTHENTICATED')],
      handler: async ({ res, creator }) => {
        res.json(await s.me(creator as CreatorAuth));
      },
    }),
  ];
}
