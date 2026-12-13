import {
  AcceptedResponse,
  ApplicantResponseRequest,
  ApplicantStatus,
  ApplicationSubmitRequest,
  ApplicationSubmitResponse,
  ConfirmEmailResponse,
  EmailOnlyRequest,
  ErrorEnvelope,
  TokenRequest,
} from '@grovyn/contracts';
import { route, type RouteSpec } from '../../lib/routes';
import type { ApplicationService } from './service';

const err = (status: number, description: string) => ({ status, description, schema: ErrorEnvelope });

export function applicationRoutes(s: ApplicationService): RouteSpec[] {
  return [
    route({
      method: 'post',
      path: '/api/v1/public/applications',
      operationId: 'submitApplication',
      summary: 'Submit a creator application (landing form). submissionId is the idempotency key.',
      tags: ['Applications'],
      auth: 'public',
      body: ApplicationSubmitRequest,
      idempotencyKey: 'optional',
      responses: [
        { status: 201, description: 'Application stored; a confirmation email is queued. A replay returns the same body.', schema: ApplicationSubmitResponse },
        err(400, 'Validation failed (fields as on the form)'),
        err(409, 'APPLICATION_EXISTS, ACCOUNT_EXISTS or IDEMPOTENCY_KEY_REUSED'),
        err(422, 'RESUBMIT_COOLDOWN, REAPPLY_NOT_ALLOWED or CONSENT_VERSION_OUTDATED'),
        err(429, 'RATE_LIMITED'),
        err(503, 'APPLICATIONS_PAUSED'),
      ],
      handler: async ({ body, res, idempotencyKey, ipHash }) => {
        const r = await s.submit(body, { idempotencyKey, ipHash });
        if (r.replayed) res.setHeader('Idempotent-Replayed', 'true');
        res.status(r.status).json(r.body);
      },
    }),
    route({
      method: 'post',
      path: '/api/v1/public/applications/confirm-email',
      operationId: 'confirmApplicationEmail',
      summary: 'Confirm the applicant email from the link in the confirmation email.',
      tags: ['Applications'],
      auth: 'public',
      body: TokenRequest,
      responses: [
        { status: 200, description: 'Email confirmed', schema: ConfirmEmailResponse },
        err(400, 'TOKEN_INVALID'),
        err(410, 'TOKEN_EXPIRED or TOKEN_USED'),
      ],
      handler: async ({ body, res, ipHash }) => {
        res.json(await s.confirmEmail(body.token, ipHash));
      },
    }),
    route({
      method: 'post',
      path: '/api/v1/public/applications/status-link',
      operationId: 'requestApplicationStatusLink',
      summary: 'Email a status link (24 h) for the application with this email. Same answer whether or not one exists.',
      tags: ['Applications'],
      auth: 'public',
      body: EmailOnlyRequest,
      responses: [
        { status: 202, description: 'Accepted', schema: AcceptedResponse },
        err(429, 'RATE_LIMITED'),
      ],
      handler: async ({ body, res, ipHash }) => {
        await s.sendStatusLink(body.email, ipHash);
        res.status(202).json({ accepted: true });
      },
    }),
    route({
      method: 'post',
      path: '/api/v1/public/applications/status',
      operationId: 'getApplicationStatus',
      summary: 'Read the application status with a status link token (POST so the token is not in a URL).',
      tags: ['Applications'],
      auth: 'public',
      body: TokenRequest,
      responses: [
        { status: 200, description: 'Current status (real state only)', schema: ApplicantStatus },
        err(400, 'TOKEN_INVALID'),
        err(410, 'TOKEN_EXPIRED'),
      ],
      handler: async ({ body, res, ipHash }) => {
        res.json(await s.status(body.token, ipHash));
      },
    }),
    route({
      method: 'post',
      path: '/api/v1/public/applications/respond',
      operationId: 'respondToInformationRequest',
      summary: 'Answer an information request ("Update your application").',
      tags: ['Applications'],
      auth: 'public',
      body: ApplicantResponseRequest,
      responses: [
        { status: 200, description: 'Answer saved; the team sees "Creator replied"', schema: ApplicantStatus },
        err(400, 'Validation failed or TOKEN_INVALID'),
        err(410, 'TOKEN_EXPIRED'),
        err(422, 'INVALID_TRANSITION: no information request is open'),
      ],
      handler: async ({ body, res, ipHash }) => {
        res.json(await s.respond(body, ipHash));
      },
    }),
  ];
}
