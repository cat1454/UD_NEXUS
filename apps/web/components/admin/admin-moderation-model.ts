// Logic thuần của trang Kiểm duyệt (/admin/moderation, SC-38): tab trên đường dẫn, bộ lọc, nhãn tiếng
// Việt, bậc chế tài kế tiếp (QT11) và nội dung hộp thoại quyết định. Tách khỏi component để kiểm thử.
import { nextModerationSanctionLevel, type ModerationSanctionLevel } from "@ud-nexus/core";
import type { z } from "zod";

import { CHAT_REPORT_REASONS } from "@/components/drop/chat/chat-model";
import type { KnownStatus } from "@/components/ui";
import type { moderationReportItemSchema } from "@/lib/moderation/endpoints";

export type ModerationReport = z.infer<typeof moderationReportItemSchema>;

/** Một dòng của API-126 (GET). */
export interface ModerationAppeal {
  readonly appealId: string;
  readonly status: "PENDING" | "ACCEPTED" | "REJECTED";
  readonly statement: string;
  readonly createdAt: string;
  readonly sanctionLevel: ModerationSanctionLevel;
  readonly sanctionEndsAt: string | null;
}

/** Body và kết quả của API-125. */
export interface ResolveBody {
  readonly verdict: "VIOLATION" | "DISMISS";
  readonly sanctionLevel?: ModerationSanctionLevel;
  readonly note?: string;
}

export interface ResolveResult {
  readonly reportId: string;
  readonly resolvedReportCount: number;
  readonly verdict: ResolveBody["verdict"];
  readonly sanctionLevel: ModerationSanctionLevel | null;
}

/** Body và kết quả của API-126 (PATCH). */
export interface AppealDecisionBody {
  readonly decision: "ACCEPT" | "REJECT";
  readonly restoreContent?: boolean;
  readonly note: string;
}

/** Lựa chọn trong hộp thoại: chấp nhận tách hai nhánh để người xử lý nói rõ nội dung có hiện lại không. */
export type AppealChoice = "ACCEPT_RESTORE" | "ACCEPT_KEEP_REMOVED" | "REJECT";

export function buildAppealBody(choice: AppealChoice, note: string): AppealDecisionBody {
  const trimmed = note.trim();
  return choice === "REJECT"
    ? { decision: "REJECT", note: trimmed }
    : { decision: "ACCEPT", restoreContent: choice === "ACCEPT_RESTORE", note: trimmed };
}

export interface AppealDecisionResult {
  readonly appealId: string;
  readonly status: "ACCEPTED" | "REJECTED";
  readonly accountStatus: "ACTIVE" | "ANON_RESTRICTED" | "SUSPENDED";
  readonly contentRestored: boolean;
}

/** Kết quả của API-124. */
export interface RevealedIdentity {
  readonly userId: string;
  readonly displayName: string;
  readonly university: string | null;
}

export const MODERATION_PAGE_SIZE = 20;
/** Trần độ dài lý do và ghi chú, khớp API-124, API-125 và API-126. */
export const MODERATION_NOTE_MAX_LENGTH = 2_000;

export type ModerationTab = "reports" | "appeals";

/** Đọc `?tab=` từ đường dẫn; giá trị lạ quay về tab báo cáo. */
export function parseModerationTab(
  value: string | readonly string[] | null | undefined,
): ModerationTab {
  const raw = typeof value === "string" ? value : value?.[0];
  return raw === "appeals" ? "appeals" : "reports";
}

export function moderationTabHref(
  tab: ModerationTab,
  current: { readonly pathname: string; readonly search: string },
): string {
  const params = new URLSearchParams(current.search);
  if (tab === "reports") params.delete("tab");
  else params.set("tab", tab);
  const query = params.toString();
  return query === "" ? current.pathname : `${current.pathname}?${query}`;
}

/** Bỏ trống là mọi báo cáo cần xử lý: API-123 mặc định trả OPEN và AUTO_HIDDEN. */
export type ReportStatusFilter = "" | ModerationReport["status"];
export type TargetTypeFilter = "" | ModerationReport["targetType"];
export type AppealStatusFilter = "" | ModerationAppeal["status"];

export const REPORT_STATUS_FILTERS: readonly { value: ReportStatusFilter; label: string }[] = [
  { value: "", label: "Tất cả cần xử lý" },
  { value: "AUTO_HIDDEN", label: "Tạm ẩn tự động" },
  { value: "OPEN", label: "Đang mở" },
  { value: "RESOLVED_VIOLATION", label: "Đã kết luận vi phạm" },
  { value: "RESOLVED_DISMISSED", label: "Đã bác bỏ" },
];

export const APPEAL_STATUS_FILTERS: readonly { value: AppealStatusFilter; label: string }[] = [
  { value: "PENDING", label: "Chờ xử lý" },
  { value: "ACCEPTED", label: "Đã chấp nhận" },
  { value: "REJECTED", label: "Đã từ chối" },
  { value: "", label: "Tất cả" },
];

const TARGET_TYPE_TEXT: Readonly<Record<ModerationReport["targetType"], string>> = {
  FEED_POST: "Bài đăng Bảng tin",
  FEED_COMMENT: "Bình luận Bảng tin",
  DROP_MESSAGE: "Phòng ghép đội",
  SAVED_CONNECTION_MESSAGE: "Kênh sau phiên ghép đội",
  FEED_CONNECTION_MESSAGE: "Kênh từ Bảng tin",
};

/** Nguồn hiện hai dòng trong bảng: nơi đăng ở trên, loại nội dung ở dưới. */
const TARGET_SOURCE: Readonly<
  Record<ModerationReport["targetType"], { readonly place: string; readonly kind: string }>
> = {
  FEED_POST: { place: "Bảng tin", kind: "Bài đăng" },
  FEED_COMMENT: { place: "Bảng tin", kind: "Bình luận" },
  DROP_MESSAGE: { place: "Phòng ghép đội", kind: "Tin nhắn" },
  SAVED_CONNECTION_MESSAGE: { place: "Kênh sau phiên ghép đội", kind: "Tin nhắn" },
  FEED_CONNECTION_MESSAGE: { place: "Kênh từ Bảng tin", kind: "Tin nhắn" },
};

export function targetSource(targetType: ModerationReport["targetType"]) {
  return TARGET_SOURCE[targetType];
}

export const TARGET_TYPE_OPTIONS = Object.entries(TARGET_TYPE_TEXT).map(([value, label]) => ({
  value: value as ModerationReport["targetType"],
  label,
}));

export function targetTypeText(targetType: string): string {
  return Object.hasOwn(TARGET_TYPE_TEXT, targetType)
    ? TARGET_TYPE_TEXT[targetType as ModerationReport["targetType"]]
    : "Nội dung khác";
}

export function buildReportsUrl(input: {
  readonly page: number;
  readonly status: ReportStatusFilter;
  readonly targetType: TargetTypeFilter;
  readonly size?: number;
}): string {
  const params = new URLSearchParams({
    page: String(input.page),
    size: String(input.size ?? MODERATION_PAGE_SIZE),
  });
  if (input.status) params.set("status", input.status);
  if (input.targetType) params.set("targetType", input.targetType);
  return `/api/v1/moderation/reports?${params.toString()}`;
}

export function buildAppealsUrl(input: {
  readonly page: number;
  readonly status: AppealStatusFilter;
  readonly size?: number;
}): string {
  const params = new URLSearchParams({
    page: String(input.page),
    size: String(input.size ?? MODERATION_PAGE_SIZE),
  });
  if (input.status) params.set("status", input.status);
  return `/api/v1/moderation/appeals?${params.toString()}`;
}

export interface ModerationBadge {
  /** Mã nhóm màu đưa vào StatusBadge (design-system.md §6), không hiện ra giao diện. */
  readonly status: KnownStatus;
  readonly label: string;
}

export function reportStatusBadge(status: ModerationReport["status"]): ModerationBadge {
  switch (status) {
    case "AUTO_HIDDEN":
      return { status: "PENDING", label: "Tạm ẩn" };
    case "OPEN":
      return { status: "OPEN", label: "Đang mở" };
    case "RESOLVED_VIOLATION":
      return { status: "REJECTED", label: "Vi phạm" };
    case "RESOLVED_DISMISSED":
      return { status: "CLOSED", label: "Đã bác bỏ" };
  }
}

export function appealStatusBadge(status: ModerationAppeal["status"]): ModerationBadge {
  switch (status) {
    case "PENDING":
      return { status: "PENDING", label: "Chờ xử lý" };
    case "ACCEPTED":
      return { status: "ACCEPTED", label: "Đã chấp nhận" };
    case "REJECTED":
      return { status: "REJECTED", label: "Đã từ chối" };
  }
}

export function isActionableReport(report: Pick<ModerationReport, "status">): boolean {
  return report.status === "OPEN" || report.status === "AUTO_HIDDEN";
}

/** Nhãn lý do báo cáo; mã lạ hiện "Lý do khác" thay vì mã thô. */
export function reportReasonText(code: string): string {
  return CHAT_REPORT_REASONS.find((reason) => reason.value === code)?.label ?? "Lý do khác";
}

export interface EvidenceView {
  readonly body: string | null;
  readonly alias: string | null;
  readonly createdAt: string | null;
}

function readText(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value : null;
}

/** Bản chụp là JSON tự do: chỉ đọc các trường đã biết, thiếu thì để `null`. */
export function readEvidence(snapshot: ModerationReport["evidenceSnapshot"]): EvidenceView {
  return {
    body: readText(snapshot.body),
    alias: readText(snapshot.alias),
    createdAt: readText(snapshot.createdAt),
  };
}

const SANCTION_TEXT: Readonly<Record<ModerationSanctionLevel, string>> = {
  WARNING: "Cảnh cáo",
  ANON_RESTRICT_7D: "Hạn chế ẩn danh 7 ngày",
  ACCOUNT_LOCK: "Khóa tài khoản",
};

const SANCTION_EFFECT: Readonly<Record<ModerationSanctionLevel, string>> = {
  WARNING: "Người đăng nhận cảnh cáo, tài khoản vẫn hoạt động bình thường.",
  ANON_RESTRICT_7D: "Người đăng không dùng được các tính năng ẩn danh trong 7 ngày.",
  ACCOUNT_LOCK: "Tài khoản bị khóa và mọi phiên đăng nhập bị đăng xuất ngay.",
};

export function sanctionText(level: ModerationSanctionLevel): string {
  return SANCTION_TEXT[level];
}

type SanctionSummary = ModerationReport["priorSanctionsSummary"];

/** Bậc duy nhất API-125 chấp nhận: bậc kế tiếp theo số vi phạm đã xác nhận (QT11). */
export function nextSanctionLevel(summary: SanctionSummary): ModerationSanctionLevel {
  return nextModerationSanctionLevel(
    summary.WARNING + summary.ANON_RESTRICT_7D + summary.ACCOUNT_LOCK,
  );
}

export function sanctionHistoryText(summary: SanctionSummary): string {
  const parts = [
    summary.WARNING > 0 ? `${summary.WARNING} cảnh cáo` : null,
    summary.ANON_RESTRICT_7D > 0 ? `${summary.ANON_RESTRICT_7D} lần hạn chế ẩn danh` : null,
    summary.ACCOUNT_LOCK > 0 ? `${summary.ACCOUNT_LOCK} lần khóa tài khoản` : null,
  ].filter((part) => part !== null);
  return parts.length === 0 ? "Chưa từng bị xử lý vi phạm" : parts.join(", ");
}

export interface DecisionOption<T extends string> {
  readonly value: T;
  readonly label: string;
  readonly effect: string;
  readonly confirmLabel: string;
  readonly variant: "primary" | "danger";
  readonly noteRequired: boolean;
  /** Ai sẽ đọc lý do; hiện dưới ô nhập. */
  readonly noteHint?: string;
}

export function verdictOptions(
  level: ModerationSanctionLevel,
): readonly DecisionOption<ResolveBody["verdict"]>[] {
  return [
    {
      value: "VIOLATION",
      label: `Vi phạm: ${SANCTION_TEXT[level].toLowerCase()}`,
      effect: `Nội dung bị gỡ. ${SANCTION_EFFECT[level]}`,
      confirmLabel: "Xử lý vi phạm",
      variant: "danger",
      noteRequired: true,
      noteHint: "Người vi phạm sẽ đọc được nguyên văn lý do này. Không nêu ai đã báo cáo.",
    },
    {
      value: "DISMISS",
      label: "Không vi phạm: bác bỏ báo cáo",
      effect: "Nội dung đang tạm ẩn được hiện lại. Người đăng không bị xử lý.",
      confirmLabel: "Bác bỏ báo cáo",
      variant: "primary",
      noteRequired: false,
    },
  ];
}

export const APPEAL_DECISION_OPTIONS: readonly DecisionOption<AppealChoice>[] = [
  {
    value: "ACCEPT_RESTORE",
    label: "Chấp nhận và cho nội dung hiện lại",
    effect:
      "Quyết định xử lý bị thu hồi, không còn tính vào lịch sử vi phạm. Nội dung đã gỡ hiện lại, trừ khi tác giả tự xóa.",
    confirmLabel: "Thu hồi quyết định",
    variant: "primary",
    noteRequired: true,
  },
  {
    value: "ACCEPT_KEEP_REMOVED",
    label: "Chấp nhận, vẫn gỡ nội dung",
    effect: "Quyết định xử lý bị thu hồi, không còn tính vào lịch sử vi phạm. Nội dung vẫn bị gỡ.",
    confirmLabel: "Thu hồi quyết định",
    variant: "primary",
    noteRequired: true,
  },
  {
    value: "REJECT",
    label: "Từ chối khiếu nại",
    effect: "Quyết định xử lý giữ nguyên hiệu lực.",
    confirmLabel: "Giữ nguyên quyết định",
    variant: "danger",
    noteRequired: true,
  },
];

/** Lý do nút gửi đang khóa (design-system.md §11); `undefined` khi đã đủ điều kiện. */
export function decisionBlocker(
  option: DecisionOption<string> | undefined,
  note: string,
): string | undefined {
  if (option === undefined) return "Chọn một quyết định";
  if (option.noteRequired && note.trim() === "") return "Nhập lý do để gửi";
  return undefined;
}

export function buildResolveBody(
  verdict: ResolveBody["verdict"],
  note: string,
  level: ModerationSanctionLevel,
): ResolveBody {
  const trimmed = note.trim();
  if (verdict === "VIOLATION") return { verdict, sanctionLevel: level, note: trimmed };
  return trimmed === "" ? { verdict } : { verdict, note: trimmed };
}

export function resolveDoneText(result: ResolveResult): string {
  const scope = `Đã xử lý ${result.resolvedReportCount} báo cáo`;
  return result.sanctionLevel === null
    ? `${scope}: bác bỏ, không xử lý người đăng.`
    : `${scope}: vi phạm, áp dụng ${SANCTION_TEXT[result.sanctionLevel].toLowerCase()}.`;
}

const ACCOUNT_STATUS_TEXT: Readonly<Record<AppealDecisionResult["accountStatus"], string>> = {
  ACTIVE: "Tài khoản đang hoạt động bình thường.",
  ANON_RESTRICTED: "Tài khoản đang bị hạn chế ẩn danh.",
  SUSPENDED: "Tài khoản đang bị khóa.",
};

export function appealDoneText(result: AppealDecisionResult): string {
  const decision =
    result.status === "ACCEPTED"
      ? `Đã chấp nhận khiếu nại và thu hồi quyết định xử lý. ${
          result.contentRestored ? "Nội dung đã hiện lại." : "Nội dung vẫn bị gỡ."
        }`
      : "Đã từ chối khiếu nại, quyết định xử lý giữ nguyên.";
  return `${decision} ${ACCOUNT_STATUS_TEXT[result.accountStatus]}`;
}

export interface EmptyCopy {
  readonly title: string;
  readonly description: string;
}

export function reportsEmptyCopy(status: ReportStatusFilter, filteredByType: boolean): EmptyCopy {
  if (filteredByType) {
    return {
      title: "Không có báo cáo phù hợp bộ lọc",
      description: "Chọn nơi đăng khác hoặc xem tất cả để kiểm tra các báo cáo còn lại.",
    };
  }
  switch (status) {
    case "":
      return {
        title: "Không còn báo cáo cần xử lý",
        description: "Báo cáo mới sẽ hiện ở đây khi có người gửi.",
      };
    case "AUTO_HIDDEN":
      return {
        title: "Không có nội dung đang tạm ẩn",
        description: "Nội dung bị nhiều người báo cáo sẽ tự động tạm ẩn và hiện ở đây.",
      };
    case "OPEN":
      return {
        title: "Không có báo cáo đang mở",
        description: "Báo cáo chưa đủ ngưỡng tạm ẩn sẽ hiện ở đây.",
      };
    default:
      return {
        title: "Chưa có báo cáo nào ở trạng thái này",
        description: "Báo cáo đã xử lý sẽ hiện ở đây.",
      };
  }
}

export function appealsEmptyCopy(status: AppealStatusFilter): EmptyCopy {
  return status === "PENDING"
    ? {
        title: "Không còn khiếu nại chờ xử lý",
        description: "Khiếu nại mới sẽ hiện ở đây khi người bị xử lý gửi.",
      }
    : {
        title: "Chưa có khiếu nại phù hợp",
        description: "Chọn trạng thái khác để xem các khiếu nại còn lại.",
      };
}
