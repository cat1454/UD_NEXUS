// Hợp đồng Web Push dùng chung cho Web (API-76) và Worker (N12, T-085).
import { z } from "zod";

/** Số thiết bị nhận Web Push của một người; đăng ký thêm thì bỏ thiết bị lâu không cập nhật nhất. */
export const MAX_PUSH_SUBSCRIPTIONS_PER_USER = 5;

const PUSH_ENDPOINT_MAX_LENGTH = 2_048;

/**
 * Máy chủ push của các trình duyệt. `endpoint` do người dùng gửi lên và Worker sẽ POST tới đó, nên chỉ
 * nhận đúng các máy chủ này để không bị lợi dụng gọi vào mạng nội bộ (SSRF).
 */
const PUSH_SERVICE_HOSTS: readonly string[] = ["fcm.googleapis.com"];
const PUSH_SERVICE_HOST_SUFFIXES: readonly string[] = [
  ".push.services.mozilla.com",
  ".notify.windows.com",
  ".push.apple.com",
];

export function isPushServiceEndpoint(value: string): boolean {
  if (!URL.canParse(value)) return false;
  const url = new URL(value);
  return (
    url.protocol === "https:" &&
    url.port === "" &&
    url.username === "" &&
    url.password === "" &&
    (PUSH_SERVICE_HOSTS.includes(url.hostname) ||
      PUSH_SERVICE_HOST_SUFFIXES.some((suffix) => url.hostname.endsWith(suffix)))
  );
}

export const pushEndpointSchema = z
  .string()
  .max(PUSH_ENDPOINT_MAX_LENGTH)
  .refine(isPushServiceEndpoint, "Không phải địa chỉ Web Push của trình duyệt được hỗ trợ.");

/** Khóa theo `PushSubscription.toJSON()`: base64url không đệm. */
export const pushKeysSchema = z.strictObject({
  // Điểm P-256 không nén: 65 byte, byte đầu 0x04 nên ký tự đầu luôn là "B".
  p256dh: z.string().regex(/^B[A-Za-z0-9_-]{86}$/, "Khóa p256dh không hợp lệ."),
  // 16 byte.
  auth: z.string().regex(/^[A-Za-z0-9_-]{22}$/, "Khóa auth không hợp lệ."),
});

/** Nội dung (đã mã hóa trên đường truyền) mà service worker nhận được trong sự kiện `push`. */
export interface PushMessage {
  readonly title: string;
  readonly body: string | null;
  /** Đường dẫn nội bộ để mở khi chạm vào thông báo. */
  readonly linkPath: string | null;
  /** Mã sự kiện: gửi lại cùng sự kiện thì thay thông báo cũ thay vì hiện thêm. */
  readonly tag: string;
}

/** Dịch vụ push chỉ nhận gói tối đa 4096 byte, nên phần nội dung dài được cắt; bản đủ nằm trong ứng dụng. */
const PUSH_BODY_MAX_CHARACTERS = 300;

export function buildPushMessage(input: {
  readonly eventId: string;
  readonly title: string;
  readonly body?: string;
  readonly linkPath?: string;
}): PushMessage {
  const characters = Array.from(input.body ?? "");
  const body =
    characters.length > PUSH_BODY_MAX_CHARACTERS
      ? `${characters.slice(0, PUSH_BODY_MAX_CHARACTERS - 1).join("")}…`
      : (input.body ?? null);
  return { title: input.title, body, linkPath: input.linkPath ?? null, tag: input.eventId };
}
