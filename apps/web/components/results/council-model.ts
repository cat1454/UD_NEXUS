// Dữ liệu và câu chữ dùng chung cho khối Hội đồng xét duyệt (API-171/172): màn hình xét duyệt của
// Trưởng BGK (/judge/rounds/[roundId]/council) và khối Hội đồng trong trang công bố của BTC.
import { z } from "zod";
import { supportReference } from "@/lib/support-reference";

import { CSRF_HEADER, OUTCOME_LABELS, SESSION_API_PATH, summarySchema } from "./publishing-logic";

export const councilSchema = summarySchema.extend({
  candidates: z.array(z.object({ id: z.string(), name: z.string() })),
  history: z.array(
    z.object({
      action: z.string(),
      at: z.string(),
      reason: z.string().nullable(),
      actorId: z.string().nullable(),
    }),
  ),
  rows: z.array(
    z.object({
      teamId: z.string(),
      name: z.string(),
      rank: z.number().nullable(),
      score: z.number().nullable(),
      outcome: z.enum(["ELIMINATED", "ADVANCED", "AWARDED"]),
      awardTitle: z.string().nullable(),
      tieBreakNote: z.string().nullable(),
      publicSummary: z.string().nullable(),
      councilComment: z.string().nullable(),
    }),
  ),
});
export type CouncilData = z.infer<typeof councilSchema>;
export type CouncilRow = CouncilData["rows"][number];
export type CouncilHistoryItem = CouncilData["history"][number];
export type CouncilAction = "ASSIGN" | "SUBMIT" | "WITHDRAW" | "APPROVE" | "RETURN";

export const councilUrl = (roundId: string) =>
  "/api/v1/rounds/" + encodeURIComponent(roundId) + "/council";

export const STATE_LABELS: Readonly<Record<CouncilData["state"], string>> = {
  DRAFT: "Đang soạn dự thảo",
  PENDING_APPROVAL: "Chờ Trưởng Ban giám khảo duyệt",
  RETURNED: "Trưởng Ban giám khảo yêu cầu chỉnh sửa",
  APPROVED: "Trưởng Ban giám khảo đã xác nhận",
};

export const ACTION_LABELS: Readonly<Record<string, string>> = {
  COUNCIL_DRAFT_SAVED: "Lưu dự thảo",
  COUNCIL_ASSIGN: "Chỉ định Trưởng Ban giám khảo",
  COUNCIL_SUBMIT: "Gửi duyệt",
  COUNCIL_RETURN: "Trả lại để chỉnh sửa",
  COUNCIL_WITHDRAW: "Thu hồi dự thảo",
  COUNCIL_APPROVE: "Xác nhận kết quả",
};

/** Ai được làm thao tác nào theo API-172: xét duyệt chỉ Trưởng BGK, còn lại chỉ thành viên BTC. */
const CHAIR_ACTIONS = new Set(["COUNCIL_APPROVE", "COUNCIL_RETURN"]);
const ORGANIZER_ACTIONS = new Set([
  "COUNCIL_DRAFT_SAVED",
  "COUNCIL_ASSIGN",
  "COUNCIL_SUBMIT",
  "COUNCIL_WITHDRAW",
]);

/** Tên hoặc vai trò người thao tác; không bao giờ trả mã định danh thô. */
export function actorLabel(
  item: CouncilHistoryItem,
  data: Pick<CouncilData, "candidates">,
): string {
  const known = item.actorId ? data.candidates.find((c) => c.id === item.actorId) : undefined;
  if (known) return known.name;
  if (CHAIR_ACTIONS.has(item.action)) return "Trưởng Ban giám khảo";
  if (ORGANIZER_ACTIONS.has(item.action)) return "Ban tổ chức";
  return "Thành viên Hội đồng chấm";
}

export function roundLabel(final: boolean): string {
  return final ? "Vòng chung kết · Xét giải" : "Vòng trung gian · Xét đi tiếp";
}

const scoreFormatter = new Intl.NumberFormat("vi-VN", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** Điểm trung bình dạng "8,74"; thiếu điểm ghi "—". */
export function formatScore(score: number | null): string {
  return score === null || !Number.isFinite(score) ? "—" : scoreFormatter.format(score);
}

/** Hạng dạng "3" hoặc "3=" khi đồng hạng; thiếu hạng ghi "—". */
export function formatRank(rank: number | null, rows: readonly Pick<CouncilRow, "rank">[]): string {
  if (rank === null) return "—";
  const shared = rows.filter((row) => row.rank === rank).length > 1;
  return shared ? `${rank}=` : String(rank);
}

export function outcomeLabel(row: Pick<CouncilRow, "awardTitle" | "outcome">): string {
  return row.awardTitle?.trim() ? row.awardTitle : OUTCOME_LABELS[row.outcome];
}

export interface CouncilSummaryCounts {
  readonly teams: number;
  readonly awarded: number;
  readonly advanced: number;
  readonly eliminated: number;
  /** Đội chưa có điểm trung bình. */
  readonly missingScore: number;
  /** Số đội đang đồng hạng với ít nhất một đội khác. */
  readonly tied: number;
}

/** Tóm tắt điều Trưởng BGK sắp xác nhận, hiện ở đầu trang và trong hộp xác nhận. */
export function summarizeCouncil(
  rows: readonly Pick<CouncilRow, "outcome" | "score" | "rank">[],
): CouncilSummaryCounts {
  const rankCounts = new Map<number, number>();
  for (const row of rows) {
    if (row.rank !== null) rankCounts.set(row.rank, (rankCounts.get(row.rank) ?? 0) + 1);
  }
  return {
    teams: rows.length,
    awarded: rows.filter((row) => row.outcome === "AWARDED").length,
    advanced: rows.filter((row) => row.outcome === "ADVANCED").length,
    eliminated: rows.filter((row) => row.outcome === "ELIMINATED").length,
    missingScore: rows.filter((row) => row.score === null || !Number.isFinite(row.score)).length,
    tied: rows.filter((row) => row.rank !== null && (rankCounts.get(row.rank) ?? 0) > 1).length,
  };
}

/** Mã cho StatusBadge theo nhóm màu của design-system.md §6 (giải: xanh lá, đi tiếp: xanh ngọc, dừng: đỏ). */
export const OUTCOME_BADGE: Readonly<Record<CouncilRow["outcome"], string>> = {
  AWARDED: "ACCEPTED",
  ADVANCED: "OPEN",
  ELIMINATED: "ELIMINATED",
};

/** Câu gợi ý chèn nhanh vào lý do trả lại, giống bình luận mẫu khi yêu cầu sửa trong rà soát mã. */
export const RETURN_SUGGESTIONS: readonly string[] = [
  "Cần kiểm tra lại điểm của đội:",
  "Ghi chú xếp hạng khi bằng điểm chưa rõ ràng.",
  "Tên giải hoặc kết quả chưa đúng với điểm.",
];

/** Thêm một câu gợi ý vào cuối lý do, mỗi câu một dòng, không vượt quá độ dài cho phép. */
export function appendSuggestion(reason: string, suggestion: string, maxLength: number): string {
  const trimmed = reason.trimEnd();
  const next = trimmed === "" ? suggestion : `${trimmed}\n${suggestion}`;
  return next.slice(0, maxLength);
}

export interface CouncilStep {
  readonly label: string;
  readonly status: "done" | "current" | "upcoming";
}

/** Ba bước: BTC soạn dự thảo → Trưởng BGK duyệt → BTC công bố. */
export function councilSteps(
  state: CouncilData["state"],
  published: boolean,
): readonly CouncilStep[] {
  const labels = [
    "Ban tổ chức soạn dự thảo",
    "Trưởng Ban giám khảo duyệt",
    "Ban tổ chức công bố",
  ] as const;
  const current = published
    ? labels.length
    : state === "PENDING_APPROVAL"
      ? 1
      : state === "APPROVED"
        ? 2
        : 0;
  return labels.map((label, index) => ({
    label,
    status: index < current ? "done" : index === current ? "current" : "upcoming",
  }));
}

const historyFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Ho_Chi_Minh",
  hour: "2-digit",
  minute: "2-digit",
  day: "2-digit",
  month: "2-digit",
  hourCycle: "h23",
});

/** "HH:mm, dd/MM" theo giờ Việt Nam. */
export function formatCouncilTime(iso: string): string {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return "—";
  const parts = historyFormatter.formatToParts(new Date(ms));
  const pick = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "";
  return `${pick("hour")}:${pick("minute")}, ${pick("day")}/${pick("month")}`;
}

export interface CouncilProblem {
  readonly message: string;
  readonly hint?: string;
  readonly correlationId?: string | null;
}

export type CouncilLoadResult =
  | { readonly kind: "ok"; readonly data: CouncilData }
  | { readonly kind: "forbidden" }
  | { readonly kind: "error"; readonly problem: CouncilProblem };

async function readProblem(response: Response): Promise<{
  message?: string;
  hint?: string;
  correlationId?: string;
}> {
  try {
    return (await response.json()) as { message?: string; hint?: string; correlationId?: string };
  } catch {
    return {};
  }
}

export async function loadCouncil(url: string, signal?: AbortSignal): Promise<CouncilLoadResult> {
  let response: Response;
  try {
    response = await fetch(url, { cache: "no-store", signal });
  } catch (error: unknown) {
    if (signal?.aborted) throw error;
    return {
      kind: "error",
      problem: {
        message: "Không tải được dự thảo kết quả.",
        hint: "Kiểm tra kết nối mạng rồi thử lại.",
      },
    };
  }
  if (response.status === 403 || response.status === 404) return { kind: "forbidden" };
  if (!response.ok) {
    const body = await readProblem(response);
    return {
      kind: "error",
      problem: {
        message:
          response.status === 401
            ? "Phiên đăng nhập đã hết."
            : (body.message ?? "Không tải được dự thảo kết quả."),
        hint:
          response.status === 401
            ? "Đăng nhập lại rồi mở lại trang này."
            : (body.hint ?? undefined),
        correlationId: supportReference(body, response.status),
      },
    };
  }
  const parsed = councilSchema.safeParse(await response.json().catch(() => null));
  if (!parsed.success) {
    return {
      kind: "error",
      problem: {
        message: "Dữ liệu dự thảo chưa đọc được.",
        hint: "Tải lại trang. Nếu vẫn lỗi, báo Ban tổ chức.",
      },
    };
  }
  return { kind: "ok", data: parsed.data };
}

export async function sendCouncilAction(
  url: string,
  body: { readonly action: CouncilAction; readonly version: number } & Record<string, unknown>,
): Promise<{ readonly ok: true } | { readonly ok: false; readonly problem: CouncilProblem }> {
  try {
    const session = await fetch(SESSION_API_PATH, { cache: "no-store" });
    const { csrfToken } = z.object({ csrfToken: z.string() }).parse(await session.json());
    const response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", [CSRF_HEADER]: csrfToken },
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      const problem = await readProblem(response);
      return {
        ok: false,
        problem: {
          message: problem.message ?? "Thao tác chưa thực hiện được.",
          hint: problem.hint ?? "Tải lại trang rồi thử lại.",
          correlationId: supportReference(problem, response.status),
        },
      };
    }
    return { ok: true };
  } catch {
    return {
      ok: false,
      problem: {
        message: "Chưa rõ thao tác đã được ghi nhận hay chưa.",
        hint: "Tải lại trang để xem trạng thái mới nhất trước khi thử lại.",
      },
    };
  }
}
