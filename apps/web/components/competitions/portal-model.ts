import type { PageMeta } from "@ud-nexus/core";
import {
  COMPETITION_PHASES,
  COMPETITION_PHASE_STATUSES,
  type CompetitionPhase,
} from "@ud-nexus/core/competition";

import type { KnownStatus } from "@/components/ui/status";
import {
  COMPETITION_GROUP_BY,
  PUBLIC_COMPETITION_STATUSES,
  parseCompetitionSort,
  type CompetitionArchive,
  type CompetitionGroup,
  type CompetitionGroupBy,
  type CompetitionTemplate,
  type OrganizerUnitType,
  type PublicCompetitionStatus,
} from "@/lib/competitions/endpoints";
import { supportReference } from "@/lib/support-reference";
import type { CompetitionAppearance } from "@/lib/competitions/appearance";

export type { CompetitionArchive, CompetitionGroup };

export interface CompetitionOrganizerUnit {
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

export interface CompetitionCardItem {
  readonly id: string;
  readonly slug: string;
  readonly title: string;
  readonly template: CompetitionTemplate;
  readonly status: PublicCompetitionStatus;
  readonly field: string | null;
  readonly registrationDeadline: string;
  readonly interSchoolRequirement: {
    readonly minTeamSize: number;
    readonly maxTeamSize: number;
    readonly minUniversities: number;
  };
  readonly nextDropSessionAt: string | null;
  readonly bannerUrl?: string | null;
  readonly appearance?: CompetitionAppearance;
  readonly organizerUnit: CompetitionOrganizerUnit;
  /** Số liệu cuộc thi đã tổ chức; thiếu hoặc `null` khi chưa công bố kết quả. */
  readonly archive?: CompetitionArchive | null;
}

export interface CompetitionListResponse {
  readonly data: readonly CompetitionCardItem[];
  readonly meta: PageMeta;
  readonly groups?: readonly CompetitionGroup[] | null;
}

export type PortalViewMode = "card" | "table";

export interface CompetitionPortalFilters {
  readonly phase: CompetitionPhase;
  readonly groupBy: CompetitionGroupBy | "";
  readonly keyword: string;
  readonly status: PublicCompetitionStatus | "";
  readonly organizerUnitId: string;
  readonly field: string;
  readonly closingSoon: boolean;
  readonly singleSchool: boolean;
  readonly hasDropSession: boolean;
  readonly sort: string;
  readonly page: number;
  readonly size: number;
  readonly view: PortalViewMode;
}

export const DEFAULT_SORT = "registrationDeadline,asc;title,asc";
/** Cuộc thi đã tổ chức xếp mới nhất trước. */
export const DEFAULT_PAST_SORT = "registrationDeadline,desc;title,asc";

export function defaultSortForPhase(phase: CompetitionPhase): string {
  return phase === "PAST" ? DEFAULT_PAST_SORT : DEFAULT_SORT;
}

export const COMPETITION_PHASE_OPTIONS: readonly {
  readonly value: CompetitionPhase;
  readonly label: string;
}[] = [
  { value: "ONGOING", label: "Đang diễn ra" },
  { value: "PAST", label: "Đã tổ chức" },
];

export const COMPETITION_GROUP_OPTIONS: readonly {
  readonly value: CompetitionGroupBy;
  readonly label: string;
}[] = [
  { value: "UNIT", label: "Đơn vị tổ chức" },
  { value: "FIELD", label: "Lĩnh vực" },
  { value: "YEAR", label: "Năm" },
];
export const DEFAULT_PAGE_SIZE = 20;
export const PAGE_SIZE_OPTIONS = [10, 20, 50] as const;
/** Cửa sổ 72 giờ cuối trước hạn đăng ký để hiển thị thanh tiến trình trên thẻ (giây). */
export const DEADLINE_PROGRESS_WINDOW_SEC = 259_200;

export interface DeadlineProgressState {
  readonly percent: number;
  readonly roundedPercent: number;
  readonly isWarning: boolean;
}

/**
 * Tính trạng thái thanh tiến trình 72 giờ cuối theo số giây còn lại:
 * - Trên 72 giờ (`> 259_200s`) hoặc đã hết hạn (`<= 0s`): trả về `null` (không hiện thanh).
 * - Đúng 72 giờ (`=== 259_200s`): thanh ở `0%`, chưa bật màu cảnh báo.
 * - Dưới 72 giờ (`0 < s < 259_200`): tăng dần theo `100 * (1 - s / 259_200)` và bật cảnh báo.
 */
export function computeDeadlineProgress(remainingSec: number): DeadlineProgressState | null {
  if (!Number.isFinite(remainingSec) || remainingSec <= 0) {
    return null;
  }
  const normalizedSec = Math.trunc(remainingSec);
  if (normalizedSec > DEADLINE_PROGRESS_WINDOW_SEC) {
    return null;
  }
  if (normalizedSec === DEADLINE_PROGRESS_WINDOW_SEC) {
    return { percent: 0, roundedPercent: 0, isWarning: false };
  }
  const percent = Math.min(
    100,
    Math.max(0, 100 * (1 - normalizedSec / DEADLINE_PROGRESS_WINDOW_SEC)),
  );
  return {
    percent,
    roundedPercent: Math.round(percent),
    isWarning: true,
  };
}

export const DEFAULT_PORTAL_FILTERS: CompetitionPortalFilters = {
  phase: "ONGOING",
  groupBy: "",
  keyword: "",
  status: "",
  organizerUnitId: "",
  field: "",
  closingSoon: false,
  singleSchool: false,
  hasDropSession: false,
  sort: DEFAULT_SORT,
  page: 1,
  size: DEFAULT_PAGE_SIZE,
  view: "card",
};

/** Điều kiện hay hỏi nhất của sinh viên; chỉ có nghĩa với cuộc thi đang diễn ra. */
export const QUICK_FILTERS = [
  { key: "closingSoon", label: "Hết hạn trong 7 ngày" },
  { key: "hasDropSession", label: "Sắp có phiên ghép đội" },
  { key: "singleSchool", label: "Đội một trường thi được" },
] as const;

/** Đổi giai đoạn thì bỏ trạng thái và chọn nhanh của giai đoạn cũ. */
export function changePhase(
  filters: CompetitionPortalFilters,
  phase: CompetitionPhase,
): CompetitionPortalFilters {
  return {
    ...filters,
    phase,
    status: "",
    closingSoon: false,
    singleSchool: false,
    hasDropSession: false,
    sort: defaultSortForPhase(phase),
    page: 1,
  };
}

export interface CompetitionStatusOption {
  readonly value: PublicCompetitionStatus;
  readonly label: string;
  readonly badgeStatus: KnownStatus;
}

export const COMPETITION_STATUS_OPTIONS: readonly CompetitionStatusOption[] = [
  { value: "PUBLISHED", label: "Đã công bố", badgeStatus: "PUBLISHED" },
  { value: "JUDGING", label: "Đang chấm điểm", badgeStatus: "JUDGING" },
  { value: "RESULTS_STAGED", label: "Chờ công bố kết quả", badgeStatus: "STAGED" },
  { value: "RESULTS_PUBLISHED", label: "Đã công bố kết quả", badgeStatus: "PUBLISHED" },
  { value: "ARCHIVED", label: "Đã lưu trữ", badgeStatus: "ARCHIVED" },
];

export function statusOptionsForPhase(phase: CompetitionPhase): readonly CompetitionStatusOption[] {
  const statuses: readonly string[] = COMPETITION_PHASE_STATUSES[phase];
  return COMPETITION_STATUS_OPTIONS.filter((option) => statuses.includes(option.value));
}

const STATUS_OPTION_MAP = new Map<PublicCompetitionStatus, CompetitionStatusOption>(
  COMPETITION_STATUS_OPTIONS.map((opt) => [opt.value, opt]),
);

export function describeCompetitionStatus(
  status: PublicCompetitionStatus,
): CompetitionStatusOption {
  return (
    STATUS_OPTION_MAP.get(status) ?? {
      value: status,
      label: "Đã công bố",
      badgeStatus: "PUBLISHED",
    }
  );
}

export const COMPETITION_TEMPLATE_LABELS: Record<CompetitionTemplate, string> = {
  HACKATHON_48H: "Hackathon 48h",
  STARTUP_3_ROUNDS: "Khởi nghiệp 3 vòng",
  DIGITAL_TRANSFORMATION: "Chuyển đổi số",
};

export const COMPETITION_SORT_OPTIONS = [
  { value: "registrationDeadline,asc;title,asc", label: "Hạn đăng ký gần nhất" },
  { value: "registrationDeadline,desc;title,asc", label: "Hạn đăng ký xa nhất" },
  { value: "createdAt,desc", label: "Mới công bố" },
  { value: "title,asc", label: "Tên cuộc thi A–Z" },
  { value: "status,asc;registrationDeadline,asc", label: "Theo trạng thái" },
] as const;

const PUBLIC_STATUS_SET = new Set<string>(PUBLIC_COMPETITION_STATUSES);
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function parsePositiveInt(raw: string | null, fallback: number, max: number): number {
  if (raw === null || !/^\d+$/.test(raw)) return fallback;
  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > max) return fallback;
  return parsed;
}

export function parseGroupBy(raw: string | null): CompetitionGroupBy | "" {
  return COMPETITION_GROUP_BY.find((value) => value === raw) ?? "";
}

/** Liên kết cũ chỉ có `status` vẫn mở đúng giai đoạn chứa trạng thái đó. */
function parsePhase(raw: string | null, status: PublicCompetitionStatus | ""): CompetitionPhase {
  const inferred = COMPETITION_PHASES.find((phase) =>
    (COMPETITION_PHASE_STATUSES[phase] as readonly string[]).includes(status),
  );
  return inferred ?? (raw === "PAST" ? "PAST" : "ONGOING");
}

function readQuickFilters(params: Pick<URLSearchParams, "get">, phase: CompetitionPhase) {
  const isOn = (name: string) => phase === "ONGOING" && params.get(name) === "true";
  return {
    closingSoon: isOn("closingSoon"),
    singleSchool: isOn("singleSchool"),
    hasDropSession: isOn("hasDropSession"),
  };
}

/**
 * Đọc bộ lọc từ URL query string; bỏ qua giá trị không hợp lệ để tránh lỗi 400 khi gọi API-16.
 */
export function parsePortalFilters(params: Pick<URLSearchParams, "get">): CompetitionPortalFilters {
  const rawKeyword = params.get("keyword")?.trim().slice(0, 100) ?? "";
  const rawStatus = params.get("status")?.trim() ?? "";
  const status = PUBLIC_STATUS_SET.has(rawStatus) ? (rawStatus as PublicCompetitionStatus) : "";
  const phase = parsePhase(params.get("phase"), status);
  const rawUnit = params.get("organizerUnitId")?.trim() ?? "";
  const organizerUnitId = UUID_PATTERN.test(rawUnit) ? rawUnit : "";
  const field = params.get("field")?.trim().slice(0, 50) ?? "";
  const rawSort = params.get("sort")?.trim() ?? "";
  const sort =
    rawSort !== "" && parseCompetitionSort(rawSort) !== null ? rawSort : defaultSortForPhase(phase);
  const page = parsePositiveInt(params.get("page"), 1, 10_000);
  const size = parsePositiveInt(params.get("size"), DEFAULT_PAGE_SIZE, 100);
  const view: PortalViewMode = params.get("view") === "table" ? "table" : "card";

  return {
    phase,
    groupBy: parseGroupBy(params.get("groupBy")),
    keyword: rawKeyword,
    status,
    organizerUnitId,
    field,
    ...readQuickFilters(params, phase),
    sort,
    page,
    size,
    view,
  };
}

export function buildPortalSearchParams(filters: CompetitionPortalFilters): URLSearchParams {
  const params = new URLSearchParams();
  if (filters.phase !== "ONGOING") params.set("phase", filters.phase);
  if (filters.groupBy !== "") params.set("groupBy", filters.groupBy);
  if (filters.keyword.trim() !== "") params.set("keyword", filters.keyword.trim());
  if (filters.status !== "") params.set("status", filters.status);
  if (filters.organizerUnitId !== "") params.set("organizerUnitId", filters.organizerUnitId);
  if (filters.field.trim() !== "") params.set("field", filters.field.trim());
  for (const { key } of QUICK_FILTERS) if (filters[key]) params.set(key, "true");
  if (filters.sort !== defaultSortForPhase(filters.phase)) params.set("sort", filters.sort);
  if (filters.page > 1) params.set("page", String(filters.page));
  if (filters.size !== DEFAULT_PAGE_SIZE) params.set("size", String(filters.size));
  if (filters.view !== "card") params.set("view", filters.view);
  return params;
}

export function buildCompetitionsApiUrl(filters: CompetitionPortalFilters, group?: string): string {
  const params = new URLSearchParams();
  params.set("phase", filters.phase);
  if (filters.groupBy !== "") params.set("groupBy", filters.groupBy);
  if (group !== undefined) params.set("group", group);
  params.set("page", String(filters.page));
  params.set("size", String(filters.size));
  if (filters.keyword.trim() !== "") params.set("keyword", filters.keyword.trim());
  if (filters.status !== "") params.set("status", filters.status);
  if (filters.organizerUnitId !== "") params.set("organizerUnitId", filters.organizerUnitId);
  if (filters.field.trim() !== "") params.set("field", filters.field.trim());
  for (const { key } of QUICK_FILTERS) if (filters[key]) params.set(key, "true");
  if (filters.sort !== "") params.set("sort", filters.sort);
  return `/api/v1/competitions?${params.toString()}`;
}

export function countActiveFilters(filters: CompetitionPortalFilters): number {
  const { keyword, status, organizerUnitId, field } = filters;
  return (
    [keyword, status, organizerUnitId, field].filter((value) => value.trim() !== "").length +
    QUICK_FILTERS.filter(({ key }) => filters[key]).length
  );
}

export function hasActiveFilters(filters: CompetitionPortalFilters): boolean {
  return countActiveFilters(filters) > 0;
}

export function formatInterSchoolText(req: CompetitionCardItem["interSchoolRequirement"]): string {
  const schoolText =
    req.minUniversities >= 2
      ? `Bắt buộc ≥ ${req.minUniversities} trường`
      : "Không bắt buộc liên trường";
  const teamText =
    req.minTeamSize === req.maxTeamSize
      ? `Quy mô ${req.minTeamSize} thành viên`
      : `Quy mô ${req.minTeamSize}–${req.maxTeamSize} thành viên`;
  return `${schoolText} · ${teamText}`;
}

export function formatArchiveCounts(archive: CompetitionArchive): string {
  return `${archive.teams} đội · ${archive.students} sinh viên · ${archive.universities} trường`;
}

export function formatAwards(awards: CompetitionArchive["awards"]): string {
  if (awards.length === 0) return "Chưa công bố giải";
  return awards.map(({ awardTitle, teamName }) => `${awardTitle}: ${teamName}`).join(" · ");
}

const GMT7_TIME_FORMATTER = new Intl.DateTimeFormat("vi-VN", {
  timeZone: "Asia/Ho_Chi_Minh",
  hour: "2-digit",
  minute: "2-digit",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour12: false,
});

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

export function formatDateTimeGmt7(isoString: string | null): string | null {
  if (isoString === null) return null;
  const ms = Date.parse(isoString);
  if (!Number.isFinite(ms)) return null;
  return `${GMT7_TIME_FORMATTER.format(new Date(ms))} (GMT+7)`;
}

export interface PortalErrorInfo {
  readonly message: string;
  readonly hint?: string;
  readonly correlationId?: string | null;
}

/** API trả lỗi phẳng (`message`, `hint`…); vẫn nhận dạng bọc trong `error`. */
export function parseApiErrorResponse(status: number, body: unknown): PortalErrorInfo {
  const nested = isRecord(body) && isRecord(body.error) ? body.error : body;
  if (isRecord(nested) && typeof nested.message === "string" && nested.message.trim() !== "") {
    return {
      message: nested.message,
      hint:
        typeof nested.hint === "string" && nested.hint.trim() !== ""
          ? nested.hint
          : "Vui lòng kiểm tra kết nối mạng và thử lại.",
      correlationId: supportReference(nested, status),
    };
  }
  return {
    message:
      status >= 500
        ? "Máy chủ đang tạm bận, chưa thể tải danh sách cuộc thi."
        : "Không thể tải danh sách cuộc thi.",
    hint: "Vui lòng thử lại sau ít phút.",
  };
}
