// Logic thuần của SC-29 (T-184): hợp đồng dữ liệu API-101..104 phía client, đọc phản hồi, giờ hẹn theo
// Asia/Ho_Chi_Minh và dựng thân yêu cầu lưu dự thảo. Không phụ thuộc React để test bằng Vitest.
// Màn hình không tự tính lại xếp hạng: thứ hạng và cờ đồng điểm đều lấy nguyên từ backend (QT9).
import { z } from "zod";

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

export const MAX_TEXT_LENGTH = 1000;
export const MAX_AWARD_TITLE_LENGTH = 120;

export const rankingsPath = (roundId: string) =>
  `/api/v1/organizer/rounds/${encodeURIComponent(roundId)}/rankings`;
export const resultsPath = (roundId: string) =>
  `/api/v1/organizer/rounds/${encodeURIComponent(roundId)}/results`;
export const previewPath = (roundId: string) => `${resultsPath(roundId)}/preview`;
export const publishPath = (roundId: string) => `${resultsPath(roundId)}/publish`;

// ---- Hợp đồng phản hồi -------------------------------------------------------------------------

const resultStatusSchema = z.enum(["NONE", "STAGED", "SCHEDULED", "PUBLISHED"]);
export type ResultsStatus = z.infer<typeof resultStatusSchema>;

const draftSchema = z.object({
  outcome: z.enum(OUTCOMES),
  awardTitle: z.string().nullable().optional(),
  councilComment: z.string().nullable().optional(),
  publicSummary: z.string().nullable().optional(),
});

const rankingItemSchema = z.object({
  teamId: z.string().min(1),
  teamName: z.string(),
  schools: z.array(z.string()).default([]),
  rank: z.number().int().positive(),
  averageScore: z.number(),
  /** Ghi chú phá hòa do backend tính (ví dụ "Khả thi 8,5 > 8,0"); null khi không phải phá hòa. */
  tieNote: z.string().nullable().optional(),
  draft: draftSchema.nullable().optional(),
});
export type RankingItem = z.infer<typeof rankingItemSchema>;

const tieGroupSchema = z.object({
  teamIds: z.array(z.string().min(1)).min(2),
  /** Quyết định đã lưu (nếu có), theo thứ tự từ cao xuống thấp. */
  decision: z
    .object({ orderedTeamIds: z.array(z.string().min(1)), reason: z.string() })
    .nullable()
    .optional(),
});
export type TieGroup = z.infer<typeof tieGroupSchema>;

export const rankingsResponseSchema = z.object({
  roundId: z.string().min(1),
  roundName: z.string().optional(),
  competitionName: z.string().optional(),
  resultsStatus: resultStatusSchema.default("NONE"),
  /** ISO-8601 UTC. `resultsPublishAt` = rounds.results_publish_at, `resultsPublishedAt` = results_published_at. */
  resultsPublishAt: z.string().nullable().optional(),
  resultsPublishedAt: z.string().nullable().optional(),
  tieNeedsDecision: z.boolean(),
  tieGroups: z.array(tieGroupSchema).default([]),
  rankings: z.array(rankingItemSchema),
});
export type RankingsResponse = z.infer<typeof rankingsResponseSchema>;

const publicItemSchema = z.object({
  teamName: z.string(),
  schools: z
    .array(
      z.union([
        z.string(),
        z
          .object({ code: z.string(), name: z.string() })
          .transform((school) => school.code + " · " + school.name),
      ]),
    )
    .default([]),
  productLinks: z
    .array(z.object({ url: z.string(), host: z.string() }))
    .default([])
    .transform((links) =>
      links.flatMap(({ url }) => {
        try {
          const parsed = new URL(url);
          if (parsed.protocol !== "https:" || parsed.username || parsed.password) return [];
          return [{ url: parsed.href, host: parsed.host }];
        } catch {
          return [];
        }
      }),
    ),
  outcome: z.enum(["AWARDED", "ADVANCED"]),
  awardTitle: z.string().nullable().optional(),
  publicSummary: z.string().nullable().optional(),
});
const privateItemSchema = z.object({
  teamId: z.string().min(1),
  teamName: z.string(),
  outcome: z.enum(OUTCOMES),
  awardTitle: z.string().nullable().optional(),
  councilComment: z.string().nullable().optional(),
});
export type PublicPreviewItem = z.infer<typeof publicItemSchema>;
export type PrivatePreviewItem = z.infer<typeof privateItemSchema>;

export const previewResponseSchema = z.object({
  publicLayer: z.object({ items: z.array(publicItemSchema) }),
  privateLayer: z.array(privateItemSchema),
});
export type PreviewResponse = z.infer<typeof previewResponseSchema>;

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
  message: "Không kết nối được tới máy chủ.",
  hint: "Kiểm tra kết nối mạng rồi thử lại.",
};

const UNEXPECTED_PROBLEM: Problem = {
  message: "Máy chủ trả về dữ liệu không đọc được.",
  hint: "Tải lại trang rồi thử lại.",
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Đọc thân lỗi chuẩn của API (`errorCode`, `message`, `hint`, `correlationId`). */
export function parseProblem(body: unknown): Problem {
  if (!isRecord(body) || typeof body.message !== "string" || typeof body.hint !== "string") {
    return UNEXPECTED_PROBLEM;
  }
  return {
    ...(typeof body.errorCode === "string" ? { errorCode: body.errorCode } : {}),
    message: body.message,
    hint: body.hint,
    ...(typeof body.correlationId === "string" ? { correlationId: body.correlationId } : {}),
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
  if (status !== 200) return { kind: "error", problem: parseProblem(body) };
  const parsed = schema.safeParse(body);
  return parsed.success
    ? { kind: "ok", data: parsed.data }
    : { kind: "error", problem: UNEXPECTED_PROBLEM };
}

export type PublishOutcome =
  | { readonly kind: "published"; readonly publishedAt: string }
  | { readonly kind: "scheduled"; readonly publishAt: string }
  | { readonly kind: "unknown"; readonly problem: Problem }
  | { readonly kind: "already-published"; readonly problem: Problem }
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
  const problem = parseProblem(body);
  if (!problem.errorCode || problem.errorCode === "CONFLICT" || status >= 502) {
    return { kind: "unknown", problem };
  }
  if (status === 409 && problem.errorCode === "RESULTS_ALREADY_PUBLISHED") {
    return { kind: "already-published", problem };
  }
  return { kind: "failed", problem };
}

export type SaveOutcome =
  | { readonly kind: "saved" }
  | { readonly kind: "unauthenticated" }
  | { readonly kind: "failed"; readonly problem: Problem };

export function classifySave(status: number, body: unknown): SaveOutcome {
  if (status === 401) return { kind: "unauthenticated" };
  if (status === 200) return { kind: "saved" };
  return { kind: "failed", problem: parseProblem(body) };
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
  readonly awardTitle: string;
  readonly councilComment: string;
  readonly publicSummary: string;
}

export const EMPTY_DRAFT: DraftRow = {
  outcome: "",
  awardTitle: "",
  councilComment: "",
  publicSummary: "",
};

export interface TieDraft {
  readonly teamIds: readonly string[];
  readonly orderedTeamIds: readonly string[];
  readonly reason: string;
}

export function draftRowsFrom(data: RankingsResponse): Readonly<Record<string, DraftRow>> {
  return Object.fromEntries(
    data.rankings.map((item) => [
      item.teamId,
      item.draft
        ? {
            outcome: item.draft.outcome,
            awardTitle: item.draft.awardTitle ?? "",
            councilComment: item.draft.councilComment ?? "",
            publicSummary: item.draft.publicSummary ?? "",
          }
        : EMPTY_DRAFT,
    ]),
  );
}

export function tieDraftsFrom(data: RankingsResponse): readonly TieDraft[] {
  return data.tieGroups.map((group) => {
    const saved = group.decision?.orderedTeamIds ?? [];
    const isComplete =
      saved.length === group.teamIds.length && group.teamIds.every((id) => saved.includes(id));
    return {
      teamIds: group.teamIds,
      orderedTeamIds: isComplete ? saved : group.teamIds,
      reason: isComplete ? (group.decision?.reason ?? "") : "",
    };
  });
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
    if (row.outcome === "AWARDED" && row.awardTitle.trim() === "") {
      errors[`award:${item.teamId}`] = "Nhập tên giải khi chọn Đạt giải.";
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
    return {
      teamId: item.teamId,
      outcome: row.outcome,
      ...(row.outcome === "AWARDED" ? { awardTitle: row.awardTitle.trim() } : {}),
      councilComment: row.councilComment.trim(),
      publicSummary: row.publicSummary.trim(),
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
