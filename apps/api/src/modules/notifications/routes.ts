import {
  NotificationDto,
  NotificationListQuery,
  NotificationPage,
  NotificationPreferences,
  NotificationPreferencesPut,
  ReadAllResponse,
  UnreadCount,
} from '@grovyn/contracts';
import type { z } from 'zod';
import { creatorUserId, err, uuidParam } from '../../lib/params';
import { route, type RouteSpec } from '../../lib/routes';
import type { NotificationService } from './service';

// Notifications (BUILD_SPEC §8 Notifications; WS Notifications and Settings › Notifications).

const ME = '/api/v1/me';
const tagged = <B = undefined, Q = undefined>(s: Omit<Parameters<typeof route<B, Q>>[0], 'tags' | 'auth'>): RouteSpec =>
  route<B, Q>({
    ...s,
    tags: ['Notifications'],
    auth: 'creator',
    responses: [...s.responses, err(401, 'UNAUTHENTICATED')],
  });

export function notificationRoutes(s: NotificationService): RouteSpec[] {
  return [
    tagged<undefined, z.infer<typeof NotificationListQuery>>({
      method: 'get',
      path: `${ME}/notifications`,
      operationId: 'listNotifications',
      summary: 'Your notifications, newest first (filter all or unread).',
      query: NotificationListQuery,
      responses: [{ status: 200, description: 'Page', schema: NotificationPage }, err(400, 'Validation failed')],
      handler: async (c) => {
        c.res.json(await s.list(creatorUserId(c), c.query));
      },
    }),
    tagged({
      method: 'get',
      path: `${ME}/notifications/unread-count`,
      operationId: 'getUnreadNotificationCount',
      summary: 'Unread notifications (the bell dot and the sidebar badge).',
      responses: [{ status: 200, description: 'Count', schema: UnreadCount }],
      handler: async (c) => {
        c.res.json(await s.unreadCount(creatorUserId(c)));
      },
    }),
    tagged({
      method: 'post',
      path: `${ME}/notifications/{id}/read`,
      operationId: 'markNotificationRead',
      summary: 'Mark one notification as read.',
      responses: [{ status: 200, description: 'Notification', schema: NotificationDto }, err(404, 'NOT_FOUND')],
      handler: async (c) => {
        c.res.json(await s.markRead(creatorUserId(c), uuidParam(c)));
      },
    }),
    tagged({
      method: 'post',
      path: `${ME}/notifications/read-all`,
      operationId: 'markAllNotificationsRead',
      summary: 'Mark all as read.',
      responses: [{ status: 200, description: 'How many were marked', schema: ReadAllResponse }],
      handler: async (c) => {
        c.res.json(await s.readAll(creatorUserId(c)));
      },
    }),
    tagged({
      method: 'get',
      path: `${ME}/notification-preferences`,
      operationId: 'getNotificationPreferences',
      summary: 'In the app and email, per type (all on by default).',
      responses: [{ status: 200, description: 'Preferences', schema: NotificationPreferences }],
      handler: async (c) => {
        c.res.json(await s.preferences(creatorUserId(c)));
      },
    }),
    tagged<z.infer<typeof NotificationPreferencesPut>>({
      method: 'put',
      path: `${ME}/notification-preferences`,
      operationId: 'putNotificationPreferences',
      summary: 'Set preferences for one or more types; types not sent keep their setting.',
      body: NotificationPreferencesPut,
      responses: [
        { status: 200, description: 'Preferences', schema: NotificationPreferences },
        err(400, 'Validation failed'),
      ],
      handler: async (c) => {
        c.res.json(await s.putPreferences(creatorUserId(c), c.body));
      },
    }),
  ];
}
