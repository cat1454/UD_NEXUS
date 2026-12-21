import {
  STATEMENT_MAX_LENGTH,
  STATEMENT_MIN_LENGTH,
  filterStatement,
  type DropFilterReason,
} from "@ud-nexus/core/drop-filter";

export const DROP_COLLECTING_MS = 2 * 60_000;
export const DROP_STATEMENT_MIN = STATEMENT_MIN_LENGTH;
export const DROP_STATEMENT_MAX = STATEMENT_MAX_LENGTH;

export interface DropTeamOption {
  readonly id: string;
  readonly name: string;
  readonly competitionId: string;
  readonly remainingSlots: number;
}

export interface DropSessionSummary {
  readonly sessionId: string;
  readonly competitionId: string;
  readonly competitionTitle?: string;
  readonly startsAt: string;
  readonly status: string;
  readonly isTrial?: boolean;
  readonly prompt: string | null;
  readonly myRegistration: {
    readonly registrationId: string;
    readonly kind: "INDIVIDUAL" | "TEAM";
    readonly filterStatus: "ACCEPTED" | "REJECTED";
    readonly confirmedAt: string | null;
  } | null;
}

export interface DropMyRegistration {
  readonly registrationId: string;
  readonly kind: "INDIVIDUAL" | "TEAM";
  readonly teamId: string | null;
  readonly statement: string;
  readonly strengthAxis: string | null;
  readonly neededAxis: string | null;
  readonly secondaryAxis: string | null;
  readonly filterStatus: "ACCEPTED" | "REJECTED";
  readonly filterReasons: readonly string[];
  readonly confirmedAt: string | null;
  readonly sessionStatus: string;
  readonly roomId: string | null;
  readonly priorityNextSession: boolean;
}

export const DROP_AXIS_LABELS: Record<string, string> = {
  TECH_DATA: "Công nghệ và dữ liệu",
  BUSINESS_MODEL: "Mô hình kinh doanh",
  PEOPLE_EXPERIENCE: "Con người và trải nghiệm",
  OPERATIONS_POLICY: "Vận hành và chính sách",
};

export const DROP_FILTER_REASON_MESSAGES: Record<string, string> = {
  TOO_SHORT: `Viết ít nhất ${STATEMENT_MIN_LENGTH} ký tự để diễn đạt rõ ý tưởng của bạn.`,
  DUPLICATE:
    "Nội dung trùng với một nhận định khác hoặc lặp từ quá nhiều. Hãy diễn đạt góc nhìn khác.",
  COPIED_PROMPT: "Nội dung quá giống đề bài. Hãy viết bằng lời và góc nhìn của riêng bạn.",
  INAPPROPRIATE: "Phát hiện từ ngữ không phù hợp hoặc chuỗi lặp độn. Hãy chỉnh lại cho rõ ràng.",
  PERSONAL_INFO: "Phát hiện thông tin cá nhân hoặc đường dẫn. Hãy xóa để giữ ẩn danh trong phiên.",
};

export const DROP_SESSION_STATUS_LABELS: Record<string, string> = {
  SCHEDULED: "Sắp diễn ra",
  COLLECTING: "Đang xác nhận",
  MATCHING: "Đang ghép phòng",
  DISCUSSING: "Đang thảo luận",
  CHOOSING: "Đang lựa chọn",
  CLOSED: "Đã kết thúc",
  POSTPONED: "Tạm hoãn",
  CANCELLED: "Đã hủy",
};

/**
 * Mã trạng thái chung (status.ts) quyết định màu huy hiệu của từng trạng thái phiên: cần người dùng làm
 * gì ngay thì vàng, đang diễn ra thì xanh ngọc, đã xong thì xám. Không dùng xanh primary cho huy hiệu.
 */
const DROP_SESSION_BADGE_TONE: Record<string, string> = {
  SCHEDULED: "UPCOMING",
  COLLECTING: "PENDING",
  MATCHING: "UNDER_REVIEW",
  DISCUSSING: "OPEN",
  CHOOSING: "OPEN",
  CLOSED: "CLOSED",
  POSTPONED: "PENDING",
  CANCELLED: "WITHDRAWN",
};

export function dropSessionBadgeStatus(status: string): string {
  return DROP_SESSION_BADGE_TONE[status] ?? "CLOSED";
}

export function formatDropTimeGmt7(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return (
    new Intl.DateTimeFormat("vi-VN", {
      weekday: "short",
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      timeZone: "Asia/Ho_Chi_Minh",
    }).format(date) + " (GMT+7)"
  );
}

export function formatDropClockTimeGmt7(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("vi-VN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "Asia/Ho_Chi_Minh",
  }).format(date);
}

export function dropCountdownTarget(
  status: string,
  startsAtIso: string,
): { readonly deadlineIso: string; readonly label: string } | null {
  const startMs = Date.parse(startsAtIso);
  if (Number.isNaN(startMs)) return null;
  if (status === "SCHEDULED") {
    return { deadlineIso: new Date(startMs).toISOString(), label: "Thời gian tới giờ mở phiên" };
  }
  if (status === "COLLECTING") {
    return {
      deadlineIso: new Date(startMs + DROP_COLLECTING_MS).toISOString(),
      label: "Hạn xác nhận tham gia (2 phút đầu)",
    };
  }
  return null;
}

export interface DraftEvaluation {
  readonly normalized: string;
  readonly count: number;
  readonly tooLong: boolean;
  readonly reasons: readonly DropFilterReason[];
  readonly clientStatus: "ACCEPTED" | "REJECTED";
}

export function evaluateDraftFilter(
  statement: string,
  prompt: string,
  serverState: Pick<DropMyRegistration, "statement" | "filterReasons"> | null | undefined,
): DraftEvaluation {
  const result = filterStatement({ statement, promptSnapshot: prompt });
  const count = Array.from(result.statement).length;
  const merged = new Set<DropFilterReason>(result.reasons);
  if (serverState && serverState.statement === result.statement) {
    for (const reason of serverState.filterReasons) {
      if (reason in DROP_FILTER_REASON_MESSAGES) {
        merged.add(reason as DropFilterReason);
      }
    }
  }
  const reasons = Object.keys(DROP_FILTER_REASON_MESSAGES).filter((key) =>
    merged.has(key as DropFilterReason),
  ) as DropFilterReason[];
  return {
    normalized: result.statement,
    count,
    tooLong: count > STATEMENT_MAX_LENGTH,
    reasons,
    clientStatus: reasons.length === 0 && count <= STATEMENT_MAX_LENGTH ? "ACCEPTED" : "REJECTED",
  };
}

export function visibleDropSessions(
  sessions: readonly DropSessionSummary[],
  extraSession?: DropSessionSummary | null,
): DropSessionSummary[] {
  const byId = new Map<string, DropSessionSummary>();
  if (extraSession) byId.set(extraSession.sessionId, extraSession);
  for (const session of sessions) {
    if (
      session.myRegistration !== null ||
      ["SCHEDULED", "COLLECTING", "MATCHING", "POSTPONED"].includes(session.status)
    ) {
      byId.set(session.sessionId, session);
    }
  }
  return [...byId.values()].sort(
    (a, b) =>
      Date.parse(a.startsAt) - Date.parse(b.startsAt) || a.sessionId.localeCompare(b.sessionId),
  );
}

export function isUnmatchedAfterMatching(
  mine: Pick<DropMyRegistration, "roomId" | "sessionStatus"> | null | undefined,
): boolean {
  if (!mine || mine.roomId !== null) return false;
  return ["DISCUSSING", "CHOOSING", "CLOSED"].includes(mine.sessionStatus);
}

export function statusBadgeTone(
  status: string,
): "neutral" | "info" | "success" | "warning" | "danger" {
  switch (status) {
    case "COLLECTING":
    case "MATCHING":
      return "warning";
    case "DISCUSSING":
    case "CHOOSING":
      return "success";
    case "POSTPONED":
    case "CANCELLED":
      return "danger";
    case "SCHEDULED":
      return "info";
    default:
      return "neutral";
  }
}

const sessionDayFormatter = new Intl.DateTimeFormat("en-CA", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  timeZone: "Asia/Ho_Chi_Minh",
});

/** Giờ mở phiên gọn theo giờ Việt Nam: "20:00 hôm nay", "20:00 ngày mai", "20:00, 23/12". */
export function formatSessionWhen(iso: string, nowMs: number): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso;
  const clock = formatDropClockTimeGmt7(iso);
  if (Number.isFinite(nowMs)) {
    const day = sessionDayFormatter.format(ms);
    if (day === sessionDayFormatter.format(nowMs)) return `${clock} hôm nay`;
    if (day === sessionDayFormatter.format(nowMs + 86_400_000)) return `${clock} ngày mai`;
  }
  const [, month, date] = sessionDayFormatter.format(ms).split("-");
  return `${clock}, ${date}/${month}`;
}
