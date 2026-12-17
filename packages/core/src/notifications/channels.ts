// Kênh và nhóm sự kiện thông báo (U12, N12, T-044). Giá trị khớp CHECK của
// notifications / notification_preferences trong docs/design/data/db.json.

export const NOTIFICATION_CHANNELS = ["IN_APP", "EMAIL", "WEB_PUSH", "ZALO"] as const;
export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number];

export const NOTIFICATION_EVENT_GROUPS = [
  "DROP_REMINDER",
  "REVEAL_ACCEPTED",
  "DEADLINE",
  "RESULTS",
  "ROLE_EVENTS",
] as const;
export type NotificationEventGroup = (typeof NOTIFICATION_EVENT_GROUPS)[number];

/** Sinh viên chỉ có 4 nhóm sự kiện trọng yếu (API-75); nhóm còn lại dành cho vai trò khác. */
export const STUDENT_EVENT_GROUPS: readonly NotificationEventGroup[] = [
  "DROP_REMINDER",
  "REVEAL_ACCEPTED",
  "DEADLINE",
  "RESULTS",
];

/** Kênh trong ứng dụng luôn bật, người dùng không tắt được (API-75). */
export const ALWAYS_ON_CHANNEL: NotificationChannel = "IN_APP";

/**
 * Kênh bật khi người dùng chưa lưu lựa chọn. Web Push và Zalo cần đăng ký riêng (API-76) nên mặc định tắt.
 */
export const DEFAULT_ENABLED_CHANNELS: readonly NotificationChannel[] = ["IN_APP", "EMAIL"];

/** Kênh Worker đã gửi được. Web Push (T-085) và Zalo (T-111) thêm sau, không đổi hợp đồng dữ liệu. */
export const DELIVERABLE_CHANNELS: readonly NotificationChannel[] = ["IN_APP", "EMAIL"];

/**
 * Nhóm sự kiện người dùng được chọn kênh: sinh viên không giữ vai trò phạm vi có 4 nhóm trọng yếu;
 * STAFF, ADMIN hoặc sinh viên có vai trò theo phạm vi (BTC CLB trong `organizer_members`, Giám khảo,
 * Cố vấn — ADR-24) có đủ 5 nhóm gồm `ROLE_EVENTS`.
 */
export function visibleEventGroups(
  systemRole: string,
  hasScopedRole = false,
): readonly NotificationEventGroup[] {
  return systemRole === "STUDENT" && !hasScopedRole
    ? STUDENT_EVENT_GROUPS
    : NOTIFICATION_EVENT_GROUPS;
}

export interface ChannelPreference {
  readonly channel: string;
  readonly enabled: boolean;
}

/**
 * Kênh đang bật của một nhóm sự kiện, từ các dòng đã lưu. Không có dòng thì dùng mặc định; IN_APP luôn
 * có mặt dù dòng lưu ghi gì. Kết quả theo thứ tự cố định của NOTIFICATION_CHANNELS.
 */
export function resolveEnabledChannels(
  saved: readonly ChannelPreference[],
): readonly NotificationChannel[] {
  const choice = new Map(saved.map((row) => [row.channel, row.enabled]));
  return NOTIFICATION_CHANNELS.filter(
    (channel) =>
      channel === ALWAYS_ON_CHANNEL ||
      (choice.get(channel) ?? DEFAULT_ENABLED_CHANNELS.includes(channel)),
  );
}

/**
 * Kênh Worker gửi cho một người nhận. Email và kênh ngoài chỉ dùng cho nhóm mà người đó chỉnh được ở
 * API-75: sinh viên chỉ nhận 4 nhóm trọng yếu qua các kênh này (N12), nhóm còn lại chỉ báo trong ứng dụng.
 */
export function deliveryChannels(
  systemRole: string,
  eventGroup: NotificationEventGroup,
  saved: readonly ChannelPreference[],
  hasScopedRole = false,
): readonly NotificationChannel[] {
  if (!visibleEventGroups(systemRole, hasScopedRole).includes(eventGroup)) {
    return [ALWAYS_ON_CHANNEL];
  }
  return resolveEnabledChannels(saved).filter((channel) => DELIVERABLE_CHANNELS.includes(channel));
}
