// Logic thuần của trang Thẩm định (/admin/units): tab trên đường dẫn, bộ lọc, câu trống theo bộ lọc
// và nhãn tab có số việc đang chờ. Tách khỏi component để kiểm thử không cần trình duyệt.
import { parentUnitTypeOf } from "@ud-nexus/core/organizer";

import { UNIT_STATUS_TEXT, invitationExpiry } from "@/components/organizer/unit-labels";

export type AdminUnitsTab = "units" | "students";

export const ADMIN_UNITS_TABS: readonly AdminUnitsTab[] = ["units", "students"];

/** Đọc `?tab=` từ đường dẫn; giá trị lạ quay về tab hồ sơ đơn vị. */
export function parseAdminUnitsTab(
  value: string | readonly string[] | null | undefined,
): AdminUnitsTab {
  const raw = typeof value === "string" ? value : value?.[0];
  return raw === "students" ? "students" : "units";
}

/** Đường dẫn của trang khi đổi tab: tab mặc định không cần tham số. */
export function adminUnitsTabHref(
  tab: AdminUnitsTab,
  current: { pathname: string; search: string },
): string {
  const params = new URLSearchParams(current.search);
  if (tab === "units") params.delete("tab");
  else params.set("tab", tab);
  const query = params.toString();
  return query === "" ? current.pathname : `${current.pathname}?${query}`;
}

export type UnitStatusFilter = "" | "PENDING" | "NEEDS_INFO" | "APPROVED" | "REJECTED";

export const UNIT_STATUS_FILTERS: readonly { value: UnitStatusFilter; label: string }[] = [
  { value: "PENDING", label: UNIT_STATUS_TEXT.PENDING },
  { value: "NEEDS_INFO", label: UNIT_STATUS_TEXT.NEEDS_INFO },
  { value: "APPROVED", label: UNIT_STATUS_TEXT.APPROVED },
  { value: "REJECTED", label: UNIT_STATUS_TEXT.REJECTED },
  { value: "", label: "Tất cả" },
];

export type StudentStatusFilter = "" | "UNVERIFIED" | "MANUALLY_VERIFIED" | "DOMAIN_VERIFIED";

export const STUDENT_STATUS_FILTERS: readonly { value: StudentStatusFilter; label: string }[] = [
  { value: "UNVERIFIED", label: "Chưa xác minh" },
  { value: "MANUALLY_VERIFIED", label: "Đã xác minh thủ công" },
  { value: "DOMAIN_VERIFIED", label: "Xác thực theo tên miền" },
  { value: "", label: "Tất cả" },
];

export function buildUnitsUrl(input: {
  readonly page: number;
  readonly status: UnitStatusFilter;
  readonly universityId: string;
  readonly size?: number;
}): string {
  const params = new URLSearchParams({ page: String(input.page), size: String(input.size ?? 50) });
  if (input.status) params.set("status", input.status);
  if (input.universityId) params.set("universityId", input.universityId);
  return `/api/v1/admin/organizer-units?${params.toString()}`;
}

export function buildStudentsUrl(input: {
  readonly page: number;
  readonly status: StudentStatusFilter;
  readonly universityId: string;
  readonly keyword: string;
  readonly size?: number;
}): string {
  const params = new URLSearchParams({ page: String(input.page), size: String(input.size ?? 50) });
  if (input.status) params.set("verificationStatus", input.status);
  if (input.universityId) params.set("universityId", input.universityId);
  const keyword = input.keyword.trim();
  if (keyword) params.set("keyword", keyword);
  return `/api/v1/admin/users?${params.toString()}`;
}

/** Đếm theo trạng thái chỉ cần tổng số, nên hỏi trang 1 với 1 dòng. */
export function unitStatusCountUrl(status: Exclude<UnitStatusFilter, "">): string {
  return buildUnitsUrl({ page: 1, size: 1, status, universityId: "" });
}

/** Trạng thái có số đếm trên chip lọc, theo thứ tự chip. */
export const COUNTED_UNIT_STATUSES = ["PENDING", "NEEDS_INFO", "APPROVED", "REJECTED"] as const;

export type UnitStatusCounts = Readonly<Partial<Record<Exclude<UnitStatusFilter, "">, number>>>;

/** Gắn số đếm vào chip (chip "Tất cả" không có số); chưa biết số thì chip chỉ có nhãn. */
export function withUnitCounts(
  counts: UnitStatusCounts,
): readonly { value: UnitStatusFilter; label: string; count?: number }[] {
  return UNIT_STATUS_FILTERS.map((option) => {
    const count = option.value === "" ? undefined : counts[option.value];
    return count === undefined ? option : { ...option, count };
  });
}

export const PENDING_UNITS_COUNT_URL = unitStatusCountUrl("PENDING");
export const UNVERIFIED_STUDENTS_COUNT_URL = buildStudentsUrl({
  page: 1,
  size: 1,
  status: "UNVERIFIED",
  universityId: "",
  keyword: "",
});

/** "Hồ sơ đơn vị · 3 chờ"; không có việc chờ (hoặc chưa biết) thì chỉ ghi tên tab. */
export function tabLabelWithCount(base: string, pending: number | null): string {
  return pending !== null && pending > 0 ? `${base} · ${pending} chờ` : base;
}

export interface StudentBadge {
  /** Mã nhóm màu đưa vào StatusBadge (design-system.md §6), không hiện ra giao diện. */
  readonly status: "PENDING" | "APPROVED" | "REJECTED";
  readonly label: string;
}

/**
 * Huy hiệu trạng thái xác minh theo đúng nhóm màu: chưa xác minh là việc đang chờ (vàng), đã xác minh
 * (thủ công hoặc theo tên miền) là thành công (xanh lá), bị từ chối và chờ sinh viên cập nhật là đỏ.
 */
export function studentVerificationBadge(row: {
  readonly verificationStatus: string;
  readonly awaitingIdentityUpdate: boolean;
}): StudentBadge {
  if (row.awaitingIdentityUpdate) return { status: "REJECTED", label: "Đã từ chối · Chờ cập nhật" };
  switch (row.verificationStatus) {
    case "MANUALLY_VERIFIED":
      return { status: "APPROVED", label: "Đã xác minh thủ công" };
    case "DOMAIN_VERIFIED":
      return { status: "APPROVED", label: "Xác thực theo tên miền" };
    default:
      return { status: "PENDING", label: "Chưa xác minh" };
  }
}

interface AttachableUnit {
  readonly unitType: string;
  readonly status: string;
  readonly universityId: string | null;
}

/**
 * Đơn vị chưa có cấp trên thì Quản trị gắn được lần đầu; hồ sơ đã từ chối thì không (API-198). Đoàn, Hội
 * cấp ĐHĐN đã duyệt đứng đầu nhánh nên không có cấp trên.
 */
export function canAttachParentUnit(unit: AttachableUnit): boolean {
  const isBranchRoot = unit.status === "APPROVED" && unit.universityId === null;
  return unit.status !== "REJECTED" && !isBranchRoot && parentUnitTypeOf(unit.unitType) !== null;
}

export const NO_PARENT_TEXT =
  "Chưa có đơn vị quản lý nên chưa ai duyệt được. Gắn đơn vị quản lý để bắt đầu tính 15 ngày.";

interface LeadInvitation {
  readonly email: string;
  readonly status: "PENDING" | "ACCEPTED" | "EXPIRED" | "REVOKED";
  readonly expiresAt: string;
}

/** Trạng thái lời mời Chủ trì của đơn vị chưa có Chủ trì (ADR-55). */
export function leadInvitationText(
  invitation: LeadInvitation | null,
  now: Date = new Date(),
): string {
  if (invitation === null || invitation.status === "ACCEPTED") return "Chưa có Chủ trì.";
  const expiry = invitationExpiry(invitation.expiresAt, now);
  if (invitation.status === "PENDING" && !expiry.expired)
    return `Chờ ${invitation.email} nhận lời mời Chủ trì. ${expiry.text}.`;
  const outcome = invitation.status === "REVOKED" ? "đã hủy" : "đã hết hạn";
  return `Lời mời Chủ trì gửi ${invitation.email} ${outcome}.`;
}

export interface SuspensionCopy {
  readonly title: string;
  readonly consequence: string;
  readonly reasonLabel: string;
  readonly placeholder: string;
  readonly confirmLabel: string;
  readonly pendingLabel: string;
  readonly variant: "primary" | "danger";
  readonly done: string;
}

export function suspensionCopy(isSuspending: boolean, unitName: string): SuspensionCopy {
  return isSuspending
    ? {
        title: `Tạm dừng ${unitName}?`,
        consequence:
          "Đơn vị không tạo, phát hành cuộc thi, không mời thành viên và không duyệt cấp dưới. Cuộc thi đã phát hành vẫn chạy. Mọi thành viên nhận thông báo kèm lý do.",
        reasonLabel: "Lý do tạm dừng",
        placeholder: "Ví dụ: Đơn vị đang được sắp xếp lại nhân sự.",
        confirmLabel: "Tạm dừng đơn vị",
        pendingLabel: "Đang tạm dừng…",
        variant: "danger",
        done: `Đã tạm dừng ${unitName}.`,
      }
    : {
        title: `Mở lại ${unitName}?`,
        consequence:
          "Đơn vị hoạt động lại như trước. Hồ sơ cấp dưới đang chờ được tính lại 15 ngày. Mọi thành viên nhận thông báo kèm lý do.",
        reasonLabel: "Lý do mở lại",
        placeholder: "Ví dụ: Đơn vị đã kiện toàn nhân sự.",
        confirmLabel: "Mở lại đơn vị",
        pendingLabel: "Đang mở lại…",
        variant: "primary",
        done: `Đã mở lại ${unitName}.`,
      };
}

export interface EmptyCopy {
  readonly title: string;
  readonly description: string;
}

/** Câu trống nói đúng bộ lọc đang chọn, không ghi "Không có hồ sơ chờ" khi đang lọc "Đã duyệt". */
export function unitsEmptyCopy(status: UnitStatusFilter, filteredBySchool: boolean): EmptyCopy {
  const where = filteredBySchool ? " của trường đã chọn" : "";
  switch (status) {
    case "PENDING":
      return {
        title: "Không còn hồ sơ chờ thẩm định",
        description: `Mọi hồ sơ${where} đã được xử lý. Hồ sơ mới sẽ hiện ở đây khi đơn vị gửi lên.`,
      };
    case "NEEDS_INFO":
      return {
        title: "Không có hồ sơ đang chờ bổ sung",
        description: `Chưa có đơn vị nào${where} được yêu cầu bổ sung hồ sơ.`,
      };
    case "APPROVED":
      return {
        title: "Chưa có đơn vị nào được duyệt",
        description: `Đơn vị${where} được duyệt sẽ hiện ở đây.`,
      };
    case "REJECTED":
      return {
        title: "Không có hồ sơ bị từ chối",
        description: `Chưa có hồ sơ nào${where} bị từ chối.`,
      };
    default:
      return {
        title: "Chưa có hồ sơ đơn vị",
        description: filteredBySchool
          ? "Trường đã chọn chưa có đơn vị nào gửi hồ sơ."
          : "Chưa có đơn vị tổ chức nào gửi hồ sơ.",
      };
  }
}

export function studentsEmptyCopy(
  status: StudentStatusFilter,
  options: { readonly keyword: string; readonly filteredBySchool: boolean },
): EmptyCopy {
  if (options.keyword.trim() !== "") {
    return {
      title: `Không tìm thấy "${options.keyword.trim()}"`,
      description: "Thử tìm bằng họ tên, email hoặc MSSV khác, hoặc bỏ bớt bộ lọc.",
    };
  }
  const where = options.filteredBySchool ? " của trường đã chọn" : "";
  switch (status) {
    case "UNVERIFIED":
      return {
        title: "Không còn tài khoản chờ xác minh",
        description: `Mọi sinh viên${where} dùng email cá nhân đã được đối chiếu.`,
      };
    case "MANUALLY_VERIFIED":
      return {
        title: "Chưa có tài khoản được xác minh thủ công",
        description: `Sinh viên${where} bạn xác nhận sẽ hiện ở đây.`,
      };
    case "DOMAIN_VERIFIED":
      return {
        title: "Chưa có tài khoản xác thực theo tên miền",
        description: `Sinh viên${where} đăng nhập bằng email trường sẽ hiện ở đây.`,
      };
    default:
      return {
        title: "Chưa có tài khoản sinh viên",
        description: `Chưa có sinh viên${where} cần đối chiếu.`,
      };
  }
}

/** Trần độ dài lý do thẩm định hồ sơ đơn vị, khớp API-200. */
export const UNIT_REVIEW_REASON_MAX_LENGTH = 2_000;

/** Dòng lý do đặt cạnh nút gửi đang khóa vì ô lý do bắt buộc còn trống (design-system.md §11). */
export const REASON_REQUIRED_HINT = "Nhập lý do để gửi";

export type UnitDecision = "APPROVE" | "NEEDS_INFO" | "REJECT";

export interface UnitDecisionCopy {
  readonly title: string;
  readonly consequence: string;
  readonly reasonLabel: string;
  readonly placeholder: string;
  readonly confirmLabel: string;
  readonly pendingLabel: string;
  readonly variant: "primary" | "danger";
  readonly done: string;
}

export function unitDecisionCopy(decision: UnitDecision, unitName: string): UnitDecisionCopy {
  switch (decision) {
    case "APPROVE":
      return {
        title: `Duyệt đơn vị ${unitName}?`,
        consequence:
          "Đơn vị sẽ tạo được cuộc thi và mời thành viên Ban tổ chức. Đơn vị nhận thông báo kèm ghi chú của bạn.",
        reasonLabel: "Ghi chú duyệt",
        placeholder: "Ví dụ: Minh chứng có quyết định thành lập hợp lệ.",
        confirmLabel: "Duyệt đơn vị",
        pendingLabel: "Đang duyệt…",
        variant: "primary",
        done: `Đã duyệt đơn vị ${unitName}.`,
      };
    case "NEEDS_INFO":
      return {
        title: `Yêu cầu ${unitName} bổ sung hồ sơ?`,
        consequence:
          "Đơn vị thấy lời nhắn này trên trang Đơn vị tổ chức, sửa hồ sơ rồi gửi lại để bạn xét tiếp.",
        reasonLabel: "Cần bổ sung gì",
        placeholder: "Ví dụ: Minh chứng cần có quyết định thành lập có dấu.",
        confirmLabel: "Gửi yêu cầu bổ sung",
        pendingLabel: "Đang gửi…",
        variant: "primary",
        done: `Đã yêu cầu ${unitName} bổ sung hồ sơ.`,
      };
    case "REJECT":
      return {
        title: `Từ chối đơn vị ${unitName}?`,
        consequence:
          "Hồ sơ này sẽ không được xét lại. Đơn vị nhận thông báo kèm lý do và phải gửi hồ sơ mới nếu muốn đăng ký lại.",
        reasonLabel: "Lý do từ chối",
        placeholder: "Nêu rõ lý do để đơn vị biết cần làm gì.",
        confirmLabel: "Từ chối đơn vị",
        pendingLabel: "Đang từ chối…",
        variant: "danger",
        done: `Đã từ chối hồ sơ của ${unitName}.`,
      };
  }
}
