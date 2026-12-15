// Sự kiện tài khoản phát qua Redis Pub/Sub giữa Web và Realtime (WS-01, QT1, T-070).
// Khóa tài khoản (chế tài ACCOUNT_LOCK) phát `user:suspended` sau khi transaction đã commit; mọi tiến
// trình Realtime nghe kênh này và ngắt ngay socket đang mở của người đó.
import { z } from "zod";

/** Kênh Redis Pub/Sub, không phải tên phòng Socket.IO. */
export const USER_SUSPENDED_CHANNEL = "user:suspended";

const userSuspendedSchema = z.object({
  userId: z.uuid().transform((value) => value.toLowerCase()),
});

/** Thân tin nhắn của {@link USER_SUSPENDED_CHANNEL}. */
export function userSuspendedMessage(userId: string): string {
  return JSON.stringify({ userId });
}

/** Đọc thân tin nhắn; sai định dạng thì trả `null` để nơi nghe ghi log và bỏ qua. */
export function parseUserSuspendedMessage(raw: string): string | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  const result = userSuspendedSchema.safeParse(parsed);
  return result.success ? result.data.userId : null;
}
