import {
  AdminPrivacyListQuery,
  AdminPrivacyPage,
  AdminPrivacyPatch,
  AdminPrivacyRequest,
  PrivacyCorrectionRequest,
  PrivacyDeleteRequest,
  PrivacyRequestDto,
  PrivacyRequestList,
} from '@grovyn/contracts';
import type { z } from 'zod';
import { creatorUserId, err, requestMeta, uuidParam } from '../../lib/params';
import { route, type RouteSpec, type StaffAuth } from '../../lib/routes';
import type { PrivacyService } from './service';

// Settings › Your data, and the admin Privacy requests view (BUILD_SPEC §9; ADR-017).

const ME = '/api/v1/me/privacy';
const ADMIN = '/api/v1/admin/privacy-requests';
const V = err(400, 'Validation failed');
const NF = err(404, 'NOT_FOUND');
const OPEN = err(409, 'REQUEST_OPEN (a request of this kind is already in progress)');
const created = { status: 201, description: 'Request recorded', schema: PrivacyRequestDto };
const tagged = <B = undefined, Q = undefined>(s: Omit<Parameters<typeof route<B, Q>>[0], 'tags' | 'auth'>): RouteSpec =>
  route<B, Q>({ ...s, tags: ['Your data'], auth: 'creator', responses: [...s.responses, err(401, 'UNAUTHENTICATED')] });

export function privacyRoutes(s: PrivacyService): RouteSpec[] {
  return [
    tagged({
      method: 'get',
      path: `${ME}/requests`,
      operationId: 'listPrivacyRequests',
      summary: 'Your export, deletion and correction requests, newest first.',
      responses: [{ status: 200, description: 'Requests', schema: PrivacyRequestList }],
      handler: async (c) => {
        c.res.json(await s.list(creatorUserId(c)));
      },
    }),
    tagged({
      method: 'post',
      path: `${ME}/export`,
      operationId: 'requestDataExport',
      summary:
        '"Export everything": the worker builds a zip (JSON + CSV) of your data and emails you when it is ready to download here. Three a day.',
      responses: [created, OPEN, err(429, 'RATE_LIMITED')],
      handler: async (c) => {
        c.res.status(201).json(await s.requestExport(creatorUserId(c), requestMeta(c)));
      },
    }),
    tagged({
      method: 'get',
      path: `${ME}/requests/{id}/download`,
      operationId: 'downloadDataExport',
      summary: 'Download your finished export (application/zip) while it lasts.',
      responses: [
        { status: 200, description: 'The zip file (application/zip)' },
        NF,
        err(410, 'EXPORT_EXPIRED'),
        err(503, 'STORAGE_UNAVAILABLE'),
      ],
      handler: async (c) => {
        const f = await s.download(creatorUserId(c), uuidParam(c), requestMeta(c));
        c.res
          .status(200)
          .set({
            'Content-Type': 'application/zip',
            'Content-Disposition': `attachment; filename="${f.filename}"`,
            'Content-Length': String(f.body.length),
          })
          .end(f.body);
      },
    }),
    tagged<z.infer<typeof PrivacyDeleteRequest>>({
      method: 'post',
      path: `${ME}/delete`,
      operationId: 'requestAccountDeletion',
      summary:
        'Delete my account and data. Needs your password. Your profile is hidden at once; the deletion runs after the grace period (admin Settings › Rules), and you can cancel until then.',
      body: PrivacyDeleteRequest,
      responses: [created, V, OPEN],
      handler: async (c) => {
        c.res.status(201).json(await s.requestDeletion(creatorUserId(c), c.body.password, requestMeta(c)));
      },
    }),
    tagged<z.infer<typeof PrivacyCorrectionRequest>>({
      method: 'post',
      path: `${ME}/correction`,
      operationId: 'requestDataCorrection',
      summary: 'Ask the Grovyn team to correct something about you.',
      body: PrivacyCorrectionRequest,
      responses: [created, V, OPEN],
      handler: async (c) => {
        c.res.status(201).json(await s.requestCorrection(creatorUserId(c), c.body.details, requestMeta(c)));
      },
    }),
    tagged({
      method: 'post',
      path: `${ME}/requests/{id}/cancel`,
      operationId: 'cancelAccountDeletion',
      summary: 'Cancel your deletion request before it runs. Your account and profile are back as they were.',
      responses: [
        { status: 200, description: 'Cancelled', schema: PrivacyRequestDto },
        NF,
        err(422, 'INVALID_TRANSITION'),
      ],
      handler: async (c) => {
        c.res.json(await s.cancel(creatorUserId(c), uuidParam(c), requestMeta(c)));
      },
    }),

    // ---- admin ----
    route<undefined, z.infer<typeof AdminPrivacyListQuery>>({
      method: 'get',
      path: ADMIN,
      operationId: 'listPrivacyRequestsAdmin',
      summary:
        'Privacy requests (open, closed or all), newest first. The target date is internal, not a legal deadline.',
      tags: ['Admin: privacy'],
      auth: 'staff',
      permission: 'privacy',
      query: AdminPrivacyListQuery,
      responses: [{ status: 200, description: 'Page', schema: AdminPrivacyPage }, V, err(403, 'FORBIDDEN')],
      handler: async (c) => {
        c.res.json(await s.adminList(c.query));
      },
    }),
    route({
      method: 'get',
      path: `${ADMIN}/{id}`,
      operationId: 'getPrivacyRequestAdmin',
      summary: 'One privacy request.',
      tags: ['Admin: privacy'],
      auth: 'staff',
      permission: 'privacy',
      responses: [{ status: 200, description: 'Request', schema: AdminPrivacyRequest }, err(403, 'FORBIDDEN'), NF],
      handler: async (c) => {
        c.res.json(await s.adminGet(uuidParam(c)));
      },
    }),
    route<z.infer<typeof AdminPrivacyPatch>>({
      method: 'patch',
      path: `${ADMIN}/{id}`,
      operationId: 'updatePrivacyRequest',
      summary:
        'Identity check, owner, status, hold reason and what was done. Completing (corrections) needs a confirmed identity and a resolution, and emails the requester. On hold stops a deletion from running. Audited.',
      tags: ['Admin: privacy'],
      auth: 'staff',
      permission: 'privacy',
      body: AdminPrivacyPatch,
      responses: [
        { status: 200, description: 'Request', schema: AdminPrivacyRequest },
        V,
        err(403, 'FORBIDDEN'),
        NF,
        err(409, 'VERSION_CONFLICT'),
        err(422, 'INVALID_TRANSITION'),
      ],
      handler: async (c) => {
        c.res.json(await s.adminPatch(uuidParam(c), c.body, c.staff as StaffAuth, requestMeta(c)));
      },
    }),
  ];
}
