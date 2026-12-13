import { AdminProfileDecision, AdminProfileDetail, AdminProfileListQuery, AdminProfilePage, AdminRequestChanges } from '@grovyn/contracts';
import type { z } from 'zod';
import { err, requestMeta, uuidParam } from '../../lib/params';
import { route, type RouteSpec, type StaffAuth } from '../../lib/routes';
import type { AdminProfileService } from './service';

const TAGS = ['Admin: profiles'];
const BASE = '/api/v1/admin/profiles';
const detailOk = { status: 200, description: 'Profile', schema: AdminProfileDetail };
const decisionErrors = [
  err(400, 'Validation failed'),
  err(403, 'FORBIDDEN'),
  err(404, 'NOT_FOUND'),
  err(409, 'VERSION_CONFLICT (details.currentVersion)'),
  err(422, 'INVALID_TRANSITION'),
];

export function adminProfileRoutes(s: AdminProfileService): RouteSpec[] {
  return [
    route<undefined, z.infer<typeof AdminProfileListQuery>>({
      method: 'get',
      path: BASE,
      operationId: 'listProfiles',
      summary: 'Profiles by status. IN_REVIEW is the review queue, oldest first; other views are most recently changed first.',
      tags: TAGS,
      auth: 'staff',
      permission: 'review',
      query: AdminProfileListQuery,
      responses: [{ status: 200, description: 'Page', schema: AdminProfilePage }, err(400, 'Validation failed'), err(403, 'FORBIDDEN')],
      handler: async (c) => {
        c.res.json(await s.list(c.query));
      },
    }),
    route({
      method: 'get',
      path: `${BASE}/{id}`,
      operationId: 'getProfileForReview',
      summary: 'The public view of a profile (images through signed URLs), its history, and edits made after publishing.',
      tags: TAGS,
      auth: 'staff',
      permission: 'review',
      responses: [detailOk, err(403, 'FORBIDDEN'), err(404, 'NOT_FOUND')],
      handler: async (c) => {
        c.res.json(await s.detail(uuidParam(c)));
      },
    }),
    route<z.infer<typeof AdminProfileDecision>>({
      method: 'post',
      path: `${BASE}/{id}/approve`,
      operationId: 'approveProfile',
      summary: 'Publish a profile in review. Emails the creator.',
      tags: TAGS,
      auth: 'staff',
      permission: 'decide',
      body: AdminProfileDecision,
      responses: [detailOk, ...decisionErrors],
      handler: async (c) => {
        c.res.json(await s.approve(uuidParam(c), c.body, c.staff as StaffAuth, requestMeta(c)));
      },
    }),
    route<z.infer<typeof AdminRequestChanges>>({
      method: 'post',
      path: `${BASE}/{id}/request-changes`,
      operationId: 'requestProfileChanges',
      summary: 'Send a profile in review back with a message. Emails the creator; the profile stays private.',
      tags: TAGS,
      auth: 'staff',
      permission: 'decide',
      body: AdminRequestChanges,
      responses: [detailOk, ...decisionErrors],
      handler: async (c) => {
        c.res.json(await s.requestChanges(uuidParam(c), c.body, c.staff as StaffAuth, requestMeta(c)));
      },
    }),
    route({
      method: 'post',
      path: `${BASE}/{id}/edits/reviewed`,
      operationId: 'markProfileEditsReviewed',
      summary: 'Mark the edits made since publishing as looked at.',
      tags: TAGS,
      auth: 'staff',
      permission: 'review',
      responses: [detailOk, err(403, 'FORBIDDEN'), err(404, 'NOT_FOUND')],
      handler: async (c) => {
        c.res.json(await s.reviewEdits(uuidParam(c), c.staff as StaffAuth, requestMeta(c)));
      },
    }),
  ];
}
