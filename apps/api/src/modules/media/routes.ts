import { MediaRef, UploadRequest, UploadResponse } from '@grovyn/contracts';
import { z } from 'zod';
import { creatorUserId, err, noContent, uuidParam } from '../../lib/params';
import { route, type RouteSpec } from '../../lib/routes';
import type { MediaService } from './service';
import type { FlagService } from '../platform/flags';

const TAGS = ['Media'];
const SignedQuery = z.object({ exp: z.string().max(20).optional(), sig: z.string().max(100).optional() });

export function mediaRoutes(s: MediaService, flags?: FlagService): RouteSpec[] {
  return [
    route<z.infer<typeof UploadRequest>>({
      method: 'post',
      path: '/api/v1/me/uploads',
      operationId: 'createUpload',
      summary: 'Get a 15-minute upload URL for one image (JPEG, PNG or WebP, up to 10 MB). PUT the file there, then confirm.',
      tags: TAGS,
      auth: 'creator',
      body: UploadRequest,
      responses: [
        { status: 201, description: 'Upload slot', schema: UploadResponse },
        err(400, 'Validation failed'),
        err(429, 'RATE_LIMITED'),
        err(503, 'STORAGE_UNAVAILABLE or FEATURE_PAUSED (uploads kill switch off)'),
      ],
      handler: async (c) => {
        await flags?.require('uploads');
        c.res.status(201).json(await s.createUpload(creatorUserId(c), c.body));
      },
    }),
    route({
      method: 'post',
      path: '/api/v1/me/uploads/{id}/confirm',
      operationId: 'confirmUpload',
      summary: 'Say the PUT finished. The image is then checked and resized; poll GET /me/media/{id} until READY or REJECTED.',
      tags: TAGS,
      auth: 'creator',
      responses: [
        { status: 200, description: 'Media state', schema: MediaRef },
        err(404, 'NOT_FOUND'),
        err(410, 'UPLOAD_EXPIRED'),
        err(422, 'MEDIA_NOT_READY: the file has not arrived yet'),
        err(503, 'STORAGE_UNAVAILABLE'),
      ],
      handler: async (c) => {
        c.res.json(await s.confirm(creatorUserId(c), uuidParam(c)));
      },
    }),
    route({
      method: 'get',
      path: '/api/v1/me/media/{id}',
      operationId: 'getMyMedia',
      summary: 'State of one of your images, with signed URLs once READY.',
      tags: TAGS,
      auth: 'creator',
      responses: [{ status: 200, description: 'Media state', schema: MediaRef }, err(404, 'NOT_FOUND')],
      handler: async (c) => {
        c.res.json(await s.get(creatorUserId(c), uuidParam(c)));
      },
    }),
    route({
      method: 'delete',
      path: '/api/v1/me/media/{id}',
      operationId: 'deleteMyMedia',
      summary: 'Remove an image (taken off your avatar or cover at once; files are deleted by the worker).',
      tags: TAGS,
      auth: 'creator',
      responses: [noContent, err(404, 'NOT_FOUND'), err(422, 'INVALID_TRANSITION: a portfolio item has only this image')],
      handler: async (c) => {
        await s.remove(creatorUserId(c), uuidParam(c));
        c.res.status(204).end();
      },
    }),
    route<undefined, z.infer<typeof SignedQuery>>({
      method: 'get',
      path: '/api/v1/media/{id}/{variant}',
      operationId: 'getMediaVariant',
      summary:
        'An image variant (small 400 px, large 1600 px, WebP, no EXIF). Public while part of a published profile; otherwise needs a signed URL.',
      tags: TAGS,
      auth: 'public',
      query: SignedQuery,
      responses: [{ status: 200, description: 'image/webp' }, err(404, 'NOT_FOUND'), err(503, 'STORAGE_UNAVAILABLE')],
      handler: async (c) => {
        const r = await s.stream(c.params.id ?? '', c.params.variant ?? '', c.query.exp, c.query.sig);
        c.res.setHeader('Content-Type', r.mime);
        c.res.setHeader('Cache-Control', r.cache);
        c.res.setHeader('X-Content-Type-Options', 'nosniff');
        c.res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
        c.res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
        c.res.status(200).end(r.body);
      },
    }),
  ];
}
