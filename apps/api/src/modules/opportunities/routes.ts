import {
  AdminOpportunity,
  AdminOpportunityApplications,
  AdminOpportunityCreate,
  AdminOpportunityListQuery,
  AdminOpportunityPage,
  AdminOpportunityPatch,
  OpportunityApplicationDto,
  OpportunityApplicationList,
  OpportunityApplicationStatusRequest,
  OpportunityApplyRequest,
  OpportunityDto,
  OpportunityListQuery,
  OpportunityPage,
  VersionOnlyRequest,
} from '@grovyn/contracts';
import type { z } from 'zod';
import { creatorUserId, err, requestMeta, uuidParam } from '../../lib/params';
import { route, type RouteSpec, type StaffAuth } from '../../lib/routes';
import type { OpportunityService } from './service';

// Opportunities (BUILD_SPEC §8 Opportunities; ADR-017). Creator routes answer 404 FEATURE_OFF while the
// `opportunities` flag is off for the creator. Staff routes are API only (Q35: no admin screen yet).

const ME = '/api/v1/me';
const ADMIN = '/api/v1/admin/opportunities';
const V = err(400, 'Validation failed');
const NF = err(404, 'NOT_FOUND or FEATURE_OFF');
const F = err(403, 'FORBIDDEN');
const ok = (schema: z.ZodType, description = 'OK') => ({ status: 200, description, schema });
const creatorRoute = <B = undefined, Q = undefined>(
  s: Omit<Parameters<typeof route<B, Q>>[0], 'tags' | 'auth'>
): RouteSpec =>
  route<B, Q>({
    ...s,
    tags: ['Opportunities'],
    auth: 'creator',
    responses: [...s.responses, err(401, 'UNAUTHENTICATED')],
  });
const adminRoute = <B = undefined, Q = undefined>(
  s: Omit<Parameters<typeof route<B, Q>>[0], 'tags' | 'auth' | 'permission'>
): RouteSpec =>
  route<B, Q>({
    ...s,
    tags: ['Admin: opportunities'],
    auth: 'staff',
    permission: 'admin',
    responses: [...s.responses, F],
  });

export function opportunityRoutes(s: OpportunityService): RouteSpec[] {
  const move = (path: 'publish' | 'close' | 'reopen', to: 'OPEN' | 'CLOSED', summary: string) =>
    adminRoute<z.infer<typeof VersionOnlyRequest>>({
      method: 'post',
      path: `${ADMIN}/{id}/${path}`,
      operationId: `${path}Opportunity`,
      summary,
      body: VersionOnlyRequest,
      responses: [ok(AdminOpportunity), V, NF, err(409, 'VERSION_CONFLICT'), err(422, 'INVALID_TRANSITION')],
      handler: async (c) => {
        c.res.json(await s.move(uuidParam(c), to, c.body.version, c.staff as StaffAuth, requestMeta(c)));
      },
    });
  return [
    creatorRoute<undefined, z.infer<typeof OpportunityListQuery>>({
      method: 'get',
      path: `${ME}/opportunities`,
      operationId: 'listOpportunities',
      summary:
        'Open opportunities from brands, newest first, with your application if you applied. Empty when there are none.',
      query: OpportunityListQuery,
      responses: [ok(OpportunityPage), V, NF],
      handler: async (c) => {
        c.res.json(await s.list(creatorUserId(c), c.query));
      },
    }),
    creatorRoute({
      method: 'get',
      path: `${ME}/opportunities/{id}`,
      operationId: 'getOpportunity',
      summary: 'One opportunity (open, or closed if you applied).',
      responses: [ok(OpportunityDto), NF],
      handler: async (c) => {
        c.res.json(await s.get(creatorUserId(c), uuidParam(c)));
      },
    }),
    creatorRoute<z.infer<typeof OpportunityApplyRequest>>({
      method: 'post',
      path: `${ME}/opportunities/{id}/apply`,
      operationId: 'applyToOpportunity',
      summary: 'Apply with a short pitch (or apply again after withdrawing). Needs a published profile.',
      body: OpportunityApplyRequest,
      responses: [
        { status: 201, description: 'Applied', schema: OpportunityApplicationDto },
        ok(OpportunityApplicationDto, 'Already applied'),
        V,
        NF,
        err(422, 'APPLY_CLOSED or PUBLISH_FIRST'),
      ],
      handler: async (c) => {
        const r = await s.apply(creatorUserId(c), uuidParam(c), c.body.pitch);
        c.res.status(r.created ? 201 : 200).json(r.dto);
      },
    }),
    creatorRoute<undefined, z.infer<typeof OpportunityListQuery>>({
      method: 'get',
      path: `${ME}/opportunity-applications`,
      operationId: 'listMyOpportunityApplications',
      summary: 'My applications, newest first.',
      query: OpportunityListQuery,
      responses: [ok(OpportunityApplicationList), V, NF],
      handler: async (c) => {
        c.res.json(await s.myApplications(creatorUserId(c), c.query));
      },
    }),
    creatorRoute({
      method: 'post',
      path: `${ME}/opportunity-applications/{id}/withdraw`,
      operationId: 'withdrawOpportunityApplication',
      summary: 'Withdraw an application that is submitted or shortlisted.',
      responses: [ok(OpportunityApplicationDto), NF, err(422, 'INVALID_TRANSITION')],
      handler: async (c) => {
        c.res.json(await s.withdraw(creatorUserId(c), uuidParam(c)));
      },
    }),

    // ---- admin ----
    adminRoute<undefined, z.infer<typeof AdminOpportunityListQuery>>({
      method: 'get',
      path: ADMIN,
      operationId: 'listOpportunitiesAdmin',
      summary: 'All opportunities (any status), newest first.',
      query: AdminOpportunityListQuery,
      responses: [ok(AdminOpportunityPage), V],
      handler: async (c) => {
        c.res.json(await s.adminList(c.query));
      },
    }),
    adminRoute<z.infer<typeof AdminOpportunityCreate>>({
      method: 'post',
      path: ADMIN,
      operationId: 'createOpportunity',
      summary: 'Create a listing as a draft (only real listings from real brands). Audited.',
      body: AdminOpportunityCreate,
      responses: [{ status: 201, description: 'Created', schema: AdminOpportunity }, V],
      handler: async (c) => {
        c.res.status(201).json(await s.create(c.body, c.staff as StaffAuth, requestMeta(c)));
      },
    }),
    adminRoute({
      method: 'get',
      path: `${ADMIN}/{id}`,
      operationId: 'getOpportunityAdmin',
      summary: 'One listing.',
      responses: [ok(AdminOpportunity), NF],
      handler: async (c) => {
        c.res.json(await s.adminGet(uuidParam(c)));
      },
    }),
    adminRoute<z.infer<typeof AdminOpportunityPatch>>({
      method: 'patch',
      path: `${ADMIN}/{id}`,
      operationId: 'updateOpportunity',
      summary: 'Edit a listing. Audited.',
      body: AdminOpportunityPatch,
      responses: [ok(AdminOpportunity), V, NF, err(409, 'VERSION_CONFLICT')],
      handler: async (c) => {
        c.res.json(await s.patch(uuidParam(c), c.body, c.staff as StaffAuth, requestMeta(c)));
      },
    }),
    move('publish', 'OPEN', 'Publish a draft: creators with the flag see it.'),
    move('close', 'CLOSED', 'Close a listing: it leaves the list; applicants still see it in My applications.'),
    move('reopen', 'OPEN', 'Reopen a closed listing.'),
    adminRoute({
      method: 'get',
      path: `${ADMIN}/{id}/applications`,
      operationId: 'listOpportunityApplicationsAdmin',
      summary: 'Applications to one listing, oldest first.',
      responses: [ok(AdminOpportunityApplications), NF],
      handler: async (c) => {
        c.res.json(await s.applications(uuidParam(c)));
      },
    }),
    adminRoute<z.infer<typeof OpportunityApplicationStatusRequest>>({
      method: 'post',
      path: '/api/v1/admin/opportunity-applications/{id}/status',
      operationId: 'setOpportunityApplicationStatus',
      summary: 'Shortlist, mark not selected, or move back to submitted. Audited.',
      body: OpportunityApplicationStatusRequest,
      responses: [ok(AdminOpportunityApplications), V, NF, err(422, 'INVALID_TRANSITION')],
      handler: async (c) => {
        c.res.json(await s.setApplicationStatus(uuidParam(c), c.body.status, c.staff as StaffAuth, requestMeta(c)));
      },
    }),
  ];
}
