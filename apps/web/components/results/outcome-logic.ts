// Logic thuần của trang kết quả (SC-03 Lớp 1, SC-12 Lớp 2; T-078): hợp đồng API-19, API-39..41 phía client,
// phân loại phản hồi và nội dung hiển thị. Lớp 1 chỉ giữ các trường công khai: dù backend lỡ trả thêm điểm
// hay thứ hạng, hàm đọc cũng bỏ chúng và bỏ đội không đạt giải/đi tiếp (QT10, defense in depth).
import { z } from "zod";

export const ROUND_TIME_ZONE = "Asia/Ho_Chi_Minh";
export const CSRF_HEADER = "x-csrf-token";
export const SESSION_API_PATH = "/api/v1/auth/session";

export const publicResultsPath = (slug: string, roundId?: string) =>
  `/api/v1/competitions/${encodeURIComponent(slug)}/results${
    roundId === undefined ? "" : `?roundId=${encodeURIComponent(roundId)}`
  }`;
export const teamResultsPath = (teamId: string) =>
  `/api/v1/teams/${encodeURIComponent(teamId)}/results`;
export const postChoicePath = (teamId: string, resultId: string) =>
  `${teamResultsPath(teamId)}/${encodeURIComponent(resultId)}/post-choice`;
export const certificatePath = (teamId: string, resultId: string) =>
  `${teamResultsPath(teamId)}/${encodeURIComponent(resultId)}/certificate`;

export interface Problem {
  readonly errorCode?: string;
  readonly message: string;
  readonly hint: string;
  readonly correlationId?: string;
  readonly publishAt?: string;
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

export function parseProblem(body: unknown): Problem {
  if (!isRecord(body) || typeof body.message !== "string" || typeof body.hint !== "string") {
    return UNEXPECTED_PROBLEM;
  }
  const publishAt = isRecord(body.details) ? body.details.publishAt : undefined;
  return {
    ...(typeof body.errorCode === "string" ? { errorCode: body.errorCode } : {}),
    message: body.message,
    hint: body.hint,
    ...(typeof body.correlationId === "string" ? { correlationId: body.correlationId } : {}),
    ...(typeof publishAt === "string" && !Number.isNaN(Date.parse(publishAt)) ? { publishAt } : {}),
  };
}

// ---- Lớp 1 -----------------------------------------------------------------------------------

// Khớp phản hồi API-19 của #73 (`lib/results/endpoints.ts`): trường lạ (điểm, thứ hạng...) bị Zod bỏ.
const publicTeamSchema = z.object({
  teamName: z.string(),
  outcome: z.string(),
  awardTitle: z.string().nullable().optional(),
  publicSummary: z.string().nullable().optional(),
  schools: z.array(z.object({ code: z.string(), name: z.string() })).default([]),
  productLinks: z.array(z.object({ url: z.string(), host: z.string() })).default([]),
});

const publicResponseSchema = z.object({
  competition: z.object({ slug: z.string(), title: z.string() }),
  round: z.object({ id: z.string(), seq: z.number(), name: z.string() }),
  publishedAt: z.string().optional(),
  teams: z.array(publicTeamSchema),
});

export interface PublicSchool {
  readonly code: string;
  readonly name: string;
}

export interface PublicProductLink {
  /** Chỉ http(s), đã kiểm; liên kết khác bị bỏ để không dẫn tới `javascript:`. */
  readonly url: string;
  readonly host: string;
}

export interface PublicItem {
  readonly teamName: string;
  readonly schools: readonly PublicSchool[];
  readonly outcome: "AWARDED" | "ADVANCED";
  readonly awardTitle: string | null;
  readonly summary: string | null;
  readonly productLinks: readonly PublicProductLink[];
}

export interface PublicResults {
  readonly competitionName: string;
  readonly roundName: string;
  readonly publishedAt: string | null;
  readonly awarded: readonly PublicItem[];
  readonly advanced: readonly PublicItem[];
}

export type PublicState =
  | { readonly kind: "published"; readonly data: PublicResults }
  | { readonly kind: "not-published"; readonly publishAt: string | null }
  | { readonly kind: "not-found" }
  | { readonly kind: "error"; readonly problem: Problem };

/** Chỉ nhận http(s). */
export function safeProductUrl(raw: string | null | undefined): string | null {
  if (raw === null || raw === undefined) return null;
  try {
    const url = new URL(raw);
    return url.protocol === "https:" && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

export function classifyPublic(status: number, body: unknown): PublicState {
  if (status === 404) {
    const problem = parseProblem(body);
    if (problem.errorCode === "RESULTS_NOT_PUBLISHED") {
      return { kind: "not-published", publishAt: problem.publishAt ?? null };
    }
    return { kind: "not-found" };
  }
  if (status !== 200) return { kind: "error", problem: parseProblem(body) };
  const parsed = publicResponseSchema.safeParse(body);
  if (!parsed.success) return { kind: "error", problem: UNEXPECTED_PROBLEM };
  const items: PublicItem[] = [];
  for (const team of parsed.data.teams) {
    if (team.outcome !== "AWARDED" && team.outcome !== "ADVANCED") continue;
    items.push({
      teamName: team.teamName,
      schools: team.schools,
      outcome: team.outcome,
      awardTitle: team.awardTitle ?? null,
      summary: team.publicSummary ?? null,
      productLinks: team.productLinks.flatMap((link) => {
        const url = safeProductUrl(link.url);
        return url === null ? [] : [{ url, host: new URL(url).host }];
      }),
    });
  }
  return {
    kind: "published",
    data: {
      competitionName: parsed.data.competition.title,
      roundName: parsed.data.round.name,
      publishedAt: parsed.data.publishedAt ?? null,
      awarded: items.filter((item) => item.outcome === "AWARDED"),
      advanced: items.filter((item) => item.outcome === "ADVANCED"),
    },
  };
}

// ---- Lớp 2 -----------------------------------------------------------------------------------

export const OUTCOMES = ["AWARDED", "ADVANCED", "ELIMINATED"] as const;
export type Outcome = (typeof OUTCOMES)[number];
export const POST_CHOICES = ["POST_TO_FEED", "ARCHIVE_PRIVATE"] as const;
export type PostChoice = (typeof POST_CHOICES)[number];

const teamResultSchema = z.object({
  resultId: z.string().min(1),
  roundId: z.string().min(1),
  roundName: z.string().nullable().optional(),
  outcome: z.enum(OUTCOMES),
  awardTitle: z.string().nullable().optional(),
  councilComment: z.string().nullable().optional(),
  certificateAvailable: z.boolean().default(false),
  postChoice: z.enum(POST_CHOICES).nullable().optional(),
});
export type TeamResult = z.infer<typeof teamResultSchema>;

export type TeamState =
  | { readonly kind: "ready"; readonly results: readonly TeamResult[] }
  | { readonly kind: "not-published"; readonly publishAt: string | null }
  | { readonly kind: "not-found" }
  | { readonly kind: "unauthenticated" }
  | { readonly kind: "error"; readonly problem: Problem };

export function classifyTeam(status: number, body: unknown): TeamState {
  if (status === 401) return { kind: "unauthenticated" };
  if (status === 404) {
    const problem = parseProblem(body);
    return problem.errorCode === "RESULTS_NOT_PUBLISHED"
      ? { kind: "not-published", publishAt: problem.publishAt ?? null }
      : { kind: "not-found" };
  }
  if (status !== 200) return { kind: "error", problem: parseProblem(body) };
  const parsed = z.array(teamResultSchema).safeParse(body);
  return parsed.success
    ? { kind: "ready", results: parsed.data }
    : { kind: "error", problem: UNEXPECTED_PROBLEM };
}

export const OUTCOME_HEADINGS: Readonly<Record<Outcome, string>> = {
  AWARDED: "Chúc mừng, đội đạt giải",
  ADVANCED: "Đội được đi tiếp",
  ELIMINATED: "Đội không đạt ở vòng này",
};

export type PostChoiceOutcome =
  | { readonly kind: "saved" }
  | { readonly kind: "unauthenticated" }
  | { readonly kind: "failed"; readonly problem: Problem };

/** API-40: 200 lưu; 403 NOT_TEAM_LEADER và 409 CONFLICT được báo nguyên lý do của API. */
export function classifyPostChoice(status: number, body: unknown): PostChoiceOutcome {
  if (status === 200) return { kind: "saved" };
  if (status === 401) return { kind: "unauthenticated" };
  return { kind: "failed", problem: parseProblem(body) };
}

export type CertificateOutcome =
  | { readonly kind: "ready" }
  | { readonly kind: "not-ready" }
  | { readonly kind: "failed"; readonly problem: Problem };

/** API-41: 200 là ảnh PNG; 404 nghĩa là chưa kết xuất xong hoặc không đạt giải. */
export function classifyCertificate(
  status: number,
  contentType: string | null,
): CertificateOutcome {
  if (status === 200 && contentType?.toLowerCase().startsWith("image/png") === true) {
    return { kind: "ready" };
  }
  if (status === 404) return { kind: "not-ready" };
  return { kind: "failed", problem: UNEXPECTED_PROBLEM };
}

export function certificateFileName(teamId: string, resultId: string): string {
  return `chung-nhan-${teamId.slice(0, 8)}-${resultId.slice(0, 8)}.png`;
}

// ---- Thời gian -------------------------------------------------------------------------------

const timeFormatter = new Intl.DateTimeFormat("vi-VN", {
  timeZone: ROUND_TIME_ZONE,
  hour: "2-digit",
  minute: "2-digit",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hourCycle: "h23",
});

/** "20:00 20/01/2027 (GMT+7)" theo giờ Việt Nam, không theo múi giờ máy. */
export function formatPublishTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const parts = Object.fromEntries(
    timeFormatter.formatToParts(date).map((part) => [part.type, part.value]),
  ) as Record<string, string>;
  return `${parts.hour}:${parts.minute} ${parts.day}/${parts.month}/${parts.year} (GMT+7)`;
}
