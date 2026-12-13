import {
  ErrorEnvelope,
  InviteAcceptRequest,
  MfaCodeRequest,
  MfaSetupResponse,
  StaffLoginRequest,
  StaffLoginResponse,
  StaffMe,
  StepUpRequest,
  StepUpResponse,
} from '@grovyn/contracts';
import { route, type RequestContext, type RouteSpec, type StaffAuth } from '../../lib/routes';
import type { StaffService } from './service';

const err = (status: number, description: string) => ({ status, description, schema: ErrorEnvelope });
const meta = (c: RequestContext<unknown, unknown>) => ({ ipHash: c.ipHash, userAgent: c.userAgent, requestId: c.requestId });

export function staffRoutes(s: StaffService): RouteSpec[] {
  return [
    route({
      method: 'post',
      path: '/api/v1/admin/auth/invite/accept',
      operationId: 'acceptStaffInvite',
      summary: 'Set a password from a staff invitation (24 h). The session can then only set up the authenticator.',
      tags: ['Staff auth'],
      auth: 'public',
      body: InviteAcceptRequest,
      responses: [
        { status: 200, description: 'Password set; next: MFA_SETUP', schema: StaffLoginResponse },
        err(400, 'Validation failed or TOKEN_INVALID'),
        err(410, 'TOKEN_EXPIRED or TOKEN_USED'),
      ],
      handler: async (c) => {
        c.res.json(await s.acceptInvite(c.body, meta(c), c.res));
      },
    }),
    route({
      method: 'post',
      path: '/api/v1/admin/auth/login',
      operationId: 'staffLogin',
      summary: 'Staff password step. A second factor is always required next.',
      tags: ['Staff auth'],
      auth: 'public',
      body: StaffLoginRequest,
      responses: [
        { status: 200, description: 'Password accepted; next: MFA or MFA_SETUP', schema: StaffLoginResponse },
        err(401, 'INVALID_CREDENTIALS'),
        err(429, 'RATE_LIMITED'),
      ],
      handler: async (c) => {
        c.res.json(await s.login(c.body, meta(c), c.res));
      },
    }),
    route({
      method: 'post',
      path: '/api/v1/admin/auth/mfa/setup',
      operationId: 'startMfaSetup',
      summary: 'Create an authenticator secret (shown once). Confirm it with /mfa/enroll.',
      tags: ['Staff auth'],
      auth: 'staffPending',
      responses: [
        { status: 200, description: 'otpauth URI and secret', schema: MfaSetupResponse },
        err(401, 'UNAUTHENTICATED'),
        err(422, 'INVALID_TRANSITION: already set up'),
      ],
      handler: async ({ res, staff }) => {
        res.json(await s.mfaSetup(staff as StaffAuth));
      },
    }),
    route({
      method: 'post',
      path: '/api/v1/admin/auth/mfa/enroll',
      operationId: 'enrollMfa',
      summary: 'Confirm authenticator setup with a first code. Turns MFA on and completes sign-in.',
      tags: ['Staff auth'],
      auth: 'staffPending',
      body: MfaCodeRequest,
      responses: [
        { status: 200, description: 'MFA on; signed in', schema: StaffMe },
        err(401, 'INVALID_MFA_CODE or UNAUTHENTICATED'),
        err(429, 'RATE_LIMITED'),
      ],
      handler: async (c) => {
        c.res.json(await s.mfaEnroll(c.staff as StaffAuth, c.body.code, meta(c), c.res));
      },
    }),
    route({
      method: 'post',
      path: '/api/v1/admin/auth/mfa/verify',
      operationId: 'verifyMfa',
      summary: 'Second factor at sign-in. Each code works once.',
      tags: ['Staff auth'],
      auth: 'staffPending',
      body: MfaCodeRequest,
      responses: [
        { status: 200, description: 'Signed in', schema: StaffMe },
        err(401, 'INVALID_MFA_CODE, MFA_SETUP_REQUIRED or UNAUTHENTICATED'),
        err(429, 'RATE_LIMITED'),
      ],
      handler: async (c) => {
        c.res.json(await s.mfaVerify(c.staff as StaffAuth, c.body.code, meta(c), c.res));
      },
    }),
    route({
      method: 'post',
      path: '/api/v1/admin/auth/step-up',
      operationId: 'staffStepUp',
      summary: '"Confirm it\'s you": password + code, elevates this session for 5 minutes.',
      tags: ['Staff auth'],
      auth: 'staff',
      body: StepUpRequest,
      responses: [
        { status: 200, description: 'Elevated', schema: StepUpResponse },
        err(400, 'Wrong password'),
        err(401, 'INVALID_MFA_CODE'),
        err(429, 'RATE_LIMITED'),
      ],
      handler: async (c) => {
        c.res.json(await s.stepUp(c.staff as StaffAuth, c.body, meta(c)));
      },
    }),
    route({
      method: 'post',
      path: '/api/v1/admin/auth/logout',
      operationId: 'staffLogout',
      summary: 'Sign out of the console.',
      tags: ['Staff auth'],
      auth: 'staffPending',
      responses: [{ status: 204, description: 'Signed out' }, err(401, 'UNAUTHENTICATED')],
      handler: async ({ res, staff }) => {
        await s.logout(staff as StaffAuth, res);
        res.status(204).end();
      },
    }),
    route({
      method: 'get',
      path: '/api/v1/admin/me',
      operationId: 'getStaffMe',
      summary: 'The signed-in staff member, roles and effective permissions.',
      tags: ['Staff auth'],
      auth: 'staff',
      responses: [{ status: 200, description: 'Staff member', schema: StaffMe }, err(401, 'UNAUTHENTICATED, MFA_REQUIRED or MFA_SETUP_REQUIRED')],
      handler: async ({ res, staff }) => {
        res.json(await s.me(staff as StaffAuth));
      },
    }),
  ];
}
