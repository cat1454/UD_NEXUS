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
import type { CompetitionAppearance } from "@/lib/competitions/appearance";

export interface CompetitionOrganizerUnitView {
  readonly id: string;
  readonly name: string;
  readonly unitType: OrganizerUnitType;
  readonly university: {
    readonly id: string;
    readonly code: string;
    readonly name: string;
  };
  readonly logoUrl?: string | null;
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
  readonly contactEmail: string | null;
  readonly bannerUrl?: string | null;
  readonly appearance?: CompetitionAppearance;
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
  YOUTH_UNION: "Đoàn Thanh niên",
  STUDENT_ASSOCIATION: "Hội Sinh viên",
  YOUTH_UNION_BRANCH: "Liên chi Đoàn",
  STUDENT_ASSOC_BRANCH: "Liên chi Hội",
  EQUIVALENT_UNIT: "Ban / Đơn vị tương đương",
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

/** Định dạng yêu cầu liên trường Đại học Đà Nẵng (QT3). */
export function formatInterSchoolRule(minUniversities: number): string {
  if (minUniversities <= 1) {
    return "Không bắt buộc liên trường";
  }
  return `Tối thiểu ${minUniversities} trường Đại học Đà Nẵng`;
}

/** Giải thích ngắn gọn phạm vi trường của đội dự thi. */
export function formatInterSchoolDescription(minUniversities: number): string {
  if (minUniversities <= 1) {
    return "Mở tự do cho đội trong cùng một trường hoặc đội liên trường Đại học Đà Nẵng.";
  }
  return `Thành viên trong đội cần đến từ ít nhất ${minUniversities} trường thành viên Đại học Đà Nẵng.`;
}

// Ảnh bìa demo khi chưa có trường bannerUrl từ API (sau này BTC tải trực tiếp qua API).
const DEMO_COMPETITION_BANNERS: Readonly<Record<string, string>> = {
  "bkshark-2026": "/banners/bkshark-2026.jpg",
};

/** Chỉ cho phép đường dẫn ảnh bìa cùng gốc (/banners/ hoặc /api/v1/competitions/), tránh URL ngoài độc hại. */
export function resolveCompetitionBannerUrl(
  competition: Pick<CompetitionDetailData, "slug" | "bannerUrl">,
): string | null {
  const raw = competition.bannerUrl?.trim() ?? "";
  if (raw !== "") {
    if (
      (raw.startsWith("/banners/") || raw.startsWith("/api/v1/competitions/")) &&
      !raw.includes("..") &&
      !raw.includes("\\")
    ) {
      return raw;
    }
    return null;
  }
  return DEMO_COMPETITION_BANNERS[competition.slug] ?? null;
}

export interface PrizeItem {
  readonly title: string;
  readonly amount: string | null;
  readonly perks: string | null;
}

export interface ParsedPrizeStructure {
  readonly first: PrizeItem | null;
  readonly second: PrizeItem | null;
  readonly third: PrizeItem | null;
  readonly hasPodium: boolean;
  readonly specials: readonly PrizeItem[];
  readonly notes: readonly string[];
}

const END_BOUNDARY = "(?=$|\\s|[,.;–—:(\\[])";
const FIRST_PRIZE_RE = new RegExp(
  `^(?:giải\\s+nhất|hạng\\s*(?:nhất|1)|(?:giải\\s+)?quán\\s+quân)${END_BOUNDARY}`,
  "i",
);
const SECOND_PRIZE_RE = new RegExp(
  `^(?:giải\\s+nhì|hạng\\s*(?:nhì|2)|(?:giải\\s+)?á\\s+quân)${END_BOUNDARY}`,
  "i",
);
const THIRD_PRIZE_RE = new RegExp(
  `^(?:giải\\s+ba|hạng\\s*(?:ba|3)|(?:giải\\s+)?quý\\s+quân)${END_BOUNDARY}`,
  "i",
);
const SPECIAL_PRIZE_RE = new RegExp(
  `^(?:giải\\s+|top\\s+\\d+|khuyến\\s+khích${END_BOUNDARY})`,
  "i",
);
const LEADING_AMOUNT_RE =
  /^(\d{1,3}(?:[.,]\d{3})*(?:[.,]\d+)?\s*(?:đ|₫|vnđ|vnd|triệu(?:\s*đồng)?|tỷ(?:\s*đồng)?|k|usd|\$))/i;

function splitPrizeValue(rawValue: string): {
  readonly amount: string | null;
  readonly perks: string | null;
} {
  const value = rawValue.trim();
  if (value === "") return { amount: null, perks: null };
  const plusIndex = value.indexOf("+");
  if (plusIndex >= 0) {
    const left = value.slice(0, plusIndex).trim();
    const right = value.slice(plusIndex + 1).trim();
    return {
      amount: left === "" ? null : left,
      perks: right === "" ? null : right,
    };
  }
  const amountMatch = LEADING_AMOUNT_RE.exec(value);
  if (amountMatch) {
    const amount = amountMatch[1]!.trim();
    const rest = value
      .slice(amountMatch[0].length)
      .replace(/^[\s,.;–—-]+/, "")
      .trim();
    return {
      amount,
      perks: rest === "" ? null : rest,
    };
  }
  return { amount: null, perks: value };
}

/** Phân tích cơ cấu giải thưởng từ text tự do của BTC thành bục Nhất/Nhì/Ba + giải phụ + ghi chú. */
/** Hạng huy chương đọc từ tên giải ("Giải Nhất", "Quán quân"); tên khác trả null. */
export function medalOfAwardTitle(title: string): "GOLD" | "SILVER" | "BRONZE" | null {
  if (FIRST_PRIZE_RE.test(title)) return "GOLD";
  if (SECOND_PRIZE_RE.test(title)) return "SILVER";
  return THIRD_PRIZE_RE.test(title) ? "BRONZE" : null;
}

export function parsePrizeStructure(raw: string | null): ParsedPrizeStructure {
  if (raw === null || raw.trim() === "") {
    return { first: null, second: null, third: null, hasPodium: false, specials: [], notes: [] };
  }
  let first: PrizeItem | null = null;
  let second: PrizeItem | null = null;
  let third: PrizeItem | null = null;
  const specials: PrizeItem[] = [];
  const notes: string[] = [];

  const lines = raw
    .split(/\r?\n/)
    .map((line) => line.replace(/^[\s\-•*–—]+/, "").trim())
    .filter((line) => line.length > 0);

  for (const line of lines) {
    const colonIndex = line.indexOf(":");
    if (colonIndex > 0) {
      const title = line.slice(0, colonIndex).trim();
      const { amount, perks } = splitPrizeValue(line.slice(colonIndex + 1));
      const item: PrizeItem = { title, amount, perks };
      if (FIRST_PRIZE_RE.test(title) && first === null) {
        first = item;
      } else if (SECOND_PRIZE_RE.test(title) && second === null) {
        second = item;
      } else if (THIRD_PRIZE_RE.test(title) && third === null) {
        third = item;
      } else {
        specials.push(item);
      }
      continue;
    }
    if (SPECIAL_PRIZE_RE.test(line)) {
      specials.push({ title: line, amount: null, perks: null });
    } else {
      notes.push(line);
    }
  }

  return {
    first,
    second,
    third,
    hasPodium: first !== null || second !== null || third !== null,
    specials,
    notes,
  };
}

/** Tách chuỗi điều kiện dự thi thành mảng gạch đầu dòng gọn gàng để hiển thị checklist. */
export function parseEligibilityItems(summary: string | null): readonly string[] {
  if (summary === null || summary.trim() === "") return [];
  return summary
    .split(/\r?\n/)
    .map((line) => line.replace(/^[\s\-•*–—]+/, "").trim())
    .filter((line) => line.length > 0);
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
