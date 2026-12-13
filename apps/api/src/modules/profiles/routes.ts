import { MyProfile, OnboardingResponse, ProfilePatchRequest, PublicProfile, PublishRequest, TrustSummary } from '@grovyn/contracts';
import { creatorUserId, err, requestMeta } from '../../lib/params';
import { route, type RouteSpec } from '../../lib/routes';
import type { ProfileService } from './service';

const TAGS = ['Profile'];

export function profileRoutes(s: ProfileService): RouteSpec[] {
  return [
    route({
      method: 'get',
      path: '/api/v1/me/profile',
      operationId: 'getMyProfile',
      summary: 'The signed-in creator’s profile with its publish checklist and strength.',
      tags: TAGS,
      auth: 'creator',
      responses: [{ status: 200, description: 'Profile', schema: MyProfile }, err(401, 'UNAUTHENTICATED'), err(404, 'NOT_FOUND')],
      handler: async (c) => {
        c.res.json(await s.get(creatorUserId(c)));
      },
    }),
    route({
      method: 'patch',
      path: '/api/v1/me/profile',
      operationId: 'updateMyProfile',
      summary: 'Change profile fields. Send the version you read; a stale version is a 409 with the current profile.',
      tags: TAGS,
      auth: 'creator',
      body: ProfilePatchRequest,
      responses: [
        { status: 200, description: 'Updated profile', schema: MyProfile },
        err(400, 'Validation failed'),
        err(409, 'VERSION_CONFLICT (details.current) or SLUG_TAKEN'),
        err(422, 'MEDIA_NOT_READY'),
      ],
      handler: async (c) => {
        c.res.json(await s.patch(creatorUserId(c), c.body, requestMeta(c)));
      },
    }),
    route({
      method: 'get',
      path: '/api/v1/me/profile/preview',
      operationId: 'previewMyProfile',
      summary: 'Exactly what the public profile shows (the public allowlist), whatever the status.',
      tags: TAGS,
      auth: 'creator',
      responses: [{ status: 200, description: 'Public view', schema: PublicProfile }, err(401, 'UNAUTHENTICATED')],
      handler: async (c) => {
        c.res.json(await s.preview(creatorUserId(c)));
      },
    }),
    route({
      method: 'post',
      path: '/api/v1/me/profile/publish',
      operationId: 'publishMyProfile',
      summary:
        'Agree to publish. The first time, the profile goes to the Grovyn team for review (IN_REVIEW); a profile the creator hid goes public again at once.',
      tags: TAGS,
      auth: 'creator',
      body: PublishRequest,
      responses: [
        { status: 200, description: 'Profile after the change', schema: MyProfile },
        err(400, 'Validation failed'),
        err(422, 'PROFILE_INCOMPLETE (details.missing), CONSENT_VERSION_OUTDATED or INVALID_TRANSITION'),
      ],
      handler: async (c) => {
        c.res.json(await s.publish(creatorUserId(c), c.body, requestMeta(c)));
      },
    }),
    route({
      method: 'post',
      path: '/api/v1/me/profile/unpublish',
      operationId: 'unpublishMyProfile',
      summary: 'Hide a public profile (HIDDEN_BY_CREATOR), or withdraw one that is waiting for review (back to DRAFT).',
      tags: TAGS,
      auth: 'creator',
      responses: [{ status: 200, description: 'Profile after the change', schema: MyProfile }, err(422, 'INVALID_TRANSITION')],
      handler: async (c) => {
        c.res.json(await s.unpublish(creatorUserId(c), requestMeta(c)));
      },
    }),
    route({
      method: 'get',
      path: '/api/v1/me/onboarding',
      operationId: 'getOnboarding',
      summary: 'Profile setup steps and what publishing still needs.',
      tags: TAGS,
      auth: 'creator',
      responses: [{ status: 200, description: 'Onboarding', schema: OnboardingResponse }, err(401, 'UNAUTHENTICATED')],
      handler: async (c) => {
        c.res.json(await s.onboarding(creatorUserId(c)));
      },
    }),
    route({
      method: 'get',
      path: '/api/v1/me/trust-summary',
      operationId: 'getTrustSummary',
      summary: 'What Grovyn has checked: email, profile review, and ownership of each social account.',
      tags: TAGS,
      auth: 'creator',
      responses: [{ status: 200, description: 'Trust summary', schema: TrustSummary }, err(401, 'UNAUTHENTICATED')],
      handler: async (c) => {
        c.res.json(await s.trust(creatorUserId(c)));
      },
    }),
  ];
}
