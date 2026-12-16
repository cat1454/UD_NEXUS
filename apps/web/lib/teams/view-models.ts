// Hàm thuần xử lý hiển thị, chuẩn hóa mã mời, thông điệp điều kiện QT3 và validation phía giao diện (T-052).
import {
  TEAM_NAME_MAX_LENGTH,
  formatInviteCode,
  normalizeInviteCode,
  type TeamEligibilityReason,
  type TeamMemberRole,
  type TeamSource,
  type TeamStatus,
} from "@ud-nexus/core";

export interface TeamEligibilitySummaryInput {
  readonly eligible: boolean;
  readonly memberCount: number;
  readonly universityCount: number;
  readonly reasons: readonly TeamEligibilityReason[];
}

export interface CompetitionRuleSummary {
  readonly minTeamSize: number;
  readonly maxTeamSize: number;
  readonly minUniversities: number;
}

export interface MemberUniversityTag {
  readonly code: string;
  readonly name: string;
}

export interface InviteCodePreview {
  /** Chuỗi đã chuẩn hóa dạng `XXX-XXX` khi đủ 6 ký tự Crockford Base32 hợp lệ. */
  readonly formatted: string | null;
  /** Chuỗi 6 ký tự thô đã chuẩn hóa nếu hợp lệ. */
  readonly normalizedRaw: string | null;
  /** Thông báo lỗi định dạng khi người dùng đã nhập đủ nhưng sai bảng ký tự. */
  readonly formatWarning: string | null;
}

/**
 * Phân tích giá trị ô nhập mã mời để gợi ý chuẩn hóa trực tiếp cho sinh viên:
 * chấp nhận chữ thường, dấu cách, gạch ngang và đổi `O → 0`, `I/L → 1` theo `@ud-nexus/core`.
 */
export function inspectInviteCodeInput(rawInput: string): InviteCodePreview {
  const trimmed = rawInput.trim();
  if (trimmed === "") {
    return { formatted: null, normalizedRaw: null, formatWarning: null };
  }

  const normalizedRaw = normalizeInviteCode(trimmed);
  if (normalizedRaw !== null) {
    return {
      formatted: formatInviteCode(normalizedRaw),
      normalizedRaw,
      formatWarning: null,
    };
  }

  const compactLength = trimmed.replace(/[\s-]+/g, "").length;
  if (compactLength < 6) {
    return { formatted: null, normalizedRaw: null, formatWarning: null };
  }

  return {
    formatted: null,
    normalizedRaw: null,
    formatWarning:
      compactLength > 6
        ? "Mã mời chỉ gồm đúng 6 ký tự dạng XXX-XXX."
        : "Mã mời chứa ký tự không hợp lệ (không dùng chữ U và ký tự đặc biệt).",
  };
}

/** Kiểm tra tên đội phía client trước khi gọi API-21; trả chuỗi lỗi hoặc `null` nếu hợp lệ. */
export function validateTeamName(rawName: string): string | null {
  const trimmed = rawName.trim();
  if (trimmed.length === 0) {
    return "Nhập tên đội trước khi tiếp tục.";
  }
  if (trimmed.length > TEAM_NAME_MAX_LENGTH) {
    return `Tên đội tối đa ${TEAM_NAME_MAX_LENGTH} ký tự.`;
  }
  return null;
}

/** Kiểm tra chuỗi đầu vào mã mời trước khi gọi API-24; cho phép gửi để máy chủ xác thực khi đủ 6 ký tự. */
export function validateInviteCodeBeforeSubmit(rawInput: string): string | null {
  const trimmed = rawInput.trim();
  if (trimmed.length === 0) {
    return "Nhập mã mời 6 ký tự dạng XXX-XXX.";
  }
  const compact = trimmed.replace(/[\s-]+/g, "");
  if (compact.length !== 6) {
    return "Mã mời phải gồm đúng 6 ký tự dạng XXX-XXX (ví dụ K7X-P3M).";
  }
  if (normalizeInviteCode(trimmed) === null) {
    return "Mã mời không đúng định dạng XXX-XXX. Kiểm tra lại ký tự (không có chữ U hoặc ký tự đặc biệt).";
  }
  return null;
}

/** Tạo danh sách thông điệp tiếng Việt cụ thể các điều kiện QT3 còn thiếu của đội. */
export function describeEligibilityMissingItems(
  eligibility: TeamEligibilitySummaryInput,
  rules: CompetitionRuleSummary,
  currentUniversities: readonly MemberUniversityTag[],
): string[] {
  if (eligibility.eligible) return [];

  const items: string[] = [];
  for (const reason of eligibility.reasons) {
    if (reason === "TEAM_TOO_SMALL") {
      const missingMembers = Math.max(rules.minTeamSize - eligibility.memberCount, 1);
      items.push(
        `Cần thêm tối thiểu ${missingMembers} thành viên (hiện có ${eligibility.memberCount}/${rules.minTeamSize} thành viên tối thiểu).`,
      );
    } else if (reason === "TEAM_TOO_LARGE") {
      const excessMembers = Math.max(eligibility.memberCount - rules.maxTeamSize, 1);
      items.push(
        `Đội đang vượt ${excessMembers} thành viên so với giới hạn tối đa ${rules.maxTeamSize} người.`,
      );
    } else if (reason === "INSUFFICIENT_UNIVERSITIES") {
      const missingSchools = Math.max(rules.minUniversities - eligibility.universityCount, 1);
      const uniqueCodes = [...new Set(currentUniversities.map((u) => u.code))];
      const currentList = uniqueCodes.length > 0 ? ` (hiện chỉ có ${uniqueCodes.join(", ")})` : "";
      items.push(
        `Cần thêm thành viên từ tối thiểu ${missingSchools} trường thành viên ĐHĐN khác${currentList}.`,
      );
    }
  }
  return items;
}

/** Định dạng thời gian chờ cho lỗi 429 RATE_LIMITED bằng tiếng Việt tự nhiên. */
export function formatRetryAfterDuration(seconds: number): string {
  const safe = Math.max(Math.ceil(seconds), 1);
  if (safe < 60) {
    return `${safe} giây`;
  }
  const minutes = Math.ceil(safe / 60);
  if (minutes < 60) {
    return `${minutes} phút`;
  }
  const hours = Math.floor(minutes / 60);
  const remMinutes = minutes % 60;
  return remMinutes === 0 ? `${hours} giờ` : `${hours} giờ ${remMinutes} phút`;
}

/** Nhãn tiếng Việt cho vai trò thành viên đội. */
export function formatTeamMemberRole(role: TeamMemberRole): string {
  return role === "LEADER" ? "Trưởng nhóm" : "Thành viên";
}

/** Nhãn và nhóm màu cho trạng thái xác minh sinh viên (QT1). */
export function describeVerificationBadge(verificationStatus: string): {
  readonly statusKey: "APPROVED" | "PENDING";
  readonly label: string;
} {
  if (verificationStatus === "DOMAIN_VERIFIED") {
    return { statusKey: "APPROVED", label: "Đã xác thực trường" };
  }
  if (verificationStatus === "MANUALLY_VERIFIED") {
    return { statusKey: "APPROVED", label: "Đã xác minh thủ công" };
  }
  return { statusKey: "PENDING", label: "Chờ đối chiếu" };
}

/** Nhãn tiếng Việt cho nguồn hình thành đội. */
export function formatTeamSource(source: TeamSource): string | null {
  switch (source) {
    case "DROP_SESSION":
      return "Hình thành từ Phiên ghép đội";
    case "FEED":
      return "Hình thành từ Bảng tin ý tưởng";
    case "RESEARCH":
      return "Chuyển tiếp từ đề tài NCKH";
    case "DIRECT":
      return null;
  }
}

/** Nhãn tiếng Việt dễ hiểu cho trạng thái đội thi. */
export function describeTeamStatusLabel(status: TeamStatus): string {
  switch (status) {
    case "ELIGIBLE":
      return "Đủ điều kiện dự thi";
    case "RECRUITING":
      return "Đang tìm thêm thành viên";
    case "WITHDRAWN":
      return "Đã rút khỏi cuộc thi";
  }
}

/** Định dạng mốc thời gian ISO theo múi giờ Việt Nam (GMT+7). */
export function formatVietnamDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

/** Định dạng ngày ngắn gọn DD/MM/YYYY theo múi giờ Việt Nam. */
export function formatVietnamDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(date);
}

/** Kiểm tra chuỗi UUID hợp lệ ở dạng chuẩn để chặn đường dẫn rác trước khi gọi API. */
export function isUuidString(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}
