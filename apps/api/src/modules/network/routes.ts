import {
  BlockCreateRequest,
  BlockDto,
  BlockList,
  CollabRequestAcceptRequest,
  CollabRequestCreateRequest,
  CollabRequestDto,
  CollabRequestList,
  CollabRequestListQuery,
  ConnectionList,
  ConnectionListQuery,
  ConnectionRequestCreateRequest,
  ConnectionRequestDto,
  ConnectionRequestList,
  ConnectionRequestListQuery,
  CreatorCardPage,
  DirectoryFacets,
  DirectoryFacetsQuery,
  DiscoverPage,
  DiscoverQuery,
  FeaturedCreateRequest,
  FeaturedDto,
  FeaturedEndRequest,
  FeaturedList,
  NetworkListQuery,
  PublicCreatorListQuery,
  PublicReportRequest,
  PublicReportResponse,
  SavedCreateRequest,
  SavedCreatorDto,
  SavedCreatorList,
  SearchSuggestions,
  SearchSuggestQuery,
} from '@grovyn/contracts';
import type { z } from 'zod';
import type { ServiceDeps } from '../../deps';
import { creatorUserId, err, ipKey, noContent, requestMeta, uuidParam } from '../../lib/params';
import { LIMITS } from '../../lib/rate-limit';
import { route, type ResponseSpec, type RouteSpec, type StaffAuth } from '../../lib/routes';
import type { DirectoryService } from './directory';
import type { FlagService } from '../platform/flags';
import type { NetworkService } from './service';

// Network and directory routes (BUILD_SPEC §8 Public + Network; ADR-016). Public reads carry public fields only.
// /me/* routes act for the signed-in creator; another creator's request or connection is a 404.

export interface NetworkServices {
  directory: DirectoryService;
  network: NetworkService;
  limiter: ServiceDeps['limiter'];
  /** Kill switches (ADR-017); absent in tests that build the routes without them. */
  flags?: FlagService;
}

const V = err(400, 'Validation failed');
const NF = err(404, 'NOT_FOUND');
const IT = err(422, 'INVALID_TRANSITION');
const NA = err(422, 'NOT_ALLOWED (one answer for self, blocks, cooldown and the other creator’s settings)');
const PF = err(422, 'PUBLISH_FIRST');
const RL = err(429, 'RATE_LIMITED (Retry-After)');
const PAUSED = err(503, 'FEATURE_PAUSED (kill switch off)');
const ok = (schema: z.ZodType, description = 'OK'): ResponseSpec => ({ status: 200, description, schema });
const created = (schema: z.ZodType, description = 'Created'): ResponseSpec => ({ status: 201, description, schema });

const tagged =
  (tag: string) =>
  <B = undefined, Q = undefined>(s: Omit<RouteSpec<B, Q>, 'tags' | 'auth'>): RouteSpec =>
    route<B, Q>({ ...s, tags: [tag], auth: 'creator', responses: [...s.responses, err(401, 'UNAUTHENTICATED')] });
const network = tagged('Network');

const ME = '/api/v1/me';
const PUB = '/api/v1/public';
const ADMIN = '/api/v1/admin/profiles';

export function networkRoutes(get: () => NetworkServices): RouteSpec[] {
  const dir = () => get().directory;
  const directoryOn = async () => {
    await get().flags?.require('directory');
  };
  const net = () => get().network;
  const connAction = (
    action: 'accept' | 'decline' | 'withdraw',
    code: 'ACCEPT' | 'DECLINE' | 'WITHDRAW',
    summary: string
  ) =>
    network({
      method: 'post',
      path: `${ME}/connection-requests/{id}/${action}`,
      operationId: `${action}ConnectionRequest`,
      summary,
      responses: [ok(ConnectionRequestDto), NF, IT],
      handler: async (c) => {
        c.res.json(await net().actOnConnection(creatorUserId(c), uuidParam(c), code));
      },
    });
  const creqAction = (action: 'decline' | 'withdraw', code: 'DECLINE' | 'WITHDRAW', summary: string) =>
    network({
      method: 'post',
      path: `${ME}/collab-requests/{id}/${action}`,
      operationId: `${action}CollabRequest`,
      summary,
      responses: [ok(CollabRequestDto), NF, IT],
      handler: async (c) => {
        c.res.json(await net().actOnCollabRequest(creatorUserId(c), uuidParam(c), code));
      },
    });

  return [
    // ---- public directory ----
    route<undefined, z.infer<typeof PublicCreatorListQuery>>({
      method: 'get',
      path: `${PUB}/creators`,
      operationId: 'listCreators',
      summary:
        'The creator directory: published, listed profiles as cards. Filters combine; q searches in English, Devanagari or Hinglish. Sort defaults to relevance when searching, else newest.',
      tags: ['Public'],
      auth: 'public',
      query: PublicCreatorListQuery,
      responses: [ok(CreatorCardPage, 'Page'), V, PAUSED],
      handler: async (c) => {
        c.res.setHeader('Cache-Control', 'public, max-age=60');
        await directoryOn();
        c.res.json(await dir().publicList(c.query));
      },
    }),
    route<undefined, z.infer<typeof DirectoryFacetsQuery>>({
      method: 'get',
      path: `${PUB}/facets`,
      operationId: 'getDirectoryFacets',
      summary: 'Counts per filter value for the directory. Each facet applies every filter except its own.',
      tags: ['Public'],
      auth: 'public',
      query: DirectoryFacetsQuery,
      responses: [ok(DirectoryFacets), V, PAUSED],
      handler: async (c) => {
        c.res.setHeader('Cache-Control', 'public, max-age=60');
        await directoryOn();
        c.res.json(await dir().facets(c.query));
      },
    }),
    route<undefined, z.infer<typeof SearchSuggestQuery>>({
      method: 'get',
      path: `${PUB}/search/suggest`,
      operationId: 'suggestSearch',
      summary: 'Up to 8 suggestions from 2 characters: categories, places, then up to 5 creators.',
      tags: ['Public'],
      auth: 'public',
      query: SearchSuggestQuery,
      responses: [ok(SearchSuggestions), V, RL, PAUSED],
      handler: async (c) => {
        await get().limiter.hit(LIMITS.suggestIp, ipKey(c));
        c.res.setHeader('Cache-Control', 'public, max-age=60');
        await directoryOn();
        c.res.json(await dir().suggest(c.query.q));
      },
    }),
    route<z.infer<typeof PublicReportRequest>>({
      method: 'post',
      path: `${PUB}/reports`,
      operationId: 'createReport',
      summary:
        'Report a profile (anyone) or a connection or collaboration request you received (signed in; a pending one is declined). The Grovyn team reviews every report.',
      tags: ['Public'],
      auth: 'public',
      body: PublicReportRequest,
      responses: [created(PublicReportResponse, 'Received'), V, NF, RL],
      handler: async (c) => {
        const viewer = c.creator ? { userId: c.creator.userId } : null;
        c.res.status(201).json(await net().report(c.body, viewer, requestMeta(c), ipKey(c)));
      },
    }),

    // ---- discover ----
    network<undefined, z.infer<typeof DiscoverQuery>>({
      method: 'get',
      path: `${ME}/network/discover`,
      operationId: 'discoverCreators',
      summary:
        'The directory for a signed-in creator, without yourself or anyone in a block with you, with where you stand with each.',
      query: DiscoverQuery,
      responses: [ok(DiscoverPage), V, PAUSED],
      handler: async (c) => {
        await directoryOn();
        c.res.json(await dir().discover(await net().creatorIdOf(creatorUserId(c)), c.query));
      },
    }),

    // ---- connections ----
    network<undefined, z.infer<typeof ConnectionListQuery>>({
      method: 'get',
      path: `${ME}/connections`,
      operationId: 'listConnections',
      summary: 'Your connections, most recent first.',
      query: ConnectionListQuery,
      responses: [ok(ConnectionList), V],
      handler: async (c) => {
        c.res.json(await net().listConnections(creatorUserId(c), c.query));
      },
    }),
    network({
      method: 'delete',
      path: `${ME}/connections/{id}`,
      operationId: 'removeConnection',
      summary: 'Remove a connection. Either creator can.',
      responses: [noContent, NF, IT],
      handler: async (c) => {
        await net().actOnConnection(creatorUserId(c), uuidParam(c), 'REMOVE');
        c.res.status(204).end();
      },
    }),
    network<undefined, z.infer<typeof ConnectionRequestListQuery>>({
      method: 'get',
      path: `${ME}/connection-requests`,
      operationId: 'listConnectionRequests',
      summary:
        'Connection requests you received (incoming, default) or sent (outgoing); pending only unless status=all.',
      query: ConnectionRequestListQuery,
      responses: [ok(ConnectionRequestList), V],
      handler: async (c) => {
        c.res.json(await net().listConnectionRequests(creatorUserId(c), c.query));
      },
    }),
    network<z.infer<typeof ConnectionRequestCreateRequest>>({
      method: 'post',
      path: `${ME}/connection-requests`,
      operationId: 'sendConnectionRequest',
      summary:
        'Ask to connect (note up to 200 characters). If they already asked you, this accepts their request. Sending again returns the request that is open (200).',
      body: ConnectionRequestCreateRequest,
      responses: [
        created(ConnectionRequestDto),
        ok(ConnectionRequestDto, 'Already open, or their request accepted'),
        V,
        NF,
        NA,
        PF,
        RL,
        PAUSED,
      ],
      handler: async (c) => {
        const r = await net().sendConnection(creatorUserId(c), c.body);
        c.res.status(r.created ? 201 : 200).json(r.dto);
      },
    }),
    connAction('accept', 'ACCEPT', 'Accept a connection request you received.'),
    connAction('decline', 'DECLINE', 'Decline a connection request you received. They cannot ask again for 30 days.'),
    connAction('withdraw', 'WITHDRAW', 'Cancel a connection request you sent.'),

    // ---- saved ----
    network<undefined, z.infer<typeof NetworkListQuery>>({
      method: 'get',
      path: `${ME}/saved`,
      operationId: 'listSavedCreators',
      summary: 'Creators you saved, most recent first.',
      query: NetworkListQuery,
      responses: [ok(SavedCreatorList), V],
      handler: async (c) => {
        c.res.json(await net().listSaved(creatorUserId(c), c.query));
      },
    }),
    network<z.infer<typeof SavedCreateRequest>>({
      method: 'post',
      path: `${ME}/saved`,
      operationId: 'saveCreator',
      summary: 'Save a creator (only you see this). Saving again changes nothing.',
      body: SavedCreateRequest,
      responses: [ok(SavedCreatorDto), V, NF, NA],
      handler: async (c) => {
        c.res.json(await net().save(creatorUserId(c), c.body));
      },
    }),
    network({
      method: 'delete',
      path: `${ME}/saved/{id}`,
      operationId: 'unsaveCreator',
      summary: 'Remove a creator (by creator id) from your saved list.',
      responses: [noContent],
      handler: async (c) => {
        await net().unsave(creatorUserId(c), uuidParam(c));
        c.res.status(204).end();
      },
    }),

    // ---- blocks ----
    network<undefined, z.infer<typeof NetworkListQuery>>({
      method: 'get',
      path: `${ME}/blocks`,
      operationId: 'listBlocks',
      summary: 'Creators you blocked.',
      query: NetworkListQuery,
      responses: [ok(BlockList), V],
      handler: async (c) => {
        c.res.json(await net().listBlocks(creatorUserId(c), c.query));
      },
    }),
    network<z.infer<typeof BlockCreateRequest>>({
      method: 'post',
      path: `${ME}/blocks`,
      operationId: 'blockCreator',
      summary:
        'Block a creator: hides you from each other, removes the connection, ends pending requests both ways and removes saved entries both ways. They are not told.',
      body: BlockCreateRequest,
      responses: [ok(BlockDto), V, NF, NA],
      handler: async (c) => {
        c.res.json(await net().block(creatorUserId(c), c.body));
      },
    }),
    network({
      method: 'delete',
      path: `${ME}/blocks/{id}`,
      operationId: 'unblockCreator',
      summary: 'Unblock a creator (by creator id). Nothing that the block ended comes back.',
      responses: [noContent],
      handler: async (c) => {
        await net().unblock(creatorUserId(c), uuidParam(c));
        c.res.status(204).end();
      },
    }),

    // ---- collaboration requests ----
    network<undefined, z.infer<typeof CollabRequestListQuery>>({
      method: 'get',
      path: `${ME}/collab-requests`,
      operationId: 'listCollabRequests',
      summary: 'Collaboration requests you received (incoming, default) or sent (outgoing).',
      query: CollabRequestListQuery,
      responses: [ok(CollabRequestList), V],
      handler: async (c) => {
        c.res.json(await net().listCollabRequests(creatorUserId(c), c.query));
      },
    }),
    network<z.infer<typeof CollabRequestCreateRequest>>({
      method: 'post',
      path: `${ME}/collab-requests`,
      operationId: 'sendCollabRequest',
      summary: 'Ask another creator to collaborate. Sending again while one is pending returns it (200).',
      body: CollabRequestCreateRequest,
      responses: [created(CollabRequestDto), ok(CollabRequestDto, 'Already pending'), V, NF, NA, PF, RL, PAUSED],
      handler: async (c) => {
        const r = await net().sendCollabRequest(creatorUserId(c), c.body);
        c.res.status(r.created ? 201 : 200).json(r.dto);
      },
    }),
    network({
      method: 'get',
      path: `${ME}/collab-requests/{id}`,
      operationId: 'getCollabRequest',
      summary: 'One collaboration request you sent or received.',
      responses: [ok(CollabRequestDto), NF],
      handler: async (c) => {
        c.res.json(await net().getCollabRequest(creatorUserId(c), uuidParam(c)));
      },
    }),
    network<z.infer<typeof CollabRequestAcceptRequest>>({
      method: 'post',
      path: `${ME}/collab-requests/{id}/accept`,
      operationId: 'acceptCollabRequest',
      summary:
        'Accept a collaboration request you received. Connects you both; with track (default true) it also becomes a collaboration in your workspace.',
      body: CollabRequestAcceptRequest,
      responses: [ok(CollabRequestDto), V, NF, IT],
      handler: async (c) => {
        c.res.json(await net().actOnCollabRequest(creatorUserId(c), uuidParam(c), 'ACCEPT', c.body.track));
      },
    }),
    creqAction('decline', 'DECLINE', 'Decline a collaboration request you received.'),
    creqAction('withdraw', 'WITHDRAW', 'Cancel a collaboration request you sent (shown as Cancelled).'),
    network({
      method: 'post',
      path: `${ME}/collab-requests/{id}/track`,
      operationId: 'trackCollabRequest',
      summary: 'Track an accepted request as a collaboration in your own workspace (either creator, once each).',
      responses: [ok(CollabRequestDto), NF, IT],
      handler: async (c) => {
        c.res.json(await net().track(creatorUserId(c), uuidParam(c)));
      },
    }),

    // ---- admin: featured placements (Q33) ----
    route({
      method: 'get',
      path: `${ADMIN}/{id}/featured`,
      operationId: 'listFeaturedPlacements',
      summary: 'A creator’s featured placements, current and past.',
      tags: ['Admin: profiles'],
      auth: 'staff',
      permission: 'view',
      responses: [ok(FeaturedList), err(403, 'FORBIDDEN'), NF],
      handler: async (c) => {
        c.res.json(await net().listFeatured(uuidParam(c)));
      },
    }),
    route<z.infer<typeof FeaturedCreateRequest>>({
      method: 'post',
      path: `${ADMIN}/{id}/featured`,
      operationId: 'featureCreator',
      summary:
        'Feature a published creator in the directory ("Featured by the Grovyn team"), with a reason and dates. Audited.',
      tags: ['Admin: profiles'],
      auth: 'staff',
      permission: 'admin',
      body: FeaturedCreateRequest,
      responses: [created(FeaturedDto), V, err(403, 'FORBIDDEN'), NF, IT],
      handler: async (c) => {
        c.res.status(201).json(await net().feature(uuidParam(c), c.body, c.staff as StaffAuth, requestMeta(c)));
      },
    }),
    route<z.infer<typeof FeaturedEndRequest>>({
      method: 'post',
      path: `${ADMIN}/{id}/featured/end`,
      operationId: 'endFeaturedPlacement',
      summary: 'End the open featured placement, with a reason. Audited.',
      tags: ['Admin: profiles'],
      auth: 'staff',
      permission: 'admin',
      body: FeaturedEndRequest,
      responses: [ok(FeaturedDto), V, err(403, 'FORBIDDEN'), NF],
      handler: async (c) => {
        c.res.json(await net().unfeature(uuidParam(c), c.body, c.staff as StaffAuth, requestMeta(c)));
      },
    }),
  ];
}
