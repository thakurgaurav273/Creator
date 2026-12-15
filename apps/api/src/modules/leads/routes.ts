import {
  AdminLeadDetail,
  AdminLeadListQuery,
  AdminLeadMatches,
  AdminLeadNoteRequest,
  AdminLeadPage,
  AdminLeadPatch,
  AdminLeadRouteRequest,
  BrandEnquirySubmitRequest,
  BrandEnquirySubmitResponse,
} from '@grovyn/contracts';
import type { z } from 'zod';
import { err, requestMeta, uuidParam } from '../../lib/params';
import { route, type RouteSpec, type StaffAuth } from '../../lib/routes';
import type { LeadService } from './service';

// Brand enquiries: the public form (landing + directory) and the admin "Brand enquiries" view (ADR-017).

const TAGS = ['Admin: brand enquiries'];
const BASE = '/api/v1/admin/brand-enquiries';
const V = err(400, 'Validation failed');
const F = err(403, 'FORBIDDEN');
const NF = err(404, 'NOT_FOUND');
const detailOk = { status: 200, description: 'Enquiry', schema: AdminLeadDetail };

export function leadRoutes(s: LeadService): RouteSpec[] {
  return [
    route<z.infer<typeof BrandEnquirySubmitRequest>>({
      method: 'post',
      path: '/api/v1/public/brand-enquiries',
      operationId: 'submitBrandEnquiry',
      summary:
        'Brand requirement from the landing page or the directory (creatorSlugs from the shortlist). submissionId is the idempotency key. No account needed.',
      tags: ['Brand enquiries'],
      auth: 'public',
      body: BrandEnquirySubmitRequest,
      idempotencyKey: 'optional',
      responses: [
        {
          status: 201,
          description: 'Stored; a thank-you email to the brand is queued. A replay returns the same body.',
          schema: BrandEnquirySubmitResponse,
        },
        V,
        err(409, 'DUPLICATE_ENQUIRY (same email and creator category within 24 hours) or IDEMPOTENCY_KEY_REUSED'),
        err(422, 'CONSENT_VERSION_OUTDATED'),
        err(429, 'RATE_LIMITED'),
        err(503, 'FEATURE_PAUSED (the brand_enquiries kill switch is off)'),
      ],
      handler: async ({ body, res, idempotencyKey, ipHash }) => {
        const r = await s.submit(body, { idempotencyKey, ipHash });
        if (r.replayed) res.setHeader('Idempotent-Replayed', 'true');
        res.status(r.status).json(r.body);
      },
    }),
    route<undefined, z.infer<typeof AdminLeadListQuery>>({
      method: 'get',
      path: BASE,
      operationId: 'listBrandEnquiries',
      summary:
        'Brand enquiries, newest first. Filters: all, mine, unowned (open, no owner), overdue (follow-up passed).',
      tags: TAGS,
      auth: 'staff',
      permission: 'leads',
      query: AdminLeadListQuery,
      responses: [{ status: 200, description: 'Page', schema: AdminLeadPage }, V, F],
      handler: async (c) => {
        c.res.json(await s.list(c.query, c.staff as StaffAuth));
      },
    }),
    route({
      method: 'get',
      path: `${BASE}/{id}`,
      operationId: 'getBrandEnquiry',
      summary: 'One enquiry with contact, brief, routing, same-organisation enquiries, notes and history.',
      tags: TAGS,
      auth: 'staff',
      permission: 'leads',
      responses: [detailOk, F, NF],
      handler: async (c) => {
        c.res.json(await s.detail(uuidParam(c), c.staff as StaffAuth));
      },
    }),
    route<z.infer<typeof AdminLeadPatch>>({
      method: 'patch',
      path: `${BASE}/{id}`,
      operationId: 'updateBrandEnquiry',
      summary:
        'Move status (closing needs a reason; reopening is admin-only), set owner and follow-up, "I contacted them just now", add a note. Audited.',
      tags: TAGS,
      auth: 'staff',
      permission: 'leadsW',
      body: AdminLeadPatch,
      responses: [detailOk, V, F, NF, err(409, 'VERSION_CONFLICT'), err(422, 'INVALID_TRANSITION')],
      handler: async (c) => {
        c.res.json(await s.patch(uuidParam(c), c.body, c.staff as StaffAuth, requestMeta(c)));
      },
    }),
    route<z.infer<typeof AdminLeadNoteRequest>>({
      method: 'post',
      path: `${BASE}/{id}/notes`,
      operationId: 'addBrandEnquiryNote',
      summary: 'Add an internal note.',
      tags: TAGS,
      auth: 'staff',
      permission: 'leadsW',
      body: AdminLeadNoteRequest,
      responses: [detailOk, V, F, NF],
      handler: async (c) => {
        c.res.json(await s.addNote(uuidParam(c), c.body.body, c.staff as StaffAuth));
      },
    }),
    route({
      method: 'get',
      path: `${BASE}/{id}/matching-creators`,
      operationId: 'listEnquiryMatches',
      summary:
        'Creators the brand picked, then up to 6 published creators with the same category or city who accept enquiries, and a "Copy shortlist" text.',
      tags: TAGS,
      auth: 'staff',
      permission: 'leads',
      responses: [{ status: 200, description: 'Matches', schema: AdminLeadMatches }, F, NF],
      handler: async (c) => {
        c.res.json(await s.matches(uuidParam(c)));
      },
    }),
    route<z.infer<typeof AdminLeadRouteRequest>>({
      method: 'post',
      path: `${BASE}/{id}/route`,
      operationId: 'routeBrandEnquiry',
      summary:
        'Route to creators: each gets it in their enquiry inbox and Today, and a notification (in-app and email per their settings). Contact details stay hidden until they accept. Audited.',
      tags: TAGS,
      auth: 'staff',
      permission: 'leadsW',
      body: AdminLeadRouteRequest,
      responses: [detailOk, V, F, NF, err(422, 'INVALID_TRANSITION (closed or blocked enquiry)')],
      handler: async (c) => {
        c.res.json(await s.route(uuidParam(c), c.body.creatorIds, c.staff as StaffAuth, requestMeta(c)));
      },
    }),
  ];
}
