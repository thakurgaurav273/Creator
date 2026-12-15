import {
  ConsentAcceptRequest,
  ConsentList,
  FeatureInterestDto,
  FeatureInterestList,
  FeatureInterestRequest,
  FeedbackRequest,
  FeedbackResponse,
  MeFeatureFlags,
  MeSearchQuery,
  MeSearchResults,
  NavCounts,
  SessionList,
  SettingsDto,
  SettingsPatch,
} from '@grovyn/contracts';
import type { z } from 'zod';
import { creatorUserId, err, noContent, requestMeta, uuidParam } from '../../lib/params';
import { route, type CreatorAuth, type RouteSpec } from '../../lib/routes';
import type { AccountService } from './service';

// Settings › Account, devices, consents, feedback, notify me, flags, sidebar counts and search (ADR-017).

const ME = '/api/v1/me';
const V = err(400, 'Validation failed');
const ok = (schema: z.ZodType, description = 'OK') => ({ status: 200, description, schema });
const tagged =
  (tag: string) =>
  <B = undefined, Q = undefined>(s: Omit<Parameters<typeof route<B, Q>>[0], 'tags' | 'auth'>): RouteSpec =>
    route<B, Q>({ ...s, tags: [tag], auth: 'creator', responses: [...s.responses, err(401, 'UNAUTHENTICATED')] });
const settingsR = tagged('Settings');
const workspace = tagged('Workspace');

export function accountRoutes(s: AccountService): RouteSpec[] {
  return [
    settingsR({
      method: 'get',
      path: `${ME}/settings`,
      operationId: 'getSettings',
      summary: 'Account settings: email, phone, time zone, currency, follow-up and invoicing defaults.',
      responses: [ok(SettingsDto)],
      handler: async (c) => {
        c.res.json(await s.settings(creatorUserId(c)));
      },
    }),
    settingsR<z.infer<typeof SettingsPatch>>({
      method: 'patch',
      path: `${ME}/settings`,
      operationId: 'updateSettings',
      summary:
        'Change time zone, phone and the default follow-up days. Profile fields are on PATCH /me/profile; invoicing on PUT /me/payment-details.',
      body: SettingsPatch,
      responses: [ok(SettingsDto), V],
      handler: async (c) => {
        c.res.json(await s.patchSettings(creatorUserId(c), c.body, requestMeta(c)));
      },
    }),
    settingsR({
      method: 'get',
      path: `${ME}/sessions`,
      operationId: 'listSessions',
      summary: 'Devices signed in to this account.',
      responses: [ok(SessionList)],
      handler: async (c) => {
        c.res.json(await s.sessions(c.creator as CreatorAuth));
      },
    }),
    settingsR({
      method: 'delete',
      path: `${ME}/sessions/{id}`,
      operationId: 'revokeSession',
      summary: 'Sign one device out (this one too, if you choose it).',
      responses: [noContent, err(404, 'NOT_FOUND')],
      handler: async (c) => {
        await s.revokeSession(c.creator as CreatorAuth, uuidParam(c), requestMeta(c));
        c.res.status(204).end();
      },
    }),
    settingsR({
      method: 'get',
      path: `${ME}/consents`,
      operationId: 'listConsents',
      summary: 'Consents you gave, and whether you accepted the current privacy policy.',
      responses: [ok(ConsentList)],
      handler: async (c) => {
        c.res.json(await s.consents(creatorUserId(c)));
      },
    }),
    settingsR<z.infer<typeof ConsentAcceptRequest>>({
      method: 'post',
      path: `${ME}/consents`,
      operationId: 'acceptPrivacyPolicy',
      summary: 'Accept the current privacy policy version (D10).',
      body: ConsentAcceptRequest,
      responses: [ok(ConsentList), V, err(422, 'CONSENT_VERSION_OUTDATED')],
      handler: async (c) => {
        c.res.json(await s.acceptPolicy(creatorUserId(c), c.body.policyVersion, requestMeta(c)));
      },
    }),
    workspace<z.infer<typeof FeedbackRequest>>({
      method: 'post',
      path: `${ME}/feedback`,
      operationId: 'sendFeedback',
      summary: 'Send feedback to the Grovyn team, with the page you were on.',
      body: FeedbackRequest,
      responses: [{ status: 201, description: 'Stored', schema: FeedbackResponse }, V, err(429, 'RATE_LIMITED')],
      handler: async (c) => {
        c.res.status(201).json(await s.feedback(creatorUserId(c), c.body));
      },
    }),
    workspace({
      method: 'get',
      path: `${ME}/feature-interest`,
      operationId: 'listFeatureInterest',
      summary: 'Features you asked to hear about ("Notify me") and your automations survey answers.',
      responses: [ok(FeatureInterestList)],
      handler: async (c) => {
        c.res.json(await s.interest(creatorUserId(c)));
      },
    }),
    workspace<z.infer<typeof FeatureInterestRequest>>({
      method: 'post',
      path: `${ME}/feature-interest`,
      operationId: 'putFeatureInterest',
      summary:
        '"Notify me when it opens" (and the automations survey). One answer per feature; sending again updates it.',
      body: FeatureInterestRequest,
      responses: [ok(FeatureInterestDto), V],
      handler: async (c) => {
        c.res.json(await s.putInterest(creatorUserId(c), c.body));
      },
    }),
    workspace({
      method: 'get',
      path: `${ME}/feature-flags`,
      operationId: 'getMyFeatureFlags',
      summary: 'Which features and switches are on for you (e.g. opportunities).',
      responses: [ok(MeFeatureFlags)],
      handler: async (c) => {
        c.res.json(await s.flags(creatorUserId(c)));
      },
    }),
    workspace({
      method: 'get',
      path: `${ME}/nav-counts`,
      operationId: 'getNavCounts',
      summary: 'Sidebar and bell counts: tasks due, new enquiries, incoming requests, unread notifications.',
      responses: [ok(NavCounts)],
      handler: async (c) => {
        c.res.json(await s.navCounts(c.creator as CreatorAuth));
      },
    }),
    workspace<undefined, z.infer<typeof MeSearchQuery>>({
      method: 'get',
      path: `${ME}/search`,
      operationId: 'searchWorkspace',
      summary:
        'Top-bar search over your new enquiries, creators (not blocked), brands, deals, collaborations, content and invoices. At most 8.',
      query: MeSearchQuery,
      responses: [ok(MeSearchResults), V],
      handler: async (c) => {
        c.res.json(await s.search(c.creator as CreatorAuth, c.query.q));
      },
    }),
  ];
}
