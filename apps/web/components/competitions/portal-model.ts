import type { PageMeta } from "@ud-nexus/core";

import type { KnownStatus } from "@/components/ui/status";
import {
  PUBLIC_COMPETITION_STATUSES,
  parseCompetitionSort,
  type CompetitionTemplate,
  type OrganizerUnitType,
  type PublicCompetitionStatus,
} from "@/lib/competitions/endpoints";

export interface CompetitionOrganizerUnit {
  readonly id: string;
  readonly name: string;
  readonly unitType: OrganizerUnitType;
  readonly university: {
    readonly id: string;
    readonly code: string;
    readonly name: string;
  };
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
  readonly organizerUnit: CompetitionOrganizerUnit;
}

export interface CompetitionListResponse {
  readonly data: readonly CompetitionCardItem[];
  readonly meta: PageMeta;
}

export type PortalViewMode = "card" | "table";

export interface CompetitionPortalFilters {
  readonly keyword: string;
  readonly status: PublicCompetitionStatus | "";
  readonly organizerUnitId: string;
  readonly field: string;
  readonly sort: string;
  readonly page: number;
  readonly size: number;
  readonly view: PortalViewMode;
}

export const DEFAULT_SORT = "registrationDeadline,asc;title,asc";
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
  keyword: "",
  status: "",
  organizerUnitId: "",
  field: "",
  sort: DEFAULT_SORT,
  page: 1,
  size: DEFAULT_PAGE_SIZE,
  view: "card",
};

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

/**
 * Đọc bộ lọc từ URL query string; bỏ qua giá trị không hợp lệ để tránh lỗi 400 khi gọi API-16.
 */
export function parsePortalFilters(params: Pick<URLSearchParams, "get">): CompetitionPortalFilters {
  const rawKeyword = params.get("keyword")?.trim().slice(0, 100) ?? "";
  const rawStatus = params.get("status")?.trim() ?? "";
  const status = PUBLIC_STATUS_SET.has(rawStatus) ? (rawStatus as PublicCompetitionStatus) : "";
  const rawUnit = params.get("organizerUnitId")?.trim() ?? "";
  const organizerUnitId = UUID_PATTERN.test(rawUnit) ? rawUnit : "";
  const field = params.get("field")?.trim().slice(0, 50) ?? "";
  const rawSort = params.get("sort")?.trim() ?? "";
  const sort = rawSort !== "" && parseCompetitionSort(rawSort) !== null ? rawSort : DEFAULT_SORT;
  const page = parsePositiveInt(params.get("page"), 1, 10_000);
  const size = parsePositiveInt(params.get("size"), DEFAULT_PAGE_SIZE, 100);
  const view: PortalViewMode = params.get("view") === "table" ? "table" : "card";

  return {
    keyword: rawKeyword,
    status,
    organizerUnitId,
    field,
    sort,
    page,
    size,
    view,
  };
}

export function buildPortalSearchParams(filters: CompetitionPortalFilters): URLSearchParams {
  const params = new URLSearchParams();
  if (filters.keyword.trim() !== "") params.set("keyword", filters.keyword.trim());
  if (filters.status !== "") params.set("status", filters.status);
  if (filters.organizerUnitId !== "") params.set("organizerUnitId", filters.organizerUnitId);
  if (filters.field.trim() !== "") params.set("field", filters.field.trim());
  if (filters.sort !== DEFAULT_SORT) params.set("sort", filters.sort);
  if (filters.page > 1) params.set("page", String(filters.page));
  if (filters.size !== DEFAULT_PAGE_SIZE) params.set("size", String(filters.size));
  if (filters.view !== "card") params.set("view", filters.view);
  return params;
}

export function buildCompetitionsApiUrl(filters: CompetitionPortalFilters): string {
  const params = new URLSearchParams();
  params.set("page", String(filters.page));
  params.set("size", String(filters.size));
  if (filters.keyword.trim() !== "") params.set("keyword", filters.keyword.trim());
  if (filters.status !== "") params.set("status", filters.status);
  if (filters.organizerUnitId !== "") params.set("organizerUnitId", filters.organizerUnitId);
  if (filters.field.trim() !== "") params.set("field", filters.field.trim());
  if (filters.sort !== "") params.set("sort", filters.sort);
  return `/api/v1/competitions?${params.toString()}`;
}

export function hasActiveFilters(filters: CompetitionPortalFilters): boolean {
  return (
    filters.keyword.trim() !== "" ||
    filters.status !== "" ||
    filters.organizerUnitId !== "" ||
    filters.field.trim() !== ""
  );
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

const GMT7_TIME_FORMATTER = new Intl.DateTimeFormat("vi-VN", {
  timeZone: "Asia/Ho_Chi_Minh",
  hour: "2-digit",
  minute: "2-digit",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour12: false,
});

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

export function parseApiErrorResponse(status: number, body: unknown): PortalErrorInfo {
  if (typeof body === "object" && body !== null && "error" in body) {
    const err = (body as { error?: unknown }).error;
    if (typeof err === "object" && err !== null) {
      const record = err as Record<string, unknown>;
      const message =
        typeof record.message === "string" && record.message.trim() !== ""
          ? record.message
          : "Không thể tải danh sách cuộc thi.";
      const hint =
        typeof record.hint === "string" && record.hint.trim() !== ""
          ? record.hint
          : "Vui lòng kiểm tra kết nối mạng và thử lại.";
      const correlationId = typeof record.correlationId === "string" ? record.correlationId : null;
      return { message, hint, correlationId };
    }
  }
  return {
    message:
      status >= 500
        ? "Máy chủ đang tạm bận, chưa thể tải danh sách cuộc thi."
        : "Không thể tải danh sách cuộc thi.",
    hint: "Vui lòng thử lại sau ít phút.",
  };
}
