// Nhãn tiếng Việt dùng chung cho hồ sơ đơn vị tổ chức ở cả hai phía (Ban tổ chức và Quản trị),
// để cùng một trạng thái luôn được gọi bằng một tên và không lộ mã nội bộ (LEAD, CLUB, NEEDS_INFO…).

export type UnitStatusCode = "PENDING" | "NEEDS_INFO" | "APPROVED" | "REJECTED";
export type UnitTypeCode = "CLUB" | "YOUTH_UNION" | "FACULTY" | "UNIVERSITY";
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

/** Lựa chọn loại đơn vị của biểu mẫu đăng ký; thẻ trạng thái dùng cùng nhãn này. */
export const UNIT_TYPE_OPTIONS: readonly { value: UnitTypeCode; label: string }[] = [
  { value: "CLUB", label: "Câu lạc bộ / Đội / Nhóm" },
  { value: "YOUTH_UNION", label: "Đoàn Thanh niên / Hội Sinh viên" },
  { value: "FACULTY", label: "Khoa / Bộ môn" },
  { value: "UNIVERSITY", label: "Trường thành viên" },
];

export function unitTypeText(unitType: string): string {
  return UNIT_TYPE_OPTIONS.find((option) => option.value === unitType)?.label ?? "Đơn vị khác";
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
