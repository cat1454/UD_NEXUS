// Hàm xử lý sự kiện Outbox NOTIFY (U12, N12, T-044): lưu thông báo trong ứng dụng, tôn trọng tùy chọn kênh
// của từng người nhận và gửi email qua mailer dùng chung. Các task khác chỉ phát sự kiện bằng
// `buildNotifyEvent` của @ud-nexus/core, không phải sửa mã ở đây.
//
// Outbox giao ít nhất một lần, nên xử lý lại cùng một sự kiện phải không tạo thêm thông báo hay thư:
// mỗi (sự kiện, người nhận, kênh) giữ đúng một dòng notifications nhờ UNIQUE (outbox_event_id, user_id, channel).
//   - IN_APP: ghi dòng với ON CONFLICT DO NOTHING.
//   - WEB_PUSH (T-085): gửi trước email, xem `push-delivery.ts`. Email là kênh dự phòng nên chỉ gửi cho người
//     chưa nhận được push trên thiết bị nào.
//   - EMAIL: dòng notifications nghĩa là SMTP đã nhận thư, nên chỉ ghi sau khi gửi xong. Việc "đang gửi"
//     do lease của sự kiện Outbox giữ: Worker dừng giữa chừng thì lease hết hạn, Worker khác nhận lại sự
//     kiện và gửi cho người chưa có dòng EMAIL. Worker dừng đúng giữa lúc SMTP nhận thư và lúc ghi dòng
//     thì thư đó được gửi lại, vì SMTP không có cách gửi đúng một lần; ưu tiên không mất thư.
import { setTimeout as delay } from "node:timers/promises";
import {
  NOTIFY_EVENT_TYPE,
  deliveryChannels,
  notifyPayloadSchema,
  type NotifyPayload,
} from "@ud-nexus/core";
import type { OutboxEventModel as OutboxEvent, PrismaClient } from "@ud-nexus/db";
import { sendNotificationEmail, type Mailer } from "@ud-nexus/mailer";

import type { Logger } from "../logger";
import { ReconciliationRequiredError, type Consumer } from "../outbox/poll";

import { deliverPush, type PushOutcome } from "./push-delivery";
import type { PushSender } from "./web-push";

// T-082 băm refs bằng HMAC. Logger cũ bỏ qua đối số thứ ba, không in ID thô.
interface NotifyLogger extends Logger {
  error(
    message: string,
    error?: unknown,
    context?: { refs: { outboxEvent: string; user?: string } },
  ): void;
}

export interface NotifyDeps {
  readonly prisma: PrismaClient;
  readonly mailer: Mailer;
  /** Bỏ trống khi máy chủ chưa đặt khóa VAPID: mọi người nhận email như trước. */
  readonly push?: PushSender;
  /** Địa chỉ gốc của web (WEB_ORIGIN), để dựng liên kết tuyệt đối trong email. */
  readonly webOrigin: string;
  readonly logger: NotifyLogger;
}

interface Recipient {
  readonly id: string;
  readonly email: string;
  readonly systemRole: string;
}

/** Đăng ký vào `outboxPoll` bằng `new Map([...])`: khóa là loại sự kiện, giá trị là hàm xử lý. */
export function notifyHandlers(deps: NotifyDeps): ReadonlyMap<string, Consumer> {
  return new Map([[NOTIFY_EVENT_TYPE, createNotifyConsumer(deps)]]);
}

export function createNotifyConsumer(deps: NotifyDeps): Consumer {
  return async (event) => {
    // ZodError là lỗi dữ liệu vĩnh viễn: Outbox đóng sự kiện FAILED thay vì thử lại.
    const payload = notifyPayloadSchema.parse(event.payload);
    const recipients = await findRecipients(deps.prisma, payload);
    if (recipients.length === 0) return;

    const channelsOf = await channelsByUser(deps.prisma, event, payload, recipients);
    const inAppIds = recipients.filter((r) => channelsOf(r).includes("IN_APP")).map((r) => r.id);
    await saveInApp(deps.prisma, event, payload, inAppIds);

    const push = await sendPush(
      deps,
      event,
      payload,
      recipients.filter((r) => channelsOf(r).includes("WEB_PUSH")).map((r) => r.id),
    );
    const emailRecipients = recipients.filter(
      (r) => channelsOf(r).includes("EMAIL") && !push.delivered.has(r.id),
    );
    const failed = await deliverEmails(deps, event, payload, emailRecipients);
    if (failed > 0) {
      // Không đưa địa chỉ email hay nội dung vào thông điệp lỗi: Outbox chỉ lưu lý do chung.
      throw new Error(`Không gửi được ${failed} email của sự kiện ${event.id}`);
    }
    // Người đã tắt email không có kênh dự phòng, nên thử lại push qua Outbox.
    const withoutFallback = [...push.unavailable].filter(
      (id) => !emailRecipients.some((r) => r.id === id),
    ).length;
    if (withoutFallback > 0) {
      throw new Error(
        `Không gửi được Web Push cho ${withoutFallback} người của sự kiện ${event.id}`,
      );
    }
  };
}

async function sendPush(
  deps: NotifyDeps,
  event: Readonly<OutboxEvent>,
  payload: NotifyPayload,
  userIds: readonly string[],
): Promise<PushOutcome> {
  if (deps.push === undefined) return { delivered: new Set(), unavailable: new Set() };
  return deliverPush(
    {
      prisma: deps.prisma,
      send: deps.push,
      onRejected: (count) =>
        deps.logger.error(`[worker] Dịch vụ push từ chối ${count} thiết bị`, undefined, {
          refs: { outboxEvent: event.id },
        }),
    },
    event,
    payload,
    userIds,
  );
}

/** Người nhận còn tồn tại và chưa bị ẩn danh hóa (email đã xóa). Người không còn thì bỏ qua. */
async function findRecipients(prisma: PrismaClient, payload: NotifyPayload): Promise<Recipient[]> {
  return prisma.user.findMany({
    where: { id: { in: payload.recipientIds }, anonymizedAt: null },
    select: { id: true, email: true, systemRole: true },
    orderBy: { id: "asc" },
  });
}

/** Kênh gửi của từng người, theo vai trò (gồm BTC CLB theo phạm vi — ADR-24) và tùy chọn đã lưu. */
async function channelsByUser(
  prisma: PrismaClient,
  event: Pick<OutboxEvent, "aggregateType" | "aggregateId">,
  payload: NotifyPayload,
  recipients: readonly Recipient[],
): Promise<(recipient: Recipient) => readonly string[]> {
  // N12: chỉ xét quyền BTC cho sự kiện của chính đơn vị đó. TEAM và FEED_CONNECTION
  // thuộc vai trò sinh viên, kể cả khi người nhận đồng thời tham gia BTC.
  const studentIds =
    payload.eventGroup === "ROLE_EVENTS" && event.aggregateType === "ORGANIZER_UNIT"
      ? recipients.filter((r) => r.systemRole === "STUDENT").map((r) => r.id)
      : [];
  const [rows, scopedOrganizers] = await Promise.all([
    prisma.notificationPreference.findMany({
      where: { eventGroup: payload.eventGroup, userId: { in: recipients.map((r) => r.id) } },
      select: { userId: true, channel: true, enabled: true },
    }),
    studentIds.length === 0
      ? Promise.resolve([])
      : prisma.organizerMember.findMany({
          where: {
            organizerUnitId: event.aggregateId,
            userId: { in: studentIds },
            revokedAt: null,
          },
          select: { userId: true },
        }),
  ]);
  const scopedRoleUserIds = new Set(scopedOrganizers.map((member) => member.userId));
  const byUser = new Map<string, { channel: string; enabled: boolean }[]>();
  for (const row of rows) byUser.set(row.userId, [...(byUser.get(row.userId) ?? []), row]);
  return ({ id, systemRole }) =>
    deliveryChannels(
      systemRole,
      payload.eventGroup,
      byUser.get(id) ?? [],
      scopedRoleUserIds.has(id),
    );
}

function notificationRow(
  event: Pick<OutboxEvent, "id">,
  payload: NotifyPayload,
  userId: string,
  channel: "IN_APP" | "EMAIL",
) {
  return {
    userId,
    outboxEventId: event.id,
    eventType: payload.type,
    channel,
    title: payload.title,
    body: payload.body ?? null,
    linkPath: payload.linkPath ?? null,
  };
}

export async function saveInApp(
  prisma: Pick<PrismaClient, "notification">,
  event: Pick<OutboxEvent, "id">,
  payload: NotifyPayload,
  userIds: readonly string[],
  createdAt?: Date,
): Promise<void> {
  if (userIds.length === 0) return;
  await prisma.notification.createMany({
    data: userIds.map((userId) => ({
      ...notificationRow(event, payload, userId, "IN_APP"),
      createdAt,
    })),
    skipDuplicates: true,
  });
}

/** Trả số người gửi lỗi. Một người lỗi không chặn những người còn lại. */
async function deliverEmails(
  deps: NotifyDeps,
  event: Readonly<OutboxEvent>,
  payload: NotifyPayload,
  recipients: readonly Recipient[],
): Promise<number> {
  const linkUrl =
    payload.linkPath === undefined ? undefined : new URL(payload.linkPath, deps.webOrigin).href;
  let failed = 0;
  let needsReconciliation = false;
  for (const recipient of recipients) {
    // Hỏi lại trước từng thư: Worker khác có thể đã gửi nếu Worker này treo quá lease.
    try {
      if (await isEmailSent(deps.prisma, event, recipient.id)) continue;
    } catch (error) {
      if (!needsReconciliation) throw error;
      // Không xác định được trạng thái thư này. Giữ yêu cầu đối soát của thư trước.
      deps.logger.error("[worker] EMAIL_STATUS_UNKNOWN", undefined, {
        refs: { outboxEvent: event.id, user: recipient.id },
      });
      continue;
    }
    try {
      await sendNotificationEmail(deps.mailer, {
        to: recipient.email,
        title: payload.title,
        body: payload.body,
        linkUrl,
      });
    } catch {
      // Lỗi SMTP có thể chứa địa chỉ người nhận trong response và rejectedErrors.
      failed++;
      deps.logger.error("[worker] Không gửi được email", undefined, {
        refs: { outboxEvent: event.id },
      });
      continue;
    }
    if (!(await recordEmailSent(deps, event, payload, recipient.id))) {
      needsReconciliation = true;
      deps.logger.error("[worker] RECONCILIATION_REQUIRED", undefined, {
        refs: { outboxEvent: event.id, user: recipient.id },
      });
    }
  }
  // Outbox thử lại cả sự kiện. Chờ xử lý hết danh sách rồi ưu tiên đối soát
  // kể cả khi SMTP từ chối thư khác, tránh gửi lại thư đã nhận nhưng thiếu dòng EMAIL.
  if (needsReconciliation) throw new ReconciliationRequiredError();
  return failed;
}

async function isEmailSent(
  prisma: PrismaClient,
  event: Readonly<OutboxEvent>,
  userId: string,
): Promise<boolean> {
  const row = await prisma.notification.findFirst({
    where: { outboxEventId: event.id, userId, channel: "EMAIL" },
    select: { id: true },
  });
  return row !== null;
}

/** Chỉ thử lại thao tác ghi có khóa UNIQUE. Không gửi lại thư SMTP đã nhận. */
async function recordEmailSent(
  deps: NotifyDeps,
  event: Readonly<OutboxEvent>,
  payload: NotifyPayload,
  userId: string,
): Promise<boolean> {
  const row = notificationRow(event, payload, userId, "EMAIL");
  for (const waitMs of [0, 100, 300]) {
    if (waitMs) await delay(waitMs);
    try {
      await deps.prisma.notification.createMany({ data: [row], skipDuplicates: true });
      return true;
    } catch {
      // Không ghi lỗi gốc vì có thể chứa nội dung thư.
    }
  }
  return false;
}
