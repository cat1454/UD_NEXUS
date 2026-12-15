// Hàm xử lý sự kiện Outbox NOTIFY (U12, N12, T-044): lưu thông báo trong ứng dụng, tôn trọng tùy chọn kênh
// của từng người nhận và gửi email qua mailer dùng chung. Các task khác chỉ phát sự kiện bằng
// `buildNotifyEvent` của @ud-nexus/core, không phải sửa mã ở đây.
//
// Outbox giao ít nhất một lần, nên xử lý lại cùng một sự kiện phải không tạo thêm thông báo hay thư:
// mỗi (sự kiện, người nhận, kênh) giữ đúng một dòng notifications nhờ UNIQUE (outbox_event_id, user_id, channel).
//   - IN_APP: ghi dòng với ON CONFLICT DO NOTHING.
//   - EMAIL: dòng notifications nghĩa là SMTP đã nhận thư, nên chỉ ghi sau khi gửi xong. Việc "đang gửi"
//     do lease của sự kiện Outbox giữ: Worker dừng giữa chừng thì lease hết hạn, Worker khác nhận lại sự
//     kiện và gửi cho người chưa có dòng EMAIL. Worker dừng đúng giữa lúc SMTP nhận thư và lúc ghi dòng
//     thì thư đó được gửi lại, vì SMTP không có cách gửi đúng một lần; ưu tiên không mất thư.
import {
  NOTIFY_EVENT_TYPE,
  deliveryChannels,
  notifyPayloadSchema,
  type NotifyPayload,
} from "@ud-nexus/core";
import type { OutboxEventModel as OutboxEvent, PrismaClient } from "@ud-nexus/db";
import { sendNotificationEmail, type Mailer } from "@ud-nexus/mailer";

import type { Logger } from "../logger";
import type { Consumer } from "../outbox/poll";

export interface NotifyDeps {
  readonly prisma: PrismaClient;
  readonly mailer: Mailer;
  /** Địa chỉ gốc của web (WEB_ORIGIN), để dựng liên kết tuyệt đối trong email. */
  readonly webOrigin: string;
  readonly logger: Logger;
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

    const channelsOf = await channelsByUser(deps.prisma, payload, recipients);
    const inAppIds = recipients.filter((r) => channelsOf(r).includes("IN_APP")).map((r) => r.id);
    await saveInApp(deps.prisma, event, payload, inAppIds);

    const emailRecipients = recipients.filter((r) => channelsOf(r).includes("EMAIL"));
    const failed = await deliverEmails(deps, event, payload, emailRecipients);
    if (failed > 0) {
      // Không đưa địa chỉ email hay nội dung vào thông điệp lỗi: Outbox chỉ lưu lý do chung.
      throw new Error(`Không gửi được ${failed} email của sự kiện ${event.id}`);
    }
  };
}

/** Người nhận còn tồn tại và chưa bị ẩn danh hóa (email đã xóa). Người không còn thì bỏ qua. */
async function findRecipients(prisma: PrismaClient, payload: NotifyPayload): Promise<Recipient[]> {
  return prisma.user.findMany({
    where: { id: { in: payload.recipientIds }, anonymizedAt: null },
    select: { id: true, email: true, systemRole: true },
    orderBy: { id: "asc" },
  });
}

/** Kênh gửi của từng người, theo vai trò và tùy chọn đã lưu cho nhóm sự kiện. */
async function channelsByUser(
  prisma: PrismaClient,
  payload: NotifyPayload,
  recipients: readonly Recipient[],
): Promise<(recipient: Recipient) => readonly string[]> {
  const rows = await prisma.notificationPreference.findMany({
    where: { eventGroup: payload.eventGroup, userId: { in: recipients.map((r) => r.id) } },
    select: { userId: true, channel: true, enabled: true },
  });
  const byUser = new Map<string, { channel: string; enabled: boolean }[]>();
  for (const row of rows) byUser.set(row.userId, [...(byUser.get(row.userId) ?? []), row]);
  return ({ id, systemRole }) =>
    deliveryChannels(systemRole, payload.eventGroup, byUser.get(id) ?? []);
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

async function saveInApp(
  prisma: PrismaClient,
  event: Readonly<OutboxEvent>,
  payload: NotifyPayload,
  userIds: readonly string[],
): Promise<void> {
  if (userIds.length === 0) return;
  await prisma.notification.createMany({
    data: userIds.map((userId) => notificationRow(event, payload, userId, "IN_APP")),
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
  for (const recipient of recipients) {
    // Hỏi lại trước từng thư: Worker khác có thể đã gửi nếu Worker này treo quá lease.
    if (await isEmailSent(deps.prisma, event, recipient.id)) continue;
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
      deps.logger.error(
        `[worker] Không gửi được email của sự kiện ${event.id} tới người dùng ${recipient.id}`,
      );
      continue;
    }
    await recordEmailSent(deps, event, payload, recipient.id);
  }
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

/** Thư đã đi nên lỗi ở bước này chỉ ghi log; ném lỗi sẽ làm Outbox gửi lại thư. */
async function recordEmailSent(
  deps: NotifyDeps,
  event: Readonly<OutboxEvent>,
  payload: NotifyPayload,
  userId: string,
): Promise<void> {
  try {
    await deps.prisma.notification.createMany({
      data: [notificationRow(event, payload, userId, "EMAIL")],
      skipDuplicates: true,
    });
  } catch (error) {
    // Lỗi của Prisma có thể kèm nội dung thông báo nên chỉ ghi tên lỗi.
    const reason = error instanceof Error ? error.name : "lỗi không rõ";
    deps.logger.error(
      `[worker] Đã gửi email của sự kiện ${event.id} tới người dùng ${userId} nhưng không ghi lại được (${reason})`,
    );
  }
}
