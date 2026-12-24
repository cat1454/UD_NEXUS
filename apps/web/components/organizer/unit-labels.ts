// Nhãn tiếng Việt dùng chung cho hồ sơ đơn vị tổ chức ở cả hai phía (Ban tổ chức và Quản trị),
// để cùng một trạng thái luôn được gọi bằng một tên và không lộ mã nội bộ (LEAD, CLUB, NEEDS_INFO…).

import type { OrganizerUnitType } from "@ud-nexus/core/organizer";

export type UnitStatusCode = "PENDING" | "NEEDS_INFO" | "APPROVED" | "REJECTED";
export type MemberRoleCode = "LEAD" | "COLLABORATOR";

export const UNIT_STATUS_TEXT: Readonly<Record<UnitStatusCode, string>> = {
  PENDING: "Chờ thẩm định",
  NEEDS_INFO: "Cần bổ sung hồ sơ",
  APPROVED: "Đã duyệt",
  REJECTED: "Từ chối",
};

/** Nhãn trạng thái hồ sơ; mã lạ hiện câu trung tính thay vì mã thô. */
export function unitStatusText(status: string): string {
  return Object.hasOwn(UNIT_STATUS_TEXT, status)
    ? UNIT_STATUS_TEXT[status as UnitStatusCode]
    : "Chưa rõ trạng thái";
}

const UNIT_TYPE_TEXT: Readonly<Record<OrganizerUnitType, string>> = {
  CLUB: "Câu lạc bộ / Đội / Nhóm",
  YOUTH_UNION: "Đoàn Thanh niên",
  STUDENT_ASSOCIATION: "Hội Sinh viên",
  YOUTH_UNION_BRANCH: "Liên chi Đoàn",
  STUDENT_ASSOC_BRANCH: "Liên chi Hội",
  EQUIVALENT_UNIT: "Ban / Đơn vị tương đương",
  FACULTY: "Khoa / Bộ môn",
  UNIVERSITY: "Trường thành viên",
};

function unitTypeOptions<Type extends OrganizerUnitType>(types: readonly Type[]) {
  return types.map((value) => ({ value, label: UNIT_TYPE_TEXT[value] }));
}

/** Lựa chọn loại đơn vị của biểu mẫu đăng ký; thẻ trạng thái dùng cùng nhãn này. */
export const UNIT_TYPE_OPTIONS = unitTypeOptions([
  "CLUB",
  "STUDENT_ASSOC_BRANCH",
  "YOUTH_UNION_BRANCH",
  "STUDENT_ASSOCIATION",
  "YOUTH_UNION",
  "FACULTY",
  "UNIVERSITY",
]);

export function unitTypeText(unitType: string): string {
  return Object.hasOwn(UNIT_TYPE_TEXT, unitType)
    ? UNIT_TYPE_TEXT[unitType as OrganizerUnitType]
    : "Đơn vị khác";
}

export const MEMBER_ROLE_TEXT: Readonly<Record<MemberRoleCode, string>> = {
  LEAD: "Chủ trì",
  COLLABORATOR: "Cộng tác viên",
};

export function memberRoleText(role: string | null | undefined): string {
  return role === "LEAD" ? MEMBER_ROLE_TEXT.LEAD : MEMBER_ROLE_TEXT.COLLABORATOR;
}

const INVITATION_STATUS_TEXT: Readonly<Record<string, string>> = {
  PENDING: "Chờ nhận lời",
  ACCEPTED: "Đã nhận lời",
  EXPIRED: "Đã hết hạn",
  REVOKED: "Đã hủy",
};

export function invitationStatusText(status: string): string {
  return INVITATION_STATUS_TEXT[status] ?? "Không còn hiệu lực";
}

/** Một định dạng tên trường cho mọi ô chọn: "Tên trường (MÃ)". */
export function formatUniversityOption(university: {
  readonly code: string;
  readonly name: string;
}): string {
  return `${university.name} (${university.code})`;
}

const VN_TIME_ZONE = "Asia/Ho_Chi_Minh";

function partsOf(date: Date) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: VN_TIME_ZONE,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const pick = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "";
  return {
    day: pick("day"),
    month: pick("month"),
    year: pick("year"),
    hour: pick("hour"),
    minute: pick("minute"),
  };
}

/** "HH:mm, dd/MM" theo giờ Việt Nam; thêm năm khi khác năm hiện tại. Trả "—" khi không có mốc. */
export function formatVnDateTime(iso: string | null | undefined, now: Date = new Date()): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  const p = partsOf(date);
  const sameYear = p.year === partsOf(now).year;
  return `${p.hour}:${p.minute}, ${p.day}/${p.month}${sameYear ? "" : `/${p.year}`}`;
}

/** "dd/MM" (thêm năm khi khác năm hiện tại) theo giờ Việt Nam. */
export function formatVnDate(iso: string | null | undefined, now: Date = new Date()): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  const p = partsOf(date);
  const sameYear = p.year === partsOf(now).year;
  return `${p.day}/${p.month}${sameYear ? "" : `/${p.year}`}`;
}

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

export interface InvitationExpiry {
  /** Câu ngắn kiểu "Hết hạn 26/12 · còn 5 ngày" theo giờ Việt Nam. */
  readonly text: string;
  /** Còn dưới 24 giờ: màn hình đổi sang chữ cảnh báo kèm biểu tượng đồng hồ. */
  readonly soon: boolean;
  readonly expired: boolean;
}

/** Hạn của lời mời đọc được ngay: ngày hết hạn và còn bao lâu (lời mời có hiệu lực 7 ngày). */
export function invitationExpiry(expiresAt: string, now: Date = new Date()): InvitationExpiry {
  const time = new Date(expiresAt).getTime();
  if (Number.isNaN(time)) return { text: "Chưa rõ hạn", soon: false, expired: false };
  const left = time - now.getTime();
  if (left <= 0) {
    return { text: `Hết hạn lúc ${formatVnDateTime(expiresAt, now)}`, soon: false, expired: true };
  }
  if (left < DAY_MS) {
    const hours = Math.max(1, Math.ceil(left / HOUR_MS));
    return {
      text: `Hết hạn ${formatVnDateTime(expiresAt, now)} · còn ${hours} giờ`,
      soon: true,
      expired: false,
    };
  }
  const days = Math.floor(left / DAY_MS);
  return {
    text: `Hết hạn ${formatVnDate(expiresAt, now)} · còn ${days} ngày`,
    soon: false,
    expired: false,
  };
}

/**
 * Lời mời nào còn "Mời lại" được: chỉ lời mời mới nhất của mỗi email, và chỉ khi nó đã hết hạn (lời mời
 * đang chờ dùng "Gửi lại", đã nhận lời hoặc đã hủy thì không mời lại từ đây). Danh sách đến theo thứ tự
 * mới nhất trước.
 */
export function reinvitableInvitationIds(
  invitations: readonly {
    readonly invitationId: string;
    readonly email: string;
    readonly status: string;
  }[],
): ReadonlySet<string> {
  const seen = new Set<string>();
  const ids = new Set<string>();
  for (const inv of invitations) {
    const email = inv.email.toLowerCase();
    if (seen.has(email)) continue;
    seen.add(email);
    if (inv.status === "EXPIRED") ids.add(inv.invitationId);
  }
  return ids;
}
