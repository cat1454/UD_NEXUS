// Logic thuần của SC-29 (T-184): hợp đồng dữ liệu API-101..104 phía client (khớp T-064, T-065), đọc phản hồi, giờ hẹn theo
// Asia/Ho_Chi_Minh và dựng thân yêu cầu lưu dự thảo. Không phụ thuộc React để test bằng Vitest.
// Màn hình không tự tính lại xếp hạng: thứ hạng và cờ đồng điểm đều lấy nguyên từ backend (QT9).
import {
  RANKED_AWARD_TITLES,
  rankedAwardFromTitle,
  selectionExceptions,
} from "@ud-nexus/core/judging";
import { z } from "zod";
import { isRecord } from "@/lib/is-record";
import { supportReference } from "@/lib/support-reference";

export const ROUND_TIME_ZONE = "Asia/Ho_Chi_Minh";
/** Việt Nam không có giờ mùa hè nên độ lệch cố định +07:00 quanh năm. */
const ROUND_UTC_OFFSET_MS = 7 * 60 * 60 * 1000;
export const CSRF_HEADER = "x-csrf-token";
export const IDEMPOTENCY_HEADER = "idempotency-key";
export const SESSION_API_PATH = "/api/v1/auth/session";

export const OUTCOMES = ["AWARDED", "ADVANCED", "ELIMINATED"] as const;
export type Outcome = (typeof OUTCOMES)[number];

export const OUTCOME_LABELS: Readonly<Record<Outcome, string>> = {
  AWARDED: "Đạt giải",
  ADVANCED: "Đi tiếp",
  ELIMINATED: "Dừng ở vòng này",
};

/** Giải xếp hạng (#359): Nhất, Nhì, Ba. Giải khác thì BTC tự đặt tên. */
export const MEDALS = ["GOLD", "SILVER", "BRONZE"] as const;
export type Medal = (typeof MEDALS)[number];
export const AWARDS = [...MEDALS, "OTHER"] as const;
export type Award = (typeof AWARDS)[number];
export const AWARD_LABELS: Readonly<Record<Award, string>> = {
  ...RANKED_AWARD_TITLES,
  OTHER: "Giải khác",
};

export const MAX_TEXT_LENGTH = 1000;
/** API-102 giới hạn `awardTitle` 100 ký tự. */
export const MAX_AWARD_TITLE_LENGTH = 100;

export const rankingsPath = (roundId: string) =>
  `/api/v1/organizer/rounds/${encodeURIComponent(roundId)}/rankings`;
export const resultsPath = (roundId: string) =>
  `/api/v1/organizer/rounds/${encodeURIComponent(roundId)}/results`;
export const previewPath = (roundId: string) => `${resultsPath(roundId)}/preview`;
export const publishPath = (roundId: string) => `${resultsPath(roundId)}/publish`;

// ---- Hợp đồng phản hồi -------------------------------------------------------------------------
// API-103 trả cả hai mốc để khôi phục trạng thái sau khi tải lại.
export type ResultsStatus = "NONE" | "STAGED" | "SCHEDULED" | "PUBLISHED";

/** API-101: bảng xếp hạng tạm và các nhóm vẫn đồng điểm sau khi so từng tiêu chí. */
export const summarySchema = z.object({
  state: z.enum(["DRAFT", "PENDING_APPROVAL", "APPROVED", "RETURNED"]),
  version: z.number(),
  chairId: z.string().nullable(),
  final: z.boolean(),
  reason: z.string().nullable(),
  returnReason: z.string().nullable(),
  scheduledAt: z.string().nullable(),
  publishedAt: z.string().nullable().optional(),
  valid: z.boolean(),
});
export type CouncilSummary = z.infer<typeof summarySchema>;
export const rankingsApiSchema = z.object({
  council: summarySchema.optional(),
  data: z.array(
    z.object({
      teamId: z.string().min(1),
      teamName: z.string(),
      averageScore: z.number(),
      rank: z.number().int().positive(),
      tieNeedsDecision: z.boolean(),
    }),
  ),
  tieGroups: z.array(
    z.object({
      rank: z.number().int().positive(),
      teamIds: z.array(z.string().min(1)).min(2),
      orderedTeamIds: z.array(z.string()).optional(),
      reason: z.string().optional(),
    }),
  ),
});
export type RankingsApi = z.infer<typeof rankingsApiSchema>;

const publicItemSchema = z.object({
  teamId: z.string().min(1),
  teamName: z.string(),
  outcome: z.enum(["AWARDED", "ADVANCED"]),
  awardTitle: z.string().nullable(),
  medal: z.enum(MEDALS).nullish(),
  publicSummary: z.string().nullable(),
});
const privateItemSchema = z.object({
  resultId: z.string().min(1),
  teamId: z.string().min(1),
  teamName: z.string(),
  outcome: z.enum(OUTCOMES),
  awardTitle: z.string().nullable(),
  medal: z.enum(MEDALS).nullish(),
  councilComment: z.string().nullable(),
});
export type PublicPreviewItem = z.infer<typeof publicItemSchema>;
export type PrivatePreviewItem = z.infer<typeof privateItemSchema>;

/** API-103: hai lớp của bản Dự thảo đã lưu; `stale` khi điểm đã đổi sau lần lưu gần nhất. */
export const previewResponseSchema = z.object({
  stale: z.boolean(),
  publishAt: z.iso.datetime().nullish(),
  publishedAt: z.iso.datetime().nullish(),
  publicLayer: z.array(publicItemSchema),
  privateLayer: z.array(privateItemSchema),
});
export type PreviewResponse = z.infer<typeof previewResponseSchema>;

export interface SavedDraft {
  readonly outcome: Outcome;
  readonly awardTitle: string | null;
  readonly medal: Medal | null;
  readonly councilComment: string | null;
  readonly publicSummary: string | null;
}

export interface RankingItem {
  readonly teamId: string;
  readonly teamName: string;
  readonly rank: number;
  readonly averageScore: number;
  readonly tieNeedsDecision: boolean;
  readonly draft: SavedDraft | null;
}

export interface TieGroup {
  readonly orderedTeamIds?: readonly string[] | undefined;
  readonly reason?: string | undefined;
  readonly rank: number;
  readonly teamIds: readonly string[];
}

/** Dữ liệu màn hình ghép từ API-101 và API-103. */
export interface RankingsResponse {
  readonly resultsStatus: "NONE" | "STAGED";
  readonly isStale: boolean;
  readonly tieNeedsDecision: boolean;
  readonly tieGroups: readonly TieGroup[];
  readonly rankings: readonly RankingItem[];
}

/**
 * Ghép dự thảo đã lưu (API-103) vào bảng xếp hạng (API-101). Lớp 2 có đủ mọi đội; lớp 1 chỉ có
 * `publicSummary` của đội đạt giải hoặc đi tiếp. API-101 có thể trả quyết định phá hòa nội bộ cho BTC.
 */
export function buildBoard(
  rankings: RankingsApi,
  preview: PreviewResponse | null,
): RankingsResponse {
  const privateByTeam = new Map((preview?.privateLayer ?? []).map((row) => [row.teamId, row]));
  const publicByTeam = new Map((preview?.publicLayer ?? []).map((row) => [row.teamId, row]));
  return {
    resultsStatus: privateByTeam.size > 0 ? "STAGED" : "NONE",
    isStale: preview?.stale ?? false,
    tieNeedsDecision:
      rankings.tieGroups.length > 0 || rankings.data.some((row) => row.tieNeedsDecision),
    tieGroups: rankings.tieGroups,
    rankings: rankings.data.map((row) => {
      const saved = privateByTeam.get(row.teamId);
      return {
        ...row,
        draft: saved
          ? {
              outcome: saved.outcome,
              awardTitle: saved.awardTitle,
              medal: saved.medal ?? null,
              councilComment: saved.councilComment,
              publicSummary: publicByTeam.get(row.teamId)?.publicSummary ?? null,
            }
          : null,
      };
    }),
  };
}

const publishResponseSchema = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("PUBLISHED"),
    roundId: z.uuid(),
    publishedAt: z.iso.datetime(),
    resultCount: z.int().min(1),
  }),
  z.object({ status: z.literal("SCHEDULED"), roundId: z.uuid(), publishAt: z.iso.datetime() }),
]);

// ---- Lỗi -------------------------------------------------------------------------------------

export interface Problem {
  readonly errorCode?: string;
  readonly message: string;
  readonly hint: string;
  readonly correlationId?: string;
}

export const NETWORK_PROBLEM: Problem = {
  errorCode: "NETWORK_ERROR",
  message: "Không kết nối được tới máy chủ.",
  hint: "Kiểm tra kết nối mạng rồi thử lại.",
};

const UNEXPECTED_PROBLEM: Problem = {
  message: "Máy chủ trả về dữ liệu không đọc được.",
  hint: "Tải lại trang rồi thử lại.",
};

/** Đọc thân lỗi chuẩn của API (`errorCode`, `message`, `hint`, `correlationId`). */
export function parseProblem(body: unknown, status?: number): Problem {
  if (!isRecord(body) || typeof body.message !== "string" || typeof body.hint !== "string") {
    return UNEXPECTED_PROBLEM;
  }
  return {
    ...(typeof body.errorCode === "string" ? { errorCode: body.errorCode } : {}),
    message: body.message,
    hint: body.hint,
    correlationId: supportReference(body, status),
  };
}

export type Loaded<T> =
  | { readonly kind: "ok"; readonly data: T }
  | { readonly kind: "unauthenticated" }
  | { readonly kind: "not-found" }
  | { readonly kind: "error"; readonly problem: Problem };

/** Phân loại phản hồi GET: 401 cần đăng nhập, 404 gộp cả "không thuộc phạm vi" (QT10). */
export function classifyLoad<T>(status: number, body: unknown, schema: z.ZodType<T>): Loaded<T> {
  if (status === 401) return { kind: "unauthenticated" };
  if (status === 404 && (!isRecord(body) || body.errorCode !== "RESULTS_NOT_PUBLISHED")) {
    return { kind: "not-found" };
  }
  if (status !== 200) return { kind: "error", problem: parseProblem(body, status) };
  const parsed = schema.safeParse(body);
  return parsed.success
    ? { kind: "ok", data: parsed.data }
    : { kind: "error", problem: UNEXPECTED_PROBLEM };
}

/**
 * API-104 (#65) trả 409 khi điểm của vòng chưa chốt: còn bảng điểm mở khóa qua API-100, điểm không đủ
 * để xếp hạng hoặc Dự thảo đã cũ. Áp dụng cho cả công bố ngay và hẹn giờ. So theo chuỗi `errorCode`
 * vì mã này chưa có trong `@ud-nexus/core` trên develop.
 */
export const SCORES_NOT_FINALIZED = "SCORES_NOT_FINALIZED";
const SCORES_NOT_FINALIZED_MESSAGE = "Điểm của vòng chưa chốt nên chưa thể công bố kết quả.";
const SCORES_NOT_FINALIZED_HINT =
  "Khóa lại các bảng điểm đã mở, lưu lại Kết quả Dự thảo rồi công bố hoặc hẹn giờ lại.";

export type PublishOutcome =
  | { readonly kind: "published"; readonly publishedAt: string }
  | { readonly kind: "scheduled"; readonly publishAt: string }
  | { readonly kind: "unknown"; readonly problem: Problem }
  | { readonly kind: "already-published"; readonly problem: Problem }
  | { readonly kind: "scores-not-finalized"; readonly problem: Problem }
  | { readonly kind: "unauthenticated" }
  | { readonly kind: "failed"; readonly problem: Problem };

/** Phân loại phản hồi API-104: 200 công bố ngay, 202 đã hẹn giờ; không suy ra rollback từ phản hồi không hợp lệ. */
export function classifyPublish(status: number, body: unknown, roundId: string): PublishOutcome {
  if (status === 401) return { kind: "unauthenticated" };
  if (status === 200 || status === 202) {
    const parsed = publishResponseSchema.safeParse(body);
    if (parsed.success && parsed.data.roundId === roundId) {
      if (status === 200 && parsed.data.status === "PUBLISHED") {
        return { kind: "published", publishedAt: parsed.data.publishedAt };
      }
      if (status === 202 && parsed.data.status === "SCHEDULED") {
        return { kind: "scheduled", publishAt: parsed.data.publishAt };
      }
    }
    return { kind: "unknown", problem: UNEXPECTED_PROBLEM };
  }
  const problem = parseProblem(body, status);
  if (!problem.errorCode || problem.errorCode === "CONFLICT" || status >= 502) {
    return { kind: "unknown", problem };
  }
  if (status === 409 && problem.errorCode === "RESULTS_ALREADY_PUBLISHED") {
    return { kind: "already-published", problem };
  }
  if (status === 409 && problem.errorCode === SCORES_NOT_FINALIZED) {
    return {
      kind: "scores-not-finalized",
      problem: {
        errorCode: SCORES_NOT_FINALIZED,
        message: SCORES_NOT_FINALIZED_MESSAGE,
        hint: SCORES_NOT_FINALIZED_HINT,
      },
    };
  }
  return { kind: "failed", problem };
}

export type SaveOutcome =
  | { readonly kind: "saved" }
  | { readonly kind: "unauthenticated" }
  | { readonly kind: "already-published"; readonly problem: Problem }
  | { readonly kind: "failed"; readonly problem: Problem };

export function classifySave(status: number, body: unknown): SaveOutcome {
  if (status === 401) return { kind: "unauthenticated" };
  if (status === 200) return { kind: "saved" };
  const problem = parseProblem(body, status);
  if (status === 409 && problem.errorCode === "RESULTS_ALREADY_PUBLISHED") {
    return { kind: "already-published", problem };
  }
  return { kind: "failed", problem };
}

// ---- Giờ hẹn theo Asia/Ho_Chi_Minh ------------------------------------------------------------

const LOCAL_INPUT = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;

/**
 * Ô `datetime-local` (không có múi giờ) hiểu là giờ Việt Nam, không phụ thuộc múi giờ máy.
 * Trả `null` khi chuỗi sai định dạng hoặc ngày không tồn tại (31/02).
 */
export function parseVietnamInput(value: string): Date | null {
  const match = LOCAL_INPUT.exec(value.trim());
  if (match === null) return null;
  const [, year, month, day, hour, minute] = match.map(Number) as [
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  const utcMs = Date.UTC(year, month - 1, day, hour, minute) - ROUND_UTC_OFFSET_MS;
  const date = new Date(utcMs);
  // Date.UTC tự đẩy ngày tràn (31/02 thành 03/03): đối chiếu lại để từ chối.
  const back = new Date(utcMs + ROUND_UTC_OFFSET_MS);
  const isSame =
    back.getUTCFullYear() === year &&
    back.getUTCMonth() === month - 1 &&
    back.getUTCDate() === day &&
    back.getUTCHours() === hour &&
    back.getUTCMinutes() === minute;
  return isSame ? date : null;
}

/** ISO-8601 UTC gửi API-104 từ ô nhập giờ Việt Nam, hoặc `null` khi không hợp lệ. */
export function toPublishAtIso(value: string): string | null {
  return parseVietnamInput(value)?.toISOString() ?? null;
}

/** Giá trị `datetime-local` (giờ Việt Nam) cho một thời điểm, dùng làm giá trị tối thiểu. */
export function toVietnamInput(date: Date): string {
  return new Date(date.getTime() + ROUND_UTC_OFFSET_MS).toISOString().slice(0, 16);
}

const displayFormatter = new Intl.DateTimeFormat("vi-VN", {
  timeZone: ROUND_TIME_ZONE,
  hour: "2-digit",
  minute: "2-digit",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hourCycle: "h23",
});

/** "20:00 20/01/2027 (GMT+7)" theo giờ Việt Nam. */
export function formatVietnamTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "không rõ thời điểm";
  const parts = Object.fromEntries(
    displayFormatter.formatToParts(date).map((part) => [part.type, part.value]),
  ) as Record<string, string>;
  return `${parts.hour}:${parts.minute} ${parts.day}/${parts.month}/${parts.year} (GMT+7)`;
}

export const SCHEDULE_MIN_LEAD_MS = 60_000;

export type ScheduleCheck =
  | { readonly kind: "ok"; readonly publishAt: string }
  | { readonly kind: "invalid"; readonly message: string };

export function checkSchedule(value: string, now: Date): ScheduleCheck {
  if (value.trim() === "") {
    return { kind: "invalid", message: "Chọn ngày và giờ công bố (giờ Việt Nam, GMT+7)." };
  }
  const date = parseVietnamInput(value);
  if (date === null) return { kind: "invalid", message: "Ngày giờ không hợp lệ." };
  if (date.getTime() < now.getTime() + SCHEDULE_MIN_LEAD_MS) {
    return { kind: "invalid", message: "Giờ hẹn phải ở tương lai, cách bây giờ ít nhất 1 phút." };
  }
  return { kind: "ok", publishAt: date.toISOString() };
}

// ---- Bản nháp ---------------------------------------------------------------------------------

export interface DraftRow {
  readonly outcome: Outcome | "";
  readonly award: Award | "";
  /** Chỉ dùng khi `award` là OTHER. */
  readonly awardTitle: string;
  readonly councilComment: string;
  readonly publicSummary: string;
}

/** Các đội cần giải trình, cùng quy tắc với API-102; `order` đã xếp theo thứ hạng sau phá hòa. */
export function draftExceptions(
  order: readonly { readonly teamId: string }[],
  rows: Readonly<Record<string, DraftRow>>,
): string[] {
  return selectionExceptions(
    order.map(({ teamId }, index) => ({
      teamId,
      rank: index + 1,
      outcome: rows[teamId]?.outcome ?? "",
      medal: rows[teamId]?.award ?? "",
    })),
  );
}

export const EMPTY_DRAFT: DraftRow = {
  outcome: "",
  award: "",
  awardTitle: "",
  councilComment: "",
  publicSummary: "",
};

export interface TieDraft {
  readonly teamIds: readonly string[];
  readonly orderedTeamIds: readonly string[];
  readonly reason: string;
}

/** Dự thảo lưu trước khi gộp hai ô có thể chỉ có tên tự gõ, ví dụ "Giải nhất" mà chưa có mức giải. */
function awardFrom(
  medal: Medal | null,
  title: string | null,
): Pick<DraftRow, "award" | "awardTitle"> {
  if (medal === null && !title) return { award: "", awardTitle: "" };
  const ranked = medal ?? rankedAwardFromTitle(title ?? "");
  return ranked ? { award: ranked, awardTitle: "" } : { award: "OTHER", awardTitle: title ?? "" };
}

export function draftRowsFrom(data: RankingsResponse): Readonly<Record<string, DraftRow>> {
  return Object.fromEntries(
    data.rankings.map((item) => [
      item.teamId,
      item.draft
        ? {
            outcome: item.draft.outcome,
            ...awardFrom(item.draft.medal, item.draft.awardTitle),
            councilComment: item.draft.councilComment ?? "",
            publicSummary: item.draft.publicSummary ?? "",
          }
        : EMPTY_DRAFT,
    ]),
  );
}

/** Khôi phục thứ tự đã lưu nếu nhóm hòa còn khớp. */
export function tieDraftsFrom(data: RankingsResponse): readonly TieDraft[] {
  return data.tieGroups.map((group) => ({
    teamIds: group.teamIds,
    orderedTeamIds: group.orderedTeamIds ?? group.teamIds,
    reason: group.reason ?? "",
  }));
}

function awardProblem({ award, awardTitle }: DraftRow): string | null {
  if (award === "") return "Chọn giải khi chọn Đạt giải.";
  if (award !== "OTHER") return null;
  if (awardTitle.trim() === "") return "Nhập tên giải khác.";
  const ranked = rankedAwardFromTitle(awardTitle);
  return ranked ? `Chọn "${AWARD_LABELS[ranked]}" trong danh sách thay vì tự gõ.` : null;
}

/** Nhóm đồng điểm còn thiếu lý do: cờ `tieNeedsDecision` của backend quyết định có bắt buộc hay không. */
export function validateDraft(
  data: RankingsResponse,
  rows: Readonly<Record<string, DraftRow>>,
  ties: readonly TieDraft[],
): Readonly<Record<string, string>> {
  const errors: Record<string, string> = {};
  for (const item of data.rankings) {
    const row = rows[item.teamId] ?? EMPTY_DRAFT;
    if (row.outcome === "") errors[`outcome:${item.teamId}`] = "Chọn kết quả cho đội này.";
    if (row.outcome === "AWARDED") {
      const problem = awardProblem(row);
      if (problem) errors[`award:${item.teamId}`] = problem;
    }
    if (row.councilComment.length > MAX_TEXT_LENGTH) {
      errors[`comment:${item.teamId}`] = `Nhận xét tối đa ${MAX_TEXT_LENGTH} ký tự.`;
    }
  }
  if (data.tieNeedsDecision) {
    ties.forEach((tie, index) => {
      if (tie.reason.trim() === "") {
        errors[`tie:${index}`] = "Ghi lý do khi quyết định thứ tự các đội đồng điểm.";
      }
    });
  }
  return errors;
}

export function saveRequestBody(
  data: RankingsResponse,
  rows: Readonly<Record<string, DraftRow>>,
  ties: readonly TieDraft[],
): string {
  const results = data.rankings.map((item) => {
    const row = rows[item.teamId] ?? EMPTY_DRAFT;
    const award = row.outcome === "AWARDED" ? row.award : "";
    return {
      teamId: item.teamId,
      outcome: row.outcome,
      awardTitle: award === "OTHER" ? row.awardTitle.trim() : null,
      medal: award === "OTHER" || award === "" ? null : award,
      councilComment: row.councilComment.trim() || null,
      publicSummary: row.publicSummary.trim() || null,
    };
  });
  const tieDecisions = ties
    .filter((tie) => tie.reason.trim() !== "")
    .map((tie) => ({
      teamIds: tie.teamIds,
      orderedTeamIds: tie.orderedTeamIds,
      reason: tie.reason.trim(),
    }));
  return JSON.stringify({ results, tieDecisions });
}

/** Đổi chỗ phần tử `index` với phần tử kế bên; ngoài biên thì giữ nguyên. */
export function moveItem<T>(list: readonly T[], index: number, delta: -1 | 1): readonly T[] {
  const target = index + delta;
  if (index < 0 || index >= list.length || target < 0 || target >= list.length) return list;
  const next = [...list];
  const moved = next[index] as T;
  next[index] = next[target] as T;
  next[target] = moved;
  return next;
}

/** Số đội nhận thông báo Lớp 2, dùng cho nhãn hộp thoại xác nhận. */
export function countTeams(data: RankingsResponse): number {
  return data.rankings.length;
}

/**
 * Idempotency-Key của API-104: giữ nguyên khi thử lại cùng một thao tác (cùng chế độ và giờ hẹn),
 * đổi khi người dùng chọn thao tác khác để máy chủ không coi là lần gửi lặp.
 */
export interface PublishAttempt {
  readonly signature: string;
  readonly key: string;
}

export function attemptSignature(publishAt: string | null): string {
  return publishAt === null ? "now" : `at:${publishAt}`;
}

export function resolveAttempt(
  current: PublishAttempt | null,
  publishAt: string | null,
  createKey: () => string,
): PublishAttempt {
  const signature = attemptSignature(publishAt);
  return current !== null && current.signature === signature
    ? current
    : { signature, key: createKey() };
}
