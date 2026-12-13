import {
  AudienceSnapshot,
  AudienceSnapshotInput,
  AudienceSnapshotList,
  AudienceSnapshotPatch,
  BioLinkDto,
  BioLinkInput,
  BioLinkList,
  BioLinkPatch,
  InsightEventRequest,
  InsightsQuery,
  InsightsResponse,
  MediaKitPatchRequest,
  MediaKitSettings,
  MediaKitShareLink,
  OrderRequest,
  PortfolioItem,
  PortfolioItemInput,
  PortfolioItemList,
  PortfolioItemPatch,
  PublicMediaKit,
  ServiceDto,
  ServiceInput,
  ServiceList,
  ServicePatch,
  SocialAccount,
  SocialAccountInput,
  SocialAccountList,
  SocialAccountPatch,
} from '@grovyn/contracts';
import type { z } from 'zod';
import { creatorUserId, err, ipKey, noContent, uuidParam } from '../../lib/params';
import { route, type ResponseSpec, type RouteSpec } from '../../lib/routes';
import type { PresenceService } from './service';

interface Crud<I, P> {
  list(userId: string): Promise<unknown>;
  create(userId: string, b: I): Promise<unknown>;
  patch(userId: string, id: string, b: P): Promise<unknown>;
  remove(userId: string, id: string): Promise<void>;
}

/** GET list, POST create, PATCH /{id}, DELETE /{id} for one kind of presence item. */
function crud<I, P>(o: {
  path: string;
  name: string;
  plural: string;
  tag: string;
  list: z.ZodType;
  item: z.ZodType;
  input: z.ZodType<I>;
  patch: z.ZodType<P>;
  /** Read when a request arrives, not when routes are built (OpenAPI generation passes stubs). */
  svc: () => Crud<I, P>;
  createErrors?: ResponseSpec[];
  patchErrors?: ResponseSpec[];
}): RouteSpec[] {
  const base = `/api/v1/me/${o.path}`;
  const tags = [o.tag];
  const what = o.path.replace('-', ' ');
  return [
    route({
      method: 'get',
      path: base,
      operationId: `list${o.plural}`,
      summary: `The signed-in creator’s ${what}.`,
      tags,
      auth: 'creator',
      responses: [{ status: 200, description: 'List', schema: o.list }, err(401, 'UNAUTHENTICATED')],
      handler: async (c) => {
        c.res.json(await o.svc().list(creatorUserId(c)));
      },
    }),
    route<I>({
      method: 'post',
      path: base,
      operationId: `create${o.name}`,
      summary: `Add to your ${what}.`,
      tags,
      auth: 'creator',
      body: o.input,
      responses: [{ status: 201, description: 'Created', schema: o.item }, err(400, 'Validation failed'), ...(o.createErrors ?? [])],
      handler: async (c) => {
        c.res.status(201).json(await o.svc().create(creatorUserId(c), c.body));
      },
    }),
    route<P>({
      method: 'patch',
      path: `${base}/{id}`,
      operationId: `update${o.name}`,
      summary: `Change one of your ${what}. Another creator’s id is a 404.`,
      tags,
      auth: 'creator',
      body: o.patch,
      responses: [
        { status: 200, description: 'Updated', schema: o.item },
        err(400, 'Validation failed'),
        err(404, 'NOT_FOUND'),
        ...(o.patchErrors ?? []),
      ],
      handler: async (c) => {
        c.res.json(await o.svc().patch(creatorUserId(c), uuidParam(c), c.body));
      },
    }),
    route({
      method: 'delete',
      path: `${base}/{id}`,
      operationId: `delete${o.name}`,
      summary: `Remove one of your ${what}.`,
      tags,
      auth: 'creator',
      responses: [noContent, err(404, 'NOT_FOUND')],
      handler: async (c) => {
        await o.svc().remove(creatorUserId(c), uuidParam(c));
        c.res.status(204).end();
      },
    }),
  ];
}

const orderRoute = (path: string, operationId: string, list: z.ZodType, run: (userId: string, ids: string[]) => Promise<unknown>) =>
  route<z.infer<typeof OrderRequest>>({
    method: 'put',
    path: `/api/v1/me/${path}/order`,
    operationId,
    summary: 'Set the order: send every id exactly once.',
    tags: ['Presence'],
    auth: 'creator',
    body: OrderRequest,
    responses: [{ status: 200, description: 'List in the new order', schema: list }, err(400, 'Validation failed')],
    handler: async (c) => {
      c.res.json(await run(creatorUserId(c), c.body.ids));
    },
  });

export function presenceRoutes(s: PresenceService): RouteSpec[] {
  const tag = 'Presence';
  return [
    ...crud({
      path: 'socials',
      name: 'SocialAccount',
      plural: 'SocialAccounts',
      tag,
      list: SocialAccountList,
      item: SocialAccount,
      input: SocialAccountInput,
      patch: SocialAccountPatch,
      svc: () => s.socials,
    }),
    ...crud({
      path: 'bio-links',
      name: 'BioLink',
      plural: 'BioLinks',
      tag,
      list: BioLinkList,
      item: BioLinkDto,
      input: BioLinkInput,
      patch: BioLinkPatch,
      svc: () => s.bioLinks,
      createErrors: [err(422, 'BIO_LINK_LIMIT (10 links)')],
    }),
    orderRoute('bio-links', 'orderBioLinks', BioLinkList, (u, ids) => s.bioLinks.order(u, ids)),
    ...crud({
      path: 'audience',
      name: 'AudienceSnapshot',
      plural: 'AudienceSnapshots',
      tag,
      list: AudienceSnapshotList,
      item: AudienceSnapshot,
      input: AudienceSnapshotInput,
      patch: AudienceSnapshotPatch,
      svc: () => s.audience,
    }),
    ...crud({
      path: 'services',
      name: 'Service',
      plural: 'Services',
      tag,
      list: ServiceList,
      item: ServiceDto,
      input: ServiceInput,
      patch: ServicePatch,
      svc: () => s.services,
    }),
    ...crud({
      path: 'portfolio',
      name: 'PortfolioItem',
      plural: 'PortfolioItems',
      tag,
      list: PortfolioItemList,
      item: PortfolioItem,
      input: PortfolioItemInput,
      patch: PortfolioItemPatch,
      svc: () => s.portfolio,
      createErrors: [err(422, 'FEATURE_LIMIT (6 featured) or MEDIA_NOT_READY')],
      patchErrors: [err(422, 'FEATURE_LIMIT (6 featured) or MEDIA_NOT_READY')],
    }),
    orderRoute('portfolio', 'orderPortfolio', PortfolioItemList, (u, ids) => s.portfolio.order(u, ids)),

    // ---- media kit ----
    route({
      method: 'get',
      path: '/api/v1/me/media-kit',
      operationId: 'getMediaKit',
      summary: 'Media kit settings: sections shown, footer, share link state.',
      tags: ['Media kit'],
      auth: 'creator',
      responses: [{ status: 200, description: 'Settings', schema: MediaKitSettings }],
      handler: async (c) => {
        c.res.json(await s.mediaKit.get(creatorUserId(c)));
      },
    }),
    route<z.infer<typeof MediaKitPatchRequest>>({
      method: 'patch',
      path: '/api/v1/me/media-kit',
      operationId: 'updateMediaKit',
      summary: 'Choose sections and the “Made with Grovyn” footer (off unless the creator turns it on).',
      tags: ['Media kit'],
      auth: 'creator',
      body: MediaKitPatchRequest,
      responses: [{ status: 200, description: 'Settings', schema: MediaKitSettings }, err(400, 'Validation failed'), err(409, 'VERSION_CONFLICT')],
      handler: async (c) => {
        c.res.json(await s.mediaKit.patch(creatorUserId(c), c.body));
      },
    }),
    route({
      method: 'get',
      path: '/api/v1/me/media-kit/preview',
      operationId: 'previewMediaKit',
      summary: 'The kit exactly as a brand with the link sees it (public fields only).',
      tags: ['Media kit'],
      auth: 'creator',
      responses: [{ status: 200, description: 'Kit', schema: PublicMediaKit }],
      handler: async (c) => {
        c.res.json(await s.mediaKit.preview(creatorUserId(c)));
      },
    }),
    route({
      method: 'post',
      path: '/api/v1/me/media-kit/share-link',
      operationId: 'createMediaKitShareLink',
      summary: 'Make a new share link (the old one stops working). The link is shown once and opens only while the profile is published.',
      tags: ['Media kit'],
      auth: 'creator',
      responses: [{ status: 201, description: 'Link', schema: MediaKitShareLink }, err(429, 'RATE_LIMITED')],
      handler: async (c) => {
        c.res.status(201).json(await s.mediaKit.createShareLink(creatorUserId(c)));
      },
    }),
    route({
      method: 'delete',
      path: '/api/v1/me/media-kit/share-link',
      operationId: 'revokeMediaKitShareLink',
      summary: 'Turn the share link off.',
      tags: ['Media kit'],
      auth: 'creator',
      responses: [noContent],
      handler: async (c) => {
        await s.mediaKit.revokeShareLink(creatorUserId(c));
        c.res.status(204).end();
      },
    }),
    route({
      method: 'get',
      path: '/api/v1/public/media-kits/{token}',
      operationId: 'getSharedMediaKit',
      summary: 'A shared media kit. Unknown, revoked or unpublished: 404.',
      tags: ['Public'],
      auth: 'public',
      responses: [{ status: 200, description: 'Kit', schema: PublicMediaKit }, err(404, 'NOT_FOUND'), err(429, 'RATE_LIMITED')],
      handler: async (c) => {
        c.res.setHeader('X-Robots-Tag', 'noindex');
        c.res.setHeader('Cache-Control', 'private, no-store');
        c.res.json(await s.mediaKit.byToken(c.params.token ?? '', ipKey(c)));
      },
    }),

    // ---- insights ----
    route<undefined, z.infer<typeof InsightsQuery>>({
      method: 'get',
      path: '/api/v1/me/insights',
      operationId: 'getInsights',
      summary: 'Profile views, shares and enquiry clicks counted by Grovyn (GROVYN_TRACKED), by day in your timezone.',
      tags: ['Insights'],
      auth: 'creator',
      query: InsightsQuery,
      responses: [{ status: 200, description: 'Insights', schema: InsightsResponse }, err(400, 'Validation failed')],
      handler: async (c) => {
        c.res.json(await s.insights(creatorUserId(c), Number(c.query.days) as 7 | 30 | 90));
      },
    }),
    route<z.infer<typeof InsightEventRequest>>({
      method: 'post',
      path: '/api/v1/public/insights-events',
      operationId: 'recordInsightEvent',
      summary:
        'Beacon from a public page. Always 204: unknown profiles, the owner’s own views and repeats within 30 minutes are not counted.',
      tags: ['Public'],
      auth: 'public',
      body: InsightEventRequest,
      responses: [noContent, err(400, 'Validation failed'), err(429, 'RATE_LIMITED')],
      handler: async (c) => {
        await s.recordInsight(c.body, { ipHash: ipKey(c), userId: c.creator?.userId ?? null });
        c.res.status(204).end();
      },
    }),
  ];
}
