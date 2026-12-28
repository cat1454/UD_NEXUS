import type { AppearanceAsset, CompetitionAppearance } from "@/lib/competitions/appearance";
import { supportReference } from "@/lib/support-reference";

export type OrganizerApiErrorBody = {
  readonly statusCode: number;
  readonly errorCode: string;
  readonly message: string;
  readonly hint: string;
  readonly correlationId?: string;
};

export class OrganizerApiError extends Error {
  constructor(readonly body: OrganizerApiErrorBody) {
    super(body.message);
    this.name = "OrganizerApiError";
  }
}

export interface OrganizerCompetitionDetail {
  readonly id: string;
  readonly slug: string;
  readonly title: string;
  readonly template: string;
  readonly status: string;
  readonly field: string | null;
  readonly registrationDeadline: string;
  readonly teamSizeMin: number;
  readonly teamSizeMax: number;
  readonly minUniversities: number;
  readonly contactEmail: string | null;
  readonly prizeStructure: string | null;
  readonly eligibilitySummary: string | null;
  readonly dropPrompt: string | null;
  readonly dropQuestions: readonly string[];
  readonly rulesFileUploaded: boolean;
  readonly bannerUploaded: boolean;
  readonly appearance: CompetitionAppearance;
  readonly rounds: readonly {
    readonly id: string;
    readonly seq: number;
    readonly name: string;
    readonly status: string;
    readonly opensAt: string;
    readonly deadlineAt: string;
    readonly judgingDeadlineAt: string | null;
    readonly resultsPublishedAt: string | null;
    readonly mentoringEnabled: boolean;
    readonly mentorSessionsPerTeam: number | null;
    readonly extensionCount?: number;
  }[];
  readonly rubric: readonly {
    readonly id: string;
    readonly name: string;
    readonly description: string | null;
    readonly priority: number;
    readonly displayOrder: number;
  }[];
  readonly dropSchedule: readonly {
    readonly id: string;
    readonly startsAt: string;
    readonly batch: number;
    readonly status: string;
  }[];
}

export interface PublicCompetitionExtensionState {
  readonly rounds: readonly { readonly id: string; readonly extensionCount: number }[];
}

export interface MonitoredTeam {
  readonly teamId: string;
  readonly name: string;
  readonly teamStatus: string;
  readonly group: "DRAFT_NOT_SUBMITTED" | "NOT_INTER_SCHOOL" | "SUBMITTED";
  readonly memberCount: number;
  readonly universityCount: number;
  readonly reasons: readonly string[];
  readonly submissionStatus: string | null;
  readonly createdAt: string;
}

export interface PaginatedResponse<T> {
  readonly data: readonly T[];
  readonly meta: {
    readonly page: number;
    readonly size: number;
    readonly total: number;
    readonly totalPages: number;
  };
}

export interface ReminderResult {
  readonly recipientCount: number;
}

let cachedCsrfToken: string | null = null;

function apiError(
  status: number,
  value: unknown,
  correlationHeader: string | null,
): OrganizerApiError {
  const data =
    typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
  return new OrganizerApiError({
    statusCode: typeof data.statusCode === "number" ? data.statusCode : status,
    errorCode: typeof data.errorCode === "string" ? data.errorCode : "INTERNAL_ERROR",
    message: typeof data.message === "string" ? data.message : `Yêu cầu thất bại (mã ${status}).`,
    hint: typeof data.hint === "string" ? data.hint : "Tải lại trang rồi thử lại.",
    correlationId: supportReference(data, status, correlationHeader),
  });
}

async function getCsrfToken(forceRefresh = false): Promise<string> {
  if (!forceRefresh && cachedCsrfToken !== null) return cachedCsrfToken;
  let response: Response;
  try {
    response = await fetch("/api/v1/auth/session", {
      credentials: "same-origin",
      cache: "no-store",
      headers: { accept: "application/json" },
    });
  } catch {
    throw new OrganizerApiError({
      statusCode: 0,
      errorCode: "NETWORK_ERROR",
      message: "Không thể kết nối tới máy chủ.",
      hint: "Kiểm tra kết nối mạng rồi thử lại.",
    });
  }
  const data: unknown = await response.json().catch(() => null);
  if (!response.ok) throw apiError(response.status, data, response.headers.get("x-correlation-id"));
  const token = (data as { csrfToken?: unknown } | null)?.csrfToken;
  if (typeof token !== "string" || token.trim() === "") {
    throw new OrganizerApiError({
      statusCode: 500,
      errorCode: "INVALID_RESPONSE",
      message: "Không lấy được mã bảo mật phiên làm việc.",
      hint: "Tải lại trang hoặc đăng nhập lại.",
    });
  }
  cachedCsrfToken = token;
  return token;
}

async function request<T>(
  path: string,
  options: {
    readonly method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
    readonly body?: unknown;
    readonly formData?: FormData;
    readonly headers?: HeadersInit;
    readonly noContent?: boolean;
  } = {},
): Promise<T> {
  const method = options.method ?? "GET";
  const mutating = method !== "GET";
  const execute = async (csrfToken: string | null) => {
    const headers = new Headers({
      accept: "application/json",
      ...Object.fromEntries(new Headers(options.headers)),
    });
    if (options.body !== undefined) headers.set("content-type", "application/json");
    if (csrfToken !== null) headers.set("x-csrf-token", csrfToken);
    return fetch(path, {
      method,
      credentials: "same-origin",
      cache: "no-store",
      headers,
      body:
        options.formData ?? (options.body === undefined ? undefined : JSON.stringify(options.body)),
    });
  };

  let csrfToken = mutating ? await getCsrfToken() : null;
  let response: Response;
  try {
    response = await execute(csrfToken);
  } catch {
    throw new OrganizerApiError({
      statusCode: 0,
      errorCode: "NETWORK_ERROR",
      message: "Không thể kết nối tới máy chủ.",
      hint: "Kiểm tra kết nối mạng rồi thử lại.",
    });
  }

  let data: unknown = options.noContent ? null : await response.json().catch(() => null);
  if (
    mutating &&
    response.status === 403 &&
    (data as { errorCode?: unknown } | null)?.errorCode === "CSRF_INVALID"
  ) {
    cachedCsrfToken = null;
    csrfToken = await getCsrfToken(true);
    try {
      response = await execute(csrfToken);
    } catch {
      throw new OrganizerApiError({
        statusCode: 0,
        errorCode: "NETWORK_ERROR",
        message: "Không thể kết nối tới máy chủ.",
        hint: "Kiểm tra kết nối mạng rồi thử lại.",
      });
    }
    data = options.noContent ? null : await response.json().catch(() => null);
  }
  if (!response.ok) {
    if (response.status === 401) cachedCsrfToken = null;
    throw apiError(response.status, data, response.headers.get("x-correlation-id"));
  }
  return data as T;
}

export function getOrganizerCompetition(id: string): Promise<OrganizerCompetitionDetail> {
  return request(`/api/v1/organizer/competitions/${encodeURIComponent(id)}`);
}

export function getPublicCompetitionExtensionState(
  slug: string,
): Promise<PublicCompetitionExtensionState> {
  return request(`/api/v1/competitions/${encodeURIComponent(slug)}`);
}

/** API-84: thay lịch Phiên ghép đội; cuộc thi đã phát hành thì bắt buộc có lý do. */
export function updateDropSchedule(
  id: string,
  body: { readonly dropSchedule: readonly { startsAt: string }[]; readonly reason?: string },
): Promise<unknown> {
  return request(`/api/v1/organizer/competitions/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body,
  });
}

export function updateOrganizerCompetition(
  id: string,
  body: {
    readonly title: string;
    readonly field: string | null;
    readonly teamSizeMin: number;
    readonly teamSizeMax: number;
    readonly minUniversities: number;
    readonly contactEmail?: string | null;
    readonly prizeStructure?: string | null;
    readonly eligibilitySummary?: string | null;
  },
): Promise<unknown> {
  return request(`/api/v1/organizer/competitions/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body,
  });
}

export function uploadOrganizerBanner(
  id: string,
  file: File,
): Promise<{ readonly uploaded: true; readonly bannerUrl: string }> {
  const formData = new FormData();
  formData.set("file", file);
  return request(`/api/v1/organizer/competitions/${encodeURIComponent(id)}/banner`, {
    method: "PUT",
    formData,
  });
}

export function updateCompetitionAppearance(
  id: string,
  body: Pick<CompetitionAppearance, "themeColor" | "prizeEmblem">,
): Promise<CompetitionAppearance> {
  return request(`/api/v1/organizer/competitions/${encodeURIComponent(id)}/appearance`, {
    method: "PUT",
    body,
  });
}

export function uploadAppearanceAsset(
  id: string,
  asset: AppearanceAsset,
  file: File,
): Promise<CompetitionAppearance> {
  const formData = new FormData();
  formData.set("file", file);
  return request(`/api/v1/organizer/competitions/${encodeURIComponent(id)}/appearance/${asset}`, {
    method: "PUT",
    formData,
  });
}

export function deleteAppearanceAsset(id: string, asset: AppearanceAsset): Promise<void> {
  return request(`/api/v1/organizer/competitions/${encodeURIComponent(id)}/appearance/${asset}`, {
    method: "DELETE",
    noContent: true,
  });
}

export function deleteOrganizerBanner(id: string): Promise<void> {
  return request(`/api/v1/organizer/competitions/${encodeURIComponent(id)}/banner`, {
    method: "DELETE",
    noContent: true,
  });
}

export function uploadOrganizerRules(id: string, file: File): Promise<{ readonly uploaded: true }> {
  const formData = new FormData();
  formData.set("file", file);
  return request(`/api/v1/organizer/competitions/${encodeURIComponent(id)}/rules-file`, {
    method: "PUT",
    formData,
  });
}

export function publishOrganizerCompetition(id: string): Promise<unknown> {
  return request(`/api/v1/organizer/competitions/${encodeURIComponent(id)}/publish`, {
    method: "POST",
  });
}

export function archiveOrganizerCompetition(id: string): Promise<unknown> {
  return request(`/api/v1/organizer/competitions/${encodeURIComponent(id)}/archive`, {
    method: "POST",
  });
}

export function deleteOrganizerCompetition(id: string): Promise<void> {
  return request(`/api/v1/organizer/competitions/${encodeURIComponent(id)}`, {
    method: "DELETE",
    noContent: true,
  });
}

export function updateOrganizerRoundStatus(roundId: string, status: string): Promise<unknown> {
  return request(`/api/v1/organizer/rounds/${encodeURIComponent(roundId)}/status`, {
    method: "PATCH",
    body: { status },
  });
}

export function deleteOrganizerRound(roundId: string): Promise<void> {
  return request(`/api/v1/organizer/rounds/${encodeURIComponent(roundId)}`, {
    method: "DELETE",
    noContent: true,
  });
}

export function extendOrganizerRound(
  roundId: string,
  reason: string,
): Promise<{ readonly newDeadlineAt: string }> {
  return request(`/api/v1/organizer/rounds/${encodeURIComponent(roundId)}/extensions`, {
    method: "POST",
    body: { reason },
  });
}

export function listMonitoredTeams(
  competitionId: string,
  query: {
    readonly page: number;
    readonly size: number;
    readonly group?: string;
    readonly roundId?: string;
    readonly keyword?: string;
    readonly sort: "name,asc" | "name,desc" | "createdAt,asc" | "createdAt,desc";
  },
): Promise<PaginatedResponse<MonitoredTeam>> {
  const params = new URLSearchParams({
    page: String(query.page),
    size: String(query.size),
    sort: query.sort,
  });
  if (query.group) params.set("group", query.group);
  if (query.roundId) params.set("roundId", query.roundId);
  if (query.keyword) params.set("keyword", query.keyword);
  return request(
    `/api/v1/organizer/competitions/${encodeURIComponent(competitionId)}/teams?${params}`,
  );
}

export function sendTeamReminder(
  competitionId: string,
  body: {
    readonly group: MonitoredTeam["group"];
    readonly roundId?: string;
    readonly message?: string;
  },
  idempotencyKey: string,
): Promise<ReminderResult> {
  return request(`/api/v1/organizer/competitions/${encodeURIComponent(competitionId)}/reminders`, {
    method: "POST",
    body,
    headers: { "Idempotency-Key": idempotencyKey },
  });
}
