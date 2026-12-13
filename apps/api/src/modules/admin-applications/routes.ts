import {
  AdminApplicationDetail,
  AdminApplicationList,
  AdminApplicationListQuery,
  AdmissionSettings,
  AdmissionSettingsPatch,
  AdmissionSummary,
  ApproveRequest,
  AssignRequest,
  ErrorEnvelope,
  NoteRequest,
  PauseRequest,
  ReconsiderRequest,
  RejectRequest,
  ReleaseBatchResponse,
  RequestInfoRequest,
  RubricRequest,
  VersionOnlyRequest,
} from '@grovyn/contracts';
import { z } from 'zod';
import { route, type RequestContext, type RouteSpec, type StaffAuth } from '../../lib/routes';
import type { AdmissionService } from '../admission/service';
import type { AdminApplicationService } from './service';

const err = (status: number, description: string) => ({ status, description, schema: ErrorEnvelope });
const meta = (c: RequestContext<unknown, unknown>) => ({ ipHash: c.ipHash, requestId: c.requestId });
const actor = (c: RequestContext<unknown, unknown>) => ({
  type: 'STAFF' as const,
  userId: (c.staff as StaffAuth).userId,
  ipHash: c.ipHash,
  requestId: c.requestId,
});
const uuid = z.uuid();
const idOf = (c: RequestContext<unknown, unknown>) => {
  const r = uuid.safeParse(c.params.id);
  return r.success ? r.data : null;
};
const decisionErrors = [
  err(400, 'Validation failed'),
  err(403, 'FORBIDDEN'),
  err(404, 'NOT_FOUND'),
  err(409, 'VERSION_CONFLICT (details.currentVersion)'),
  err(422, 'INVALID_TRANSITION or EMAIL_NOT_CONFIRMED'),
];
const detailOk = { status: 200, description: 'Updated application', schema: AdminApplicationDetail };
const BASE = '/api/v1/admin/applications';

export function adminApplicationRoutes(s: AdminApplicationService, admission: AdmissionService): RouteSpec[] {
  const notFound = async (c: RequestContext<unknown, unknown>) => {
    c.res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Not found.', requestId: c.requestId } });
  };
  const decision = <B>(
    path: string,
    operationId: string,
    summary: string,
    body: z.ZodType<B>,
    run: (id: string, b: B, c: RequestContext<B, undefined>) => Promise<unknown>
  ) =>
    route<B>({
      method: 'post',
      path: `${BASE}/{id}/${path}`,
      operationId,
      summary,
      tags: ['Admin: review queue'],
      auth: 'staff',
      permission: 'decide',
      body,
      responses: [detailOk, ...decisionErrors],
      handler: async (c) => {
        const id = idOf(c as RequestContext<unknown, unknown>);
        if (!id) return notFound(c as RequestContext<unknown, unknown>);
        c.res.json(await run(id, c.body, c));
      },
    });

  return [
    route<undefined, z.infer<typeof AdminApplicationListQuery>>({
      method: 'get',
      path: BASE,
      operationId: 'listApplications',
      summary: 'Review queue by tab (NEW, REVIEW, INFO, DONE), oldest first (DONE newest first).',
      tags: ['Admin: review queue'],
      auth: 'staff',
      permission: 'review',
      query: AdminApplicationListQuery,
      responses: [{ status: 200, description: 'Page', schema: AdminApplicationList }, err(400, 'Validation failed'), err(403, 'FORBIDDEN')],
      handler: async ({ res, query }) => {
        res.json(await s.list(query));
      },
    }),
    route({
      method: 'get',
      path: `${BASE}/{id}`,
      operationId: 'getApplication',
      summary: 'One application with rubric, information request, notes and history.',
      tags: ['Admin: review queue'],
      auth: 'staff',
      permission: 'review',
      responses: [{ status: 200, description: 'Application', schema: AdminApplicationDetail }, err(403, 'FORBIDDEN'), err(404, 'NOT_FOUND')],
      handler: async (c) => {
        const id = idOf(c);
        if (!id) return notFound(c);
        c.res.json(await s.detail(id));
      },
    }),
    decision('start-review', 'startReview', 'Move a new application to review.', VersionOnlyRequest, (id, b, c) =>
      s.startReview(id, b.version, c.staff as StaffAuth, meta(c as RequestContext<unknown, unknown>))
    ),
    decision(
      'approve',
      'approveApplication',
      'Approve. Needs a confirmed email; a note is required when a checklist item is unticked. Admits now if there is room, otherwise the application waits (WAITING_FOR_CAPACITY).',
      ApproveRequest,
      (id, b, c) => s.approve(id, b, c.staff as StaffAuth, meta(c as RequestContext<unknown, unknown>))
    ),
    decision('request-info', 'requestApplicationInfo', 'Ask the applicant for more; emails them a status link.', RequestInfoRequest, (id, b, c) =>
      s.requestInfo(id, b, c.staff as StaffAuth, meta(c as RequestContext<unknown, unknown>))
    ),
    decision('reject', 'rejectApplication', 'Reject with a reason and a message to the applicant (emailed).', RejectRequest, (id, b, c) =>
      s.reject(id, b, c.staff as StaffAuth, meta(c as RequestContext<unknown, unknown>))
    ),
    decision('back-to-review', 'backToReview', 'Move an information request back to review.', VersionOnlyRequest, (id, b, c) =>
      s.backToReview(id, b.version, c.staff as StaffAuth, meta(c as RequestContext<unknown, unknown>))
    ),
    decision('reconsider', 'reconsiderApplication', 'Reopen a rejected application for review (reason required).', ReconsiderRequest, (id, b, c) =>
      s.reconsider(id, b, c.staff as StaffAuth, meta(c as RequestContext<unknown, unknown>))
    ),
    decision('assign', 'assignApplication', 'Assign to a team member who can review, or unassign (null).', AssignRequest, (id, b, c) =>
      s.assign(id, b, c.staff as StaffAuth, meta(c as RequestContext<unknown, unknown>))
    ),
    route({
      method: 'post',
      path: `${BASE}/{id}/resend-confirmation`,
      operationId: 'resendApplicationConfirmation',
      summary: 'Send a new email confirmation link (only while the email is not confirmed).',
      tags: ['Admin: review queue'],
      auth: 'staff',
      permission: 'decide',
      responses: [detailOk, ...decisionErrors, err(429, 'RATE_LIMITED')],
      handler: async (c) => {
        const id = idOf(c);
        if (!id) return notFound(c);
        c.res.json(await s.resendConfirmation(id, c.staff as StaffAuth, meta(c)));
      },
    }),
    route({
      method: 'put',
      path: `${BASE}/{id}/rubric`,
      operationId: 'setApplicationRubric',
      summary: 'Tick or untick review checklist items.',
      tags: ['Admin: review queue'],
      auth: 'staff',
      permission: 'decide',
      body: RubricRequest,
      responses: [detailOk, ...decisionErrors],
      handler: async (c) => {
        const id = idOf(c as RequestContext<unknown, unknown>);
        if (!id) return notFound(c as RequestContext<unknown, unknown>);
        c.res.json(await s.setRubric(id, c.body, c.staff as StaffAuth, meta(c as RequestContext<unknown, unknown>)));
      },
    }),
    route({
      method: 'post',
      path: `${BASE}/{id}/notes`,
      operationId: 'addApplicationNote',
      summary: 'Add an internal note (never shown to the applicant).',
      tags: ['Admin: review queue'],
      auth: 'staff',
      permission: 'review',
      body: NoteRequest,
      responses: [{ status: 201, description: 'Note added', schema: AdminApplicationDetail }, err(400, 'Validation failed'), err(403, 'FORBIDDEN'), err(404, 'NOT_FOUND')],
      handler: async (c) => {
        const id = idOf(c as RequestContext<unknown, unknown>);
        if (!id) return notFound(c as RequestContext<unknown, unknown>);
        c.res.status(201).json(await s.addNote(id, c.body.body, c.staff as StaffAuth));
      },
    }),

    // Waiting room
    route({
      method: 'get',
      path: '/api/v1/admin/admission-settings',
      operationId: 'getAdmissionSettings',
      summary: 'Waiting room settings.',
      tags: ['Admin: waiting room'],
      auth: 'staff',
      permission: 'admin',
      responses: [{ status: 200, description: 'Settings', schema: AdmissionSettings }, err(403, 'FORBIDDEN')],
      handler: async ({ res }) => {
        res.json(await admission.getSettings());
      },
    }),
    route({
      method: 'patch',
      path: '/api/v1/admin/admission-settings',
      operationId: 'updateAdmissionSettings',
      summary: 'Change waiting room settings (reason required, audited).',
      tags: ['Admin: waiting room'],
      auth: 'staff',
      permission: 'admin',
      body: AdmissionSettingsPatch,
      responses: [
        { status: 200, description: 'Updated settings', schema: AdmissionSettings },
        err(400, 'Validation failed'),
        err(403, 'FORBIDDEN'),
        err(409, 'VERSION_CONFLICT (details.current)'),
      ],
      handler: async (c) => {
        c.res.json(await admission.patchSettings(c.body, actor(c as RequestContext<unknown, unknown>)));
      },
    }),
    route({
      method: 'post',
      path: '/api/v1/admin/admission/pause',
      operationId: 'pauseAdmission',
      summary: 'Emergency pause: applications and onboarding off. Needs a step-up.',
      tags: ['Admin: waiting room'],
      auth: 'staff',
      permission: 'admin',
      stepUp: true,
      body: PauseRequest,
      responses: [
        { status: 200, description: 'Paused', schema: AdmissionSettings },
        err(403, 'FORBIDDEN or STEP_UP_REQUIRED'),
      ],
      handler: async (c) => {
        c.res.json(await admission.pause(c.body.reason, actor(c as RequestContext<unknown, unknown>)));
      },
    }),
    route({
      method: 'post',
      path: '/api/v1/admin/admission/release-batch',
      operationId: 'releaseAdmissionBatch',
      summary: 'Admit the next waiting applications now (up to the batch size and the room available).',
      tags: ['Admin: waiting room'],
      auth: 'staff',
      permission: 'admin',
      responses: [{ status: 200, description: 'Result', schema: ReleaseBatchResponse }, err(403, 'FORBIDDEN')],
      handler: async (c) => {
        const r = await admission.release(actor(c));
        c.res.json({ admitted: r.admitted, stillWaiting: r.stillWaiting });
      },
    }),
    route({
      method: 'get',
      path: '/api/v1/admin/admission/summary',
      operationId: 'getAdmissionSummary',
      summary: 'Real waiting room counts (no estimates).',
      tags: ['Admin: waiting room'],
      auth: 'staff',
      permission: 'view',
      responses: [{ status: 200, description: 'Counts', schema: AdmissionSummary }, err(403, 'FORBIDDEN')],
      handler: async ({ res }) => {
        res.json(await admission.summary());
      },
    }),
  ];
}
