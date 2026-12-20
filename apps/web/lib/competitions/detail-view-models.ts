// Hàm thuần và kiểu dữ liệu cho màn hình Chi tiết cuộc thi (SC-02, T-042).
// Không phụ thuộc React hay trình duyệt để kiểm thử đơn vị nhanh bằng Vitest.
import { describeCountdown, type CountdownTone } from "@/components/ui/countdown";
import type { IconName } from "@/components/ui/icons";
import type {
  CompetitionStatus,
  CompetitionTemplate,
  DropSessionStatus,
  OrganizerUnitType,
  RoundStatus,
} from "@/lib/competitions/endpoints";

export interface CompetitionOrganizerUnitView {
  readonly id: string;
  readonly name: string;
  readonly unitType: OrganizerUnitType;
  readonly university: {
    readonly id: string;
    readonly code: string;
    readonly name: string;
  };
}

export interface CompetitionRoundView {
  readonly id: string;
  readonly seq: number;
  readonly name: string;
  readonly status: RoundStatus;
  readonly opensAt: string;
  readonly submissionDeadline: string;
  readonly extensionCount: number;
  readonly judgingDeadline: string | null;
  readonly mentoringEnabled: boolean;
  readonly mentorSessionsPerTeam: number | null;
  readonly resultsPublishAt: string | null;
  readonly resultsPublishedAt: string | null;
}

export interface CompetitionRubricCriterionView {
  readonly id: string;
  readonly name: string;
  readonly description: string | null;
  readonly tieBreakPriority: number;
  readonly displayOrder: number;
}

export interface CompetitionDropSessionView {
  readonly id: string;
  readonly startsAt: string;
  readonly batch: number;
  readonly status: DropSessionStatus;
}

export interface CompetitionDetailData {
  readonly id: string;
  readonly slug: string;
  readonly title: string;
  readonly template: CompetitionTemplate;
  readonly status: CompetitionStatus;
  readonly field: string | null;
  readonly registrationDeadline: string;
  readonly interSchoolRequirement: {
    readonly minTeamSize: number;
    readonly maxTeamSize: number;
    readonly minUniversities: number;
  };
  readonly eligibilitySummary: string | null;
  readonly prizeStructure: string | null;
  readonly councilRequired?: boolean;
  readonly rulesFileUrl: string | null;
  readonly organizerUnit: CompetitionOrganizerUnitView;
  readonly rounds: readonly CompetitionRoundView[];
  readonly rubricCriteria: readonly CompetitionRubricCriterionView[];
  readonly dropSessions: readonly CompetitionDropSessionView[];
}

const COMPETITION_STATUS_LABELS: Record<CompetitionStatus, string> = {
  DRAFT: "Bản nháp",
  PUBLISHED: "Đã công bố",
  JUDGING: "Đang chấm điểm",
  RESULTS_STAGED: "Chờ công bố kết quả",
  RESULTS_PUBLISHED: "Đã công bố kết quả",
  ARCHIVED: "Đã lưu trữ",
};

const TEMPLATE_LABELS: Record<CompetitionTemplate, string> = {
  HACKATHON_48H: "Hackathon 48 giờ",
  STARTUP_3_ROUNDS: "Khởi nghiệp 3 vòng",
  DIGITAL_TRANSFORMATION: "Chuyển đổi số",
};

const ORGANIZER_UNIT_TYPE_LABELS: Record<OrganizerUnitType, string> = {
  CLUB: "Câu lạc bộ",
  YOUTH_UNION: "Đoàn / Hội",
  FACULTY: "Khoa",
  UNIVERSITY: "Trường thành viên",
};

const ROUND_STATUS_LABELS: Record<RoundStatus, string> = {
  UPCOMING: "Sắp diễn ra",
  OPEN: "Đang mở nộp bài",
  CLOSED: "Đã đóng",
  JUDGING: "Đang chấm",
  DONE: "Hoàn thành",
};

const DROP_SESSION_STATUS_LABELS: Record<DropSessionStatus, string> = {
  SCHEDULED: "Đã lên lịch",
  COLLECTING: "Đang nhận đăng ký",
  MATCHING: "Đang ghép phòng",
  DISCUSSING: "Đang thảo luận",
  CHOOSING: "Đang chọn đội",
  CLOSED: "Đã kết thúc",
  POSTPONED: "Đã hoãn",
};

/** Nhãn tiếng Việt cho trạng thái cuộc thi. */
export function formatCompetitionStatusLabel(status: CompetitionStatus): string {
  return COMPETITION_STATUS_LABELS[status];
}

/** Nhãn tiếng Việt cho mẫu cuộc thi. */
export function formatCompetitionTemplate(template: CompetitionTemplate): string {
  return TEMPLATE_LABELS[template];
}

/** Nhãn tiếng Việt cho loại đơn vị tổ chức. */
export function formatOrganizerUnitType(unitType: OrganizerUnitType): string {
  return ORGANIZER_UNIT_TYPE_LABELS[unitType];
}

/** Nhãn tiếng Việt cho trạng thái vòng thi. */
export function formatRoundStatusLabel(status: RoundStatus): string {
  return ROUND_STATUS_LABELS[status];
}

/** Map trạng thái vòng thi sang key của StatusBadge. */
export function resolveRoundBadgeStatus(status: RoundStatus): string {
  if (status === "DONE") return "PUBLISHED";
  return status;
}

/** Nhãn tiếng Việt cho trạng thái phiên ghép đội. */
export function formatDropSessionStatusLabel(status: DropSessionStatus): string {
  return DROP_SESSION_STATUS_LABELS[status];
}

/** Map trạng thái phiên ghép đội sang key của StatusBadge. */
export function resolveDropSessionBadgeStatus(status: DropSessionStatus): string {
  switch (status) {
    case "SCHEDULED":
      return "UPCOMING";
    case "COLLECTING":
    case "DISCUSSING":
      return "OPEN";
    case "MATCHING":
    case "CHOOSING":
      return "PENDING";
    case "POSTPONED":
      return "LINK_FIX_REQUIRED";
    case "CLOSED":
      return "CLOSED";
  }
}

/** Định dạng ngày giờ theo múi giờ Việt Nam (GMT+7). */
export function formatVietnamDateTimeGmt7(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const formatted = new Intl.DateTimeFormat("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
  return `${formatted} (GMT+7)`;
}

/** Định dạng ngày ngắn gọn DD/MM/YYYY theo múi giờ Việt Nam (GMT+7). */
export function formatVietnamShortDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(date);
}

/** Định dạng quy mô đội từ cấu hình cuộc thi. */
export function formatTeamSizeRange(minTeamSize: number, maxTeamSize: number): string {
  if (minTeamSize === maxTeamSize) {
    return `${minTeamSize} thành viên`;
  }
  return `${minTeamSize}–${maxTeamSize} thành viên`;
}

/** Định dạng yêu cầu liên trường ĐHĐN (QT3). */
export function formatInterSchoolRule(minUniversities: number): string {
  if (minUniversities <= 1) {
    return "Không bắt buộc liên trường";
  }
  return `Tối thiểu ${minUniversities} trường ĐHĐN`;
}

export interface DeadlineCountdownSummary {
  readonly tone: CountdownTone;
  readonly icon: IconName;
  readonly badgeLabel: string;
  readonly text: string;
  /** Câu đọc đầy đủ đơn vị cho trình đọc màn hình (không dùng aria-live). */
  readonly spokenText: string;
  /** Khóa mốc: chỉ đổi khi bước qua mốc để vùng aria-live="polite" không đọc mỗi giây. */
  readonly milestoneKey: string;
  readonly milestoneAnnouncement: string;
}

/**
 * Tóm tắt đếm ngược hạn đăng ký dùng cùng hệ thống ngưỡng và biểu tượng với `CountdownTimer`.
 * `remainingSeconds` tính từ giờ máy chủ (đã bù `serverOffsetMs`); `null` khi mốc hạn không hợp lệ.
 */
export function summarizeRegistrationDeadline(
  deadlineIso: string,
  remainingSeconds: number | null,
): DeadlineCountdownSummary {
  if (remainingSeconds === null) {
    return {
      tone: "normal",
      icon: "clock",
      badgeLabel: "Chưa rõ hạn",
      text: deadlineIso,
      spokenText: `Hạn đăng ký: ${deadlineIso}`,
      milestoneKey: "unknown",
      milestoneAnnouncement: "",
    };
  }
  const snapshot = describeCountdown(remainingSeconds, {
    mode: "deadline",
    label: "Hạn đăng ký",
    expiredLabel: "Đã hết hạn đăng ký",
  });
  const icon: IconName =
    snapshot.tone === "expired"
      ? "lock"
      : snapshot.tone === "warning" || snapshot.tone === "critical"
        ? "alert"
        : "clock";

  return {
    tone: snapshot.tone,
    icon,
    badgeLabel: snapshot.statusLabel,
    text: snapshot.visualText,
    spokenText: snapshot.spokenText,
    milestoneKey: snapshot.milestoneKey,
    milestoneAnnouncement: snapshot.milestoneAnnouncement,
  };
}

export type RegistrationAvailability =
  | { readonly open: true }
  | { readonly open: false; readonly shortReason: string; readonly explanation: string };

/**
 * Cho phép đăng ký/tham gia chỉ khi cuộc thi `PUBLISHED` và chưa quá hạn đăng ký (theo giờ máy chủ).
 * `remainingSeconds === null` (mốc hạn lỗi) giao cho máy chủ quyết định, nên chỉ xét trạng thái.
 */
export function resolveRegistrationAvailability(
  status: CompetitionStatus,
  remainingSeconds: number | null,
): RegistrationAvailability {
  switch (status) {
    case "PUBLISHED":
      if (remainingSeconds !== null && remainingSeconds <= 0) {
        return {
          open: false,
          shortReason: "Đã hết hạn đăng ký",
          explanation: "Cuộc thi đã quá hạn đăng ký nên không nhận thêm đội hoặc Phiên ghép đội.",
        };
      }
      return { open: true };
    case "DRAFT":
      return {
        open: false,
        shortReason: "Chưa mở đăng ký",
        explanation: "Cuộc thi còn là bản nháp, chưa mở đăng ký.",
      };
    case "JUDGING":
      return {
        open: false,
        shortReason: "Đã đóng đăng ký",
        explanation: "Cuộc thi đang trong giai đoạn chấm điểm nên đã đóng đăng ký.",
      };
    case "RESULTS_STAGED":
      return {
        open: false,
        shortReason: "Đã đóng đăng ký",
        explanation: "Cuộc thi đã chấm xong và đang chờ công bố kết quả nên đã đóng đăng ký.",
      };
    case "RESULTS_PUBLISHED":
      return {
        open: false,
        shortReason: "Đã đóng đăng ký",
        explanation: "Cuộc thi đã công bố kết quả nên đã đóng đăng ký.",
      };
    case "ARCHIVED":
      return {
        open: false,
        shortReason: "Đã lưu trữ",
        explanation: "Cuộc thi đã được lưu trữ nên không còn nhận đăng ký.",
      };
  }
}

/** Chỉ cho phép liên kết tải thể lệ dạng đường dẫn API-18 cùng gốc, tránh `javascript:` hoặc miền ngoài. */
export function isSafeRulesFileUrl(url: string | null, slug: string): url is string {
  if (url === null) return false;
  return url === `/api/v1/competitions/${encodeURIComponent(slug)}/rules-file`;
}

const COMPETITION_STATUSES: ReadonlySet<string> = new Set(Object.keys(COMPETITION_STATUS_LABELS));

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Kiểm tra hình dạng tối thiểu của phản hồi API-17 để không vỡ giao diện khi dữ liệu lệch hợp đồng. */
export function parseCompetitionDetail(body: unknown): CompetitionDetailData | null {
  if (!isObject(body)) return null;
  const { organizerUnit, interSchoolRequirement } = body;
  if (
    typeof body.id !== "string" ||
    typeof body.slug !== "string" ||
    typeof body.title !== "string" ||
    typeof body.status !== "string" ||
    !COMPETITION_STATUSES.has(body.status) ||
    typeof body.template !== "string" ||
    !(body.template in TEMPLATE_LABELS) ||
    typeof body.registrationDeadline !== "string" ||
    !isObject(interSchoolRequirement) ||
    typeof interSchoolRequirement.minTeamSize !== "number" ||
    typeof interSchoolRequirement.maxTeamSize !== "number" ||
    typeof interSchoolRequirement.minUniversities !== "number" ||
    !isObject(organizerUnit) ||
    typeof organizerUnit.name !== "string" ||
    !isObject(organizerUnit.university) ||
    typeof organizerUnit.university.name !== "string" ||
    !Array.isArray(body.rounds) ||
    !Array.isArray(body.rubricCriteria) ||
    !Array.isArray(body.dropSessions)
  ) {
    return null;
  }
  return body as unknown as CompetitionDetailData;
}
/** Đường dẫn đăng nhập kèm `returnTo` quay lại đúng trang chi tiết cuộc thi (UF-01). */
export function buildCompetitionLoginUrl(slug: string): string {
  const returnTo = `/competitions/${encodeURIComponent(slug)}`;
  return `/login?returnTo=${encodeURIComponent(returnTo)}`;
}

/** Đường dẫn tạo/đăng ký đội khi sinh viên chọn "Đã có đội". */
export function buildHasTeamHref(competitionId: string): {
  readonly pathname: "/teams/new";
  readonly query: { readonly competitionId: string };
} {
  return {
    pathname: "/teams/new",
    query: { competitionId },
  };
}

/** Đường dẫn đăng ký ghép đội khi sinh viên chọn "Đăng ký ghép đội". */
export function buildDropRegisterHref(competitionId: string): {
  readonly pathname: "/drop";
  readonly query: { readonly competitionId: string };
} {
  return {
    pathname: "/drop",
    query: { competitionId },
  };
}

/** Chuẩn hóa tên tệp PDF gợi ý cho thuộc tính `download`. */
export function buildRulesDownloadFilename(slug: string): string {
  const cleaned = slug.trim().replace(/[^A-Za-z0-9_-]/g, "-");
  return `${cleaned === "" ? "the-le" : cleaned}-the-le.pdf`;
}
