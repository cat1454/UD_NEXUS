// Gửi Web Push cho người nhận của một sự kiện NOTIFY (N12, T-085). Email là kênh dự phòng: ai đã nhận
// được trên ít nhất một thiết bị thì không cần email nữa; phần còn lại do `notify.ts` gửi email.
import { buildPushMessage, type NotifyPayload, type PushMessage } from "@ud-nexus/core";
import type { OutboxEventModel as OutboxEvent, PrismaClient } from "@ud-nexus/db";

import type { PushResult, PushSender, PushTarget } from "./web-push";

/** Số người gửi cùng lúc; mỗi người có tối đa vài thiết bị. */
const USERS_PER_BATCH = 20;

interface Device extends PushTarget {
  readonly id: string;
  readonly userId: string;
}

export interface PushDeliveryDeps {
  readonly prisma: PrismaClient;
  readonly send: PushSender;
  /** Báo số thiết bị bị từ chối hẳn, thường do khóa VAPID sai. Không kèm endpoint. */
  readonly onRejected: (count: number) => void;
}

export interface PushOutcome {
  /** Đã nhận qua Web Push, kể cả ở lần xử lý trước. */
  readonly delivered: ReadonlySet<string>;
  /** Chưa thiết bị nào nhận được vì lỗi tạm thời. */
  readonly unavailable: ReadonlySet<string>;
}

export async function deliverPush(
  deps: PushDeliveryDeps,
  event: Pick<OutboxEvent, "id">,
  payload: NotifyPayload,
  userIds: readonly string[],
): Promise<PushOutcome> {
  const delivered = new Set<string>();
  const unavailable = new Set<string>();
  if (userIds.length === 0) return { delivered, unavailable };

  const previous = await deps.prisma.notification.findMany({
    where: {
      outboxEventId: event.id,
      userId: { in: [...userIds] },
      channel: { in: ["WEB_PUSH", "EMAIL"] },
    },
    select: { userId: true, channel: true },
  });
  for (const row of previous) if (row.channel === "WEB_PUSH") delivered.add(row.userId);
  // Lần xử lý trước đã gửi email dự phòng thì không gửi push nữa, tránh báo hai lần.
  const handled = new Set(previous.map((row) => row.userId));
  const devices = await findDevices(
    deps.prisma,
    userIds.filter((id) => !handled.has(id)),
  );
  const message = buildPushMessage({ eventId: event.id, ...payload });

  const pending = [...devices.entries()];
  for (let start = 0; start < pending.length; start += USERS_PER_BATCH) {
    await Promise.all(
      pending.slice(start, start + USERS_PER_BATCH).map(async ([userId, targets]) => {
        const results = await sendToDevices(deps, message, targets);
        if (results.includes("SENT")) {
          delivered.add(userId);
          await recordPushSent(deps.prisma, event, payload, userId);
        } else if (results.includes("UNAVAILABLE")) {
          unavailable.add(userId);
        }
      }),
    );
  }
  return { delivered, unavailable };
}

async function findDevices(
  prisma: PrismaClient,
  userIds: readonly string[],
): Promise<Map<string, Device[]>> {
  const rows = await prisma.pushSubscription.findMany({
    where: { userId: { in: [...userIds] } },
    select: { id: true, userId: true, endpoint: true, p256dh: true, authSecret: true },
    orderBy: { id: "asc" },
  });
  const byUser = new Map<string, Device[]>();
  for (const row of rows) byUser.set(row.userId, [...(byUser.get(row.userId) ?? []), row]);
  return byUser;
}

async function sendToDevices(
  deps: PushDeliveryDeps,
  message: PushMessage,
  devices: readonly Device[],
): Promise<readonly PushResult[]> {
  const results = await Promise.all(devices.map((device) => deps.send(device, message)));
  const gone = devices.filter((_, index) => results[index] === "GONE");
  // So cả khóa: trình duyệt có thể vừa đăng ký lại cùng endpoint trong lúc gửi.
  await Promise.all(
    gone.map(({ id, p256dh, authSecret }) =>
      deps.prisma.pushSubscription.deleteMany({ where: { id, p256dh, authSecret } }),
    ),
  );
  const rejected = results.filter((result) => result === "REJECTED").length;
  if (rejected > 0) deps.onRejected(rejected);
  return results;
}

/**
 * Ghi sau khi dịch vụ push đã nhận. Ghi lỗi thì Outbox xử lý lại cả sự kiện; push gửi lại mang cùng `tag`
 * nên thay thông báo cũ trên thiết bị thay vì hiện thêm.
 */
async function recordPushSent(
  prisma: PrismaClient,
  event: Pick<OutboxEvent, "id">,
  payload: NotifyPayload,
  userId: string,
): Promise<void> {
  await prisma.notification.createMany({
    data: [
      {
        userId,
        outboxEventId: event.id,
        eventType: payload.type,
        channel: "WEB_PUSH",
        title: payload.title,
        body: payload.body ?? null,
        linkPath: payload.linkPath ?? null,
      },
    ],
    skipDuplicates: true,
  });
}
