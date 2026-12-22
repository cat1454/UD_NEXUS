// Bộ xử lý API-73, API-74, API-75 (U12, N12, T-044). Người dùng chỉ đọc và ghi dữ liệu của chính mình.
import {
  ALWAYS_ON_CHANNEL,
  ApiError,
  NOTIFICATION_CHANNELS,
  NOTIFICATION_EVENT_GROUPS,
  pageMeta,
  resolveEnabledChannels,
  toSkipTake,
  visibleEventGroups,
  type NotificationEventGroup,
} from "@ud-nexus/core";
import { findAccessGrants, type PrismaClient } from "@ud-nexus/db";

import type { ApiHandler } from "@/lib/api/route";
import { requireSession } from "@/lib/auth/guard";

import type {
  getNotificationPreferencesEndpoint,
  listNotificationsEndpoint,
  markNotificationsReadEndpoint,
  updateNotificationPreferencesEndpoint,
} from "./endpoints";

export interface NotificationDeps {
  readonly prisma: () => PrismaClient;
  readonly now: () => Date;
}

/** Trung tâm thông báo chỉ hiển thị kênh trong ứng dụng; các dòng kênh khác là lịch sử gửi. */
const IN_APP = "IN_APP";

export function createListNotificationsHandler(
  deps: NotificationDeps,
): ApiHandler<typeof listNotificationsEndpoint> {
  return async ({ query, request }) => {
    const prisma = deps.prisma();
    const auth = await requireSession(prisma, request, deps.now());
    const unread = { userId: auth.userId, channel: IN_APP, readAt: null };
    const isUnreadOnly = query.unreadOnly === true;
    const where = isUnreadOnly ? unread : { userId: auth.userId, channel: IN_APP };

    const [rows, unreadCount, total] = isUnreadOnly
      ? await Promise.all([
          prisma.notification.findMany({
            where,
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            ...toSkipTake(query),
          }),
          prisma.notification.count({ where: unread }),
        ]).then(([found, count]) => [found, count, count] as const)
      : await Promise.all([
          prisma.notification.findMany({
            where,
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            ...toSkipTake(query),
          }),
          prisma.notification.count({ where: unread }),
          prisma.notification.count({ where }),
        ]);

    return Response.json({
      data: rows.map((row) => ({
        id: row.id,
        type: row.eventType,
        title: row.title,
        body: row.body,
        link: row.linkPath,
        readAt: row.readAt?.toISOString() ?? null,
        createdAt: row.createdAt.toISOString(),
      })),
      meta: pageMeta(query, total),
      unreadCount,
    });
  };
}

export function createMarkNotificationsReadHandler(
  deps: NotificationDeps,
): ApiHandler<typeof markNotificationsReadEndpoint> {
  return async ({ body, request }) => {
    const prisma = deps.prisma();
    const now = deps.now();
    const auth = await requireSession(prisma, request, now);

    // Điều kiện userId nằm trong câu lệnh: mã của người khác không bị chạm tới và không lộ là có tồn tại.
    await prisma.notification.updateMany({
      where: {
        userId: auth.userId,
        channel: IN_APP,
        readAt: null,
        ...(body.ids === undefined ? {} : { id: { in: body.ids } }),
      },
      data: { readAt: now },
    });
    return new Response(null, { status: 204 });
  };
}

interface SavedPreference {
  readonly eventGroup: string;
  readonly channel: string;
  readonly enabled: boolean;
}

function toPreferencesBody(
  groups: readonly NotificationEventGroup[],
  saved: readonly SavedPreference[],
) {
  return {
    preferences: groups.map((eventGroup) => ({
      eventGroup,
      channels: [...resolveEnabledChannels(saved.filter((row) => row.eventGroup === eventGroup))],
    })),
  };
}

/** Sinh viên có vai trò theo phạm vi (BTC đơn vị chưa thu hồi, Giám khảo, Cố vấn — ADR-24). */
async function hasScopedNotificationRole(
  prisma: PrismaClient,
  userId: string,
  systemRole: string,
): Promise<boolean> {
  if (systemRole !== "STUDENT") return false;
  const grants = await findAccessGrants(prisma, userId);
  return (
    grants.organizerUnits.length > 0 ||
    grants.competitionOrganizers.length > 0 ||
    grants.judgeCompetitionIds.length > 0 ||
    grants.mentorCompetitionIds.length > 0
  );
}

export function createGetNotificationPreferencesHandler(
  deps: NotificationDeps,
): ApiHandler<typeof getNotificationPreferencesEndpoint> {
  return async ({ request }) => {
    const prisma = deps.prisma();
    const auth = await requireSession(prisma, request, deps.now());
    const [saved, hasScopedRole] = await Promise.all([
      prisma.notificationPreference.findMany({
        where: { userId: auth.userId },
        select: { eventGroup: true, channel: true, enabled: true },
      }),
      hasScopedNotificationRole(prisma, auth.userId, auth.user.systemRole),
    ]);
    return Response.json(
      toPreferencesBody(visibleEventGroups(auth.user.systemRole, hasScopedRole), saved),
    );
  };
}

export function createUpdateNotificationPreferencesHandler(
  deps: NotificationDeps,
): ApiHandler<typeof updateNotificationPreferencesEndpoint> {
  return async ({ body, request }) => {
    const prisma = deps.prisma();
    const now = deps.now();
    const auth = await requireSession(prisma, request, now);
    const hasScopedRole = await hasScopedNotificationRole(
      prisma,
      auth.userId,
      auth.user.systemRole,
    );
    const visible = visibleEventGroups(auth.user.systemRole, hasScopedRole);

    const hidden = body.preferences.filter((item) => !visible.includes(item.eventGroup));
    if (hidden.length > 0) {
      throw new ApiError("VALIDATION_ERROR", {
        details: {
          fields: body.preferences.flatMap((item, index) =>
            visible.includes(item.eventGroup)
              ? []
              : [
                  {
                    location: "body",
                    field: `preferences.${index}.eventGroup`,
                    message: "Nhóm sự kiện này không dành cho vai trò của bạn.",
                  },
                ],
          ),
        },
      });
    }

    // Sắp xếp theo thứ tự cố định của (eventGroup, channel) để tránh deadlock 40P01 khi 2 PUT song song.
    const sortedPreferences = [...body.preferences].sort(
      (a, b) =>
        NOTIFICATION_EVENT_GROUPS.indexOf(a.eventGroup) -
        NOTIFICATION_EVENT_GROUPS.indexOf(b.eventGroup),
    );
    // Ghi đủ bốn kênh cho mỗi nhóm, nên GET sau đó không phải suy từ mặc định cho nhóm đã lưu.
    const written = sortedPreferences.flatMap((item) =>
      NOTIFICATION_CHANNELS.map((channel) => ({
        userId: auth.userId,
        eventGroup: item.eventGroup,
        channel,
        enabled: channel === ALWAYS_ON_CHANNEL || item.channels.includes(channel),
      })),
    );
    await prisma.$transaction(
      written.map((row) =>
        prisma.notificationPreference.upsert({
          where: {
            userId_eventGroup_channel: {
              userId: row.userId,
              eventGroup: row.eventGroup,
              channel: row.channel,
            },
          },
          create: row,
          update: { enabled: row.enabled, updatedAt: now },
        }),
      ),
    );

    const saved = await prisma.notificationPreference.findMany({
      where: { userId: auth.userId },
      select: { eventGroup: true, channel: true, enabled: true },
    });
    return Response.json(toPreferencesBody(visible, saved));
  };
}
