import { CreatorCardPage, PublicCreatorListQuery, PublicProfile } from '@grovyn/contracts';
import type { z } from 'zod';
import { err } from '../../lib/params';
import { route, type RouteSpec } from '../../lib/routes';
import type { PublicService } from './service';

const TAGS = ['Public'];

export function publicRoutes(s: PublicService): RouteSpec[] {
  return [
    route<undefined, z.infer<typeof PublicCreatorListQuery>>({
      method: 'get',
      path: '/api/v1/public/creators',
      operationId: 'listCreators',
      summary: 'Published creators as cards, newest, recently updated or by name. Filters and search come with the directory.',
      tags: TAGS,
      auth: 'public',
      query: PublicCreatorListQuery,
      responses: [{ status: 200, description: 'Page', schema: CreatorCardPage }, err(400, 'Validation failed')],
      handler: async (c) => {
        c.res.setHeader('Cache-Control', 'public, max-age=60');
        c.res.json(await s.list(c.query));
      },
    }),
    route({
      method: 'get',
      path: '/api/v1/public/creators/{slug}',
      operationId: 'getCreator',
      summary: 'A published profile (public fields only). Anything else is a 404.',
      tags: TAGS,
      auth: 'public',
      responses: [{ status: 200, description: 'Profile', schema: PublicProfile }, err(404, 'NOT_FOUND')],
      handler: async (c) => {
        c.res.setHeader('Cache-Control', 'public, max-age=60');
        c.res.json(await s.profile(c.params.slug ?? ''));
      },
    }),
    route({
      method: 'get',
      path: '/creators/{slug}',
      operationId: 'renderCreatorPage',
      summary: 'The profile page as HTML for people, link previews and search engines (meta tags, canonical, JSON-LD).',
      tags: ['Pages'],
      auth: 'public',
      responses: [
        { status: 200, description: 'text/html' },
        { status: 404, description: 'text/html, noindex' },
      ],
      handler: async (c) => {
        const r = await s.renderPage(c.params.slug ?? '');
        c.res.status(r.status);
        c.res.setHeader('Content-Type', 'text/html; charset=utf-8');
        c.res.setHeader('Cache-Control', r.status === 200 ? 'public, max-age=60' : 'no-store');
        if (r.status !== 200) c.res.setHeader('X-Robots-Tag', 'noindex');
        c.res.end(r.html);
      },
    }),
    route({
      method: 'get',
      path: '/sitemap.xml',
      operationId: 'getSitemap',
      summary: 'Published profiles only.',
      tags: ['Pages'],
      auth: 'public',
      responses: [{ status: 200, description: 'application/xml' }],
      handler: async (c) => {
        c.res.setHeader('Content-Type', 'application/xml; charset=utf-8');
        c.res.setHeader('Cache-Control', 'public, max-age=600');
        c.res.end(await s.sitemap());
      },
    }),
  ];
}
