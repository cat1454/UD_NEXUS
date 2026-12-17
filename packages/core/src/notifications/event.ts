// Hợp đồng phát thông báo qua Outbox (U12, QT10, T-044). Mọi tính năng cần thông báo (T-051, T-061,
// T-072, lời mời BTC của T-025...) ghi một sự kiện NOTIFY cùng giao dịch nghiệp vụ bằng
// `enqueueEvent(tx, buildNotifyEvent(...))`; Worker lo lưu thông báo, chọn kênh và gửi email.
import { z } from "zod";

import { sanitizeReturnTo } from "../api/return-to";

import { NOTIFICATION_EVENT_GROUPS } from "./channels";

export const NOTIFY_EVENT_TYPE = "NOTIFY";

const TYPE_MAX_LENGTH = 40; // notifications.event_type VARCHAR(40)
const TITLE_MAX_LENGTH = 150; // notifications.title VARCHAR(150)
const BODY_MAX_LENGTH = 2_000;
const LINK_MAX_LENGTH = 255; // notifications.link_path VARCHAR(255)
/** Một sự kiện phục vụ tối đa chừng này người nhận; nguồn có nhiều người hơn thì chia thành nhiều sự kiện. */
export const NOTIFY_MAX_RECIPIENTS = 1_000;
const IDEMPOTENCY_KEY_MAX_LENGTH = 100; // outbox_events.idempotency_key VARCHAR(100)
const IDEMPOTENCY_PREFIX = "notify:";
const AGGREGATE_TYPE_MAX_LENGTH = 30; // outbox_events.aggregate_type VARCHAR(30)

// Tiêu đề là dòng đơn: xuống dòng sẽ lọt vào tiêu đề email.
const singleLine = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine((value) => !/[\r\n]/.test(value), "Không được xuống dòng.");

export const notifyPayloadSchema = z.strictObject({
  /** Loại thông báo, lưu vào notifications.event_type, ví dụ `DROP_REMINDER_15M`. */
  type: z
    .string()
    .max(TYPE_MAX_LENGTH)
    .regex(/^[A-Z][A-Z0-9_]*$/, "Chỉ dùng chữ in hoa, số và dấu gạch dưới."),
  /** Nhóm sự kiện quyết định kênh nhận theo tùy chọn của người dùng. */
  eventGroup: z.enum(NOTIFICATION_EVENT_GROUPS),
  recipientIds: z
    .array(z.uuid())
    .min(1)
    .max(NOTIFY_MAX_RECIPIENTS)
    .refine((ids) => new Set(ids).size === ids.length, "Người nhận bị lặp."),
  title: singleLine(TITLE_MAX_LENGTH),
  /** Gửi nguyên văn qua email, không đưa mã OTP, token hay dữ liệu nhạy cảm vào. */
  body: z.string().trim().min(1).max(BODY_MAX_LENGTH).optional(),
  /** Đường dẫn nội bộ trong ứng dụng (bắt đầu bằng `/`); email nối với WEB_ORIGIN. */
  linkPath: z
    .string()
    .max(LINK_MAX_LENGTH)
    .refine((value) => sanitizeReturnTo(value) === value, "Phải là đường dẫn nội bộ hợp lệ.")
    .optional(),
});

export type NotifyPayload = z.output<typeof notifyPayloadSchema>;

export interface NotifyEventInput extends NotifyPayload {
  /** Đối tượng nghiệp vụ phát sinh thông báo, ví dụ `DROP_SESSION`, `ROUND`, `TEAM`. */
  readonly aggregateType: string;
  readonly aggregateId: string;
  /**
   * Khóa chống phát trùng, ổn định theo sự kiện nghiệp vụ (ví dụ `drop-15m:{sessionId}`). Cùng khóa thì
   * chỉ có một sự kiện Outbox, dù giao dịch nghiệp vụ chạy lại.
   */
  readonly dedupeKey: string;
}

/** Hình dạng khớp `NewEvent` của @ud-nexus/db để truyền thẳng vào `enqueueEvent`. */
export interface NotifyOutboxEvent {
  readonly aggregateType: string;
  readonly aggregateId: string;
  readonly eventType: typeof NOTIFY_EVENT_TYPE;
  readonly payload: NotifyPayload;
  readonly idempotencyKey: string;
}

/**
 * Dựng sự kiện Outbox loại NOTIFY và kiểm dữ liệu ngay lúc phát, để lỗi lộ ở nơi gọi thay vì làm
 * sự kiện FAILED trong Worker. Ném `ZodError` khi dữ liệu sai.
 */
export function buildNotifyEvent(input: NotifyEventInput): NotifyOutboxEvent {
  const { aggregateType, aggregateId, dedupeKey, ...rest } = input;
  const payload = notifyPayloadSchema.parse(rest);
  const identity = z
    .strictObject({
      aggregateType: z.string().min(1).max(AGGREGATE_TYPE_MAX_LENGTH),
      aggregateId: z.uuid(),
      idempotencyKey: z
        .string()
        .min(1)
        .max(IDEMPOTENCY_KEY_MAX_LENGTH - IDEMPOTENCY_PREFIX.length),
    })
    .parse({ aggregateType, aggregateId, idempotencyKey: dedupeKey });
  return {
    aggregateType: identity.aggregateType,
    aggregateId: identity.aggregateId,
    eventType: NOTIFY_EVENT_TYPE,
    payload,
    idempotencyKey: `${IDEMPOTENCY_PREFIX}${identity.idempotencyKey}`,
  };
}
