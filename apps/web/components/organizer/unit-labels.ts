// Nhãn tiếng Việt dùng chung cho hồ sơ đơn vị tổ chức ở cả hai phía (Ban tổ chức và Quản trị),
// để cùng một trạng thái luôn được gọi bằng một tên và không lộ mã nội bộ (LEAD, CLUB, NEEDS_INFO…).

import {
  SELF_REGISTERED_UNIT_TYPES,
  isManagingUnitType,
  parentUnitTypeOf,
  unitAutoApproveAt,
  type OrganizerUnitType,
} from "@ud-nexus/core/organizer";
import { vnDateText, vnDateTimeText } from "@/lib/vn-date-time";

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

/** Lựa chọn loại đơn vị của biểu mẫu đăng ký; thẻ trạng thái dùng cùng nhãn này. */
export const UNIT_TYPE_OPTIONS = SELF_REGISTERED_UNIT_TYPES.map((value) => ({
  value,
  label: UNIT_TYPE_TEXT[value],
}));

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

/** "HH:mm dd/MM/yyyy" theo giờ Việt Nam (24 giờ). Trả "—" khi không có mốc. */
export function formatVnDateTime(iso: string | null | undefined): string {
  return (iso && vnDateTimeText(iso)) || "—";
}

/** "dd/MM/yyyy" theo giờ Việt Nam. Trả "—" khi không có mốc. */
export function formatVnDate(iso: string | null | undefined): string {
  return (iso && vnDateText(iso)) || "—";
}

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

export interface InvitationExpiry {
  /** Câu ngắn kiểu "Hết hạn 26/12/2026 · còn 5 ngày" theo giờ Việt Nam. */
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
    return { text: `Hết hạn lúc ${formatVnDateTime(expiresAt)}`, soon: false, expired: true };
  }
  if (left < DAY_MS) {
    const hours = Math.max(1, Math.ceil(left / HOUR_MS));
    return {
      text: `Hết hạn ${formatVnDateTime(expiresAt)} · còn ${hours} giờ`,
      soon: true,
      expired: false,
    };
  }
  const days = Math.floor(left / DAY_MS);
  return {
    text: `Hết hạn ${formatVnDate(expiresAt)} · còn ${days} ngày`,
    soon: false,
    expired: false,
  };
}

interface PendingUnit {
  readonly parentUnit?: { readonly name: string } | null;
  readonly autoApproveAt?: string | null;
}

/** Hồ sơ đang chờ ai duyệt và khi nào hệ thống tự duyệt (ADR-55). */
export function pendingReviewText(
  { parentUnit, autoApproveAt }: PendingUnit,
  noParentText: string,
): string {
  if (!parentUnit) return noParentText;
  if (!autoApproveAt) return `${parentUnit.name} đang bị tạm dừng nên hồ sơ chưa được duyệt.`;
  return `Đang chờ ${parentUnit.name} duyệt. Nếu chưa có quyết định, hệ thống tự duyệt sau ${formatVnDateTime(autoApproveAt)}.`;
}

/** "10:00 05/01/2027 · còn 5 ngày" cho hàng chờ của cấp trên; dưới 24 giờ thì đếm theo giờ. */
export function autoApproveCountdown(autoApproveAt: string, now: Date = new Date()): string {
  const left = new Date(autoApproveAt).getTime() - now.getTime();
  const at = formatVnDateTime(autoApproveAt);
  if (left <= 0) return `${at} · sắp tự duyệt`;
  const remaining =
    left < DAY_MS ? `${Math.ceil(left / HOUR_MS)} giờ` : `${Math.floor(left / DAY_MS)} ngày`;
  return `${at} · còn ${remaining}`;
}

/** Nói trước ai duyệt và ngày tự duyệt, tính như thể hồ sơ được gửi ngay bây giờ. */
export function registrationReviewerText(
  parentName: string | undefined,
  now: Date = new Date(),
): string {
  const deadline = formatVnDate(unitAutoApproveAt(now).toISOString());
  return `${parentName ?? "Đơn vị bạn chọn"} sẽ duyệt hồ sơ. Nếu chưa có quyết định, hệ thống tự duyệt sau ngày ${deadline}.`;
}

/** Chưa chọn được cấp trên thì nói rõ đơn vị nào phải có trước. */
export function missingParentText(unitType: string): string {
  const isYouthUnion = parentUnitTypeOf(unitType) === "YOUTH_UNION";
  if (isManagingUnitType(unitType)) {
    const root = isYouthUnion ? "Đoàn Thanh niên" : "Hội Sinh viên";
    return `Chưa có ${root} Đại học Đà Nẵng đang hoạt động. Quản trị viên Đại học Đà Nẵng cần cấp đơn vị này trước.`;
  }
  const school = isYouthUnion ? "Đoàn trường" : "Hội Sinh viên trường";
  return `Trường này chưa có ${school} đang hoạt động. ${school} cần đăng ký và được duyệt trước.`;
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
