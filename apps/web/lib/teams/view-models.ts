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
        `Cần thêm thành viên từ tối thiểu ${missingSchools} trường thành viên Đại học Đà Nẵng khác${currentList}.`,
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

/** Kiểm tra cuộc thi đã quá hạn đăng ký theo mốc giờ máy chủ tham chiếu chưa (API-21: now <= registrationDeadline). */
export function isCompetitionRegistrationClosed(
  registrationDeadlineIso: string,
  referenceNowMs: number,
): boolean {
  const deadlineMs = Date.parse(registrationDeadlineIso);
  if (!Number.isFinite(deadlineMs) || !Number.isFinite(referenceNowMs)) {
    return false;
  }
  return deadlineMs < referenceNowMs;
}

export interface CompetitionSelectionResolution {
  readonly selectedCompetitionId: string;
  /** True khi URL truyền `?competitionId=...` nhưng cuộc thi đó không có trong danh sách còn mở đăng ký. */
  readonly requestedUnavailable: boolean;
}

/**
 * Quyết định cuộc thi được chọn trên form Tạo đội:
 * - Khi có `initialCompetitionId` từ đường dẫn: giữ đúng cuộc thi đó nếu khả dụng;
 *   nếu không có trong danh sách còn mở (hết hạn / không tồn tại), tuyệt đối KHÔNG tự đổi sang cuộc thi khác
 *   mà trả về rỗng kèm cờ `requestedUnavailable` để yêu cầu sinh viên chọn lại.
 * - Khi không có `initialCompetitionId`: giữ lựa chọn hiện tại nếu còn hợp lệ, hoặc chọn cuộc thi đầu tiên chưa tham gia.
 */
export function resolveCompetitionSelection(input: {
  readonly items: readonly { readonly id: string }[];
  readonly initialCompetitionId: string;
  readonly currentSelectedId: string;
  readonly existingTeamCompetitionIds: readonly string[];
}): CompetitionSelectionResolution {
  const itemIds = new Set(input.items.map((item) => item.id));
  const initialId = input.initialCompetitionId.trim();
  const currentId = input.currentSelectedId.trim();

  if (initialId !== "") {
    if (currentId !== "" && itemIds.has(currentId)) {
      return { selectedCompetitionId: currentId, requestedUnavailable: false };
    }
    if (itemIds.has(initialId)) {
      return { selectedCompetitionId: initialId, requestedUnavailable: false };
    }
    return { selectedCompetitionId: "", requestedUnavailable: true };
  }

  if (currentId !== "" && itemIds.has(currentId)) {
    return { selectedCompetitionId: currentId, requestedUnavailable: false };
  }

  const existingSet = new Set(input.existingTeamCompetitionIds);
  const firstAvailable = input.items.find((item) => !existingSet.has(item.id));
  return {
    selectedCompetitionId: firstAvailable?.id ?? input.items[0]?.id ?? "",
    requestedUnavailable: false,
  };
}

const MAX_SAFE_TIMEOUT_MS = 2_147_483_647;

/** Kiểm tra mã mời đã hết hạn tại mốc thời gian máy chủ `referenceNowMs` hay chưa. */
export function isInviteExpiredAt(
  invite: { readonly isExpired: boolean; readonly expiresAt: string },
  referenceNowMs: number,
): boolean {
  if (invite.isExpired) return true;
  const expiresMs = Date.parse(invite.expiresAt);
  if (!Number.isFinite(expiresMs) || !Number.isFinite(referenceNowMs)) {
    return false;
  }
  return referenceNowMs >= expiresMs;
}

/** Tính số mili-giây còn lại cho tới khi mã mời hết hạn, đã bù độ lệch đồng hồ máy khách so với máy chủ. */
export function computeInviteRemainingMs(
  expiresAtIso: string,
  serverOffsetMs: number,
  clientNowMs: number,
): number {
  const expiresMs = Date.parse(expiresAtIso);
  if (!Number.isFinite(expiresMs)) return Number.POSITIVE_INFINITY;
  const estimatedServerNowMs = clientNowMs + serverOffsetMs;
  return Math.max(0, expiresMs - estimatedServerNowMs);
}

/**
 * Hẹn giờ gọi `onExpire` đúng thời điểm mã mời chạm mốc `expiresAt` theo đồng hồ máy chủ
 * (hỗ trợ khoảng chờ vượt giới hạn 24,8 ngày của `setTimeout` và dọn sạch timer khi unmount).
 */
export function scheduleInviteExpirationTimer(input: {
  readonly expiresAt: string;
  readonly serverOffsetMs: number;
  readonly onExpire: () => void;
  readonly nowMs?: () => number;
  readonly setTimer?: (callback: () => void, delayMs: number) => ReturnType<typeof setTimeout>;
  readonly clearTimer?: (handle: ReturnType<typeof setTimeout>) => void;
}): () => void {
  const nowMs = input.nowMs ?? Date.now;
  const setTimer = input.setTimer ?? ((cb, ms) => setTimeout(cb, ms));
  const clearTimer = input.clearTimer ?? ((handle) => clearTimeout(handle));

  let cancelled = false;
  let timerId: ReturnType<typeof setTimeout> | null = null;

  const arm = () => {
    if (cancelled) return;
    const remainingMs = computeInviteRemainingMs(input.expiresAt, input.serverOffsetMs, nowMs());
    if (!Number.isFinite(remainingMs)) return;

    if (remainingMs <= 0) {
      timerId = setTimer(() => {
        if (!cancelled) input.onExpire();
      }, 0);
      return;
    }

    const stepMs = Math.min(remainingMs, MAX_SAFE_TIMEOUT_MS);
    timerId = setTimer(() => {
      if (cancelled) return;
      const leftAfterTick = computeInviteRemainingMs(
        input.expiresAt,
        input.serverOffsetMs,
        nowMs(),
      );
      if (leftAfterTick <= 0) {
        input.onExpire();
      } else {
        arm();
      }
    }, stepMs);
  };

  arm();

  return () => {
    cancelled = true;
    if (timerId !== null) {
      clearTimer(timerId);
      timerId = null;
    }
  };
}
