// Mô hình hiển thị của Bảng tin ý tưởng (SC-04): nhãn tiếng Việt cho đánh giá và nhãn góp ý, chữ viết tắt
// của bí danh, thời gian tương đối và "Còn …" cho hạn chót. Không gọi API ở đây để test được bằng hàm thuần.
import {
  FEED_COMMENT_TAGS,
  FEED_REACTION_TYPES,
  type SubmissionDeadlineState,
} from "@ud-nexus/core";
import { parseChoiceParam, parseIdParam } from "@/lib/portal/url-params";
import type { CompetitionAppearance } from "@/lib/competitions/appearance";

export type FeedReactionType = (typeof FEED_REACTION_TYPES)[number];
export type FeedCommentTag = (typeof FEED_COMMENT_TAGS)[number];

export const FEED_POST_LIMIT = 300;
export const FEED_COMMENT_LIMIT = 500;
export const FEED_PAGE_SIZE = 10;
/** Hạn đăng ký còn dưới 72 giờ thì tô màu cảnh báo (design-system.md: cuộc thi < 72 giờ). */
export const DEADLINE_WARNING_MS = 72 * 3_600_000;

export const REACTION_LABELS: Readonly<Record<FeedReactionType, string>> = {
  CREATIVE: "Sáng tạo",
  FEASIBLE: "Khả thi",
  IMPACTFUL: "Tác động",
  NEEDS_WORK: "Cần cải thiện",
};

export const TAG_LABELS: Readonly<Record<FeedCommentTag, string>> = {
  TECH_CONTRIBUTION: "Góp kỹ thuật",
  BUSINESS_CRITIQUE: "Phản biện kinh doanh",
  RISK: "Rủi ro",
  JOIN_TEAM: "Muốn tham gia",
};

export const REACTION_ORDER: readonly FeedReactionType[] = FEED_REACTION_TYPES;
export const TAG_ORDER: readonly FeedCommentTag[] = FEED_COMMENT_TAGS;

export interface FeedPostItem {
  readonly postId: string;
  readonly alias: string;
  readonly content: string;
  readonly competitionId: string | null;
  readonly createdAt: string;
  readonly commentCount: number;
  /** Số đánh giá theo loại; `null` với khách (API-20, #369). */
  readonly reactions: readonly FeedReactionCount[] | null;
}

export interface FeedReactionCount {
  readonly type: FeedReactionType;
  readonly count: number;
}

export interface FeedPostDetail extends FeedPostItem {
  readonly myAlias: string | null;
  readonly reactions: readonly FeedReactionCount[];
  readonly myReactions: readonly FeedReactionType[];
}

export interface FeedCommentItem {
  readonly commentId: string;
  readonly alias: string;
  readonly tag: FeedCommentTag;
  readonly content: string;
  readonly createdAt: string;
}

export interface FeedPage<T> {
  readonly data: readonly T[];
  readonly meta: {
    readonly page: number;
    readonly totalPages: number;
    readonly totalItems: number;
  };
}

export type FeedSort = "createdAt,desc" | "createdAt,asc";

/** Mới nhất trước; máy chủ đọc sẵn trang đầu theo đúng thứ tự này. */
export const DEFAULT_FEED_SORT: FeedSort = "createdAt,desc";

const FEED_SORTS: readonly FeedSort[] = [DEFAULT_FEED_SORT, "createdAt,asc"];

/** Bộ lọc trên đường dẫn; máy chủ và trình duyệt cùng đọc bằng hàm này để ra đúng một danh sách. */
export function parseFeedFilters(param: (name: string) => string): {
  readonly competitionId: string | null;
  readonly sort: FeedSort;
} {
  return {
    competitionId: parseIdParam(param("competition")) || null,
    sort: parseChoiceParam(param("sort"), FEED_SORTS, DEFAULT_FEED_SORT),
  };
}

export function feedPostsUrl(params: {
  readonly page: number;
  readonly sort: FeedSort;
  readonly competitionId: string | null;
}): string {
  const query = new URLSearchParams({
    page: String(params.page),
    size: String(FEED_PAGE_SIZE),
    sort: params.sort,
  });
  if (params.competitionId) query.set("competitionId", params.competitionId);
  return `/api/v1/feed/posts?${query.toString()}`;
}

/** Hai chữ cái đầu của bí danh ("Rái cá Dữ liệu" → "RD"); bí danh máy sinh "Bạn 3f9a…" → "B3". */
export function aliasInitials(alias: string): string {
  const words = alias.trim().split(/\s+/u).filter(Boolean);
  if (words.length === 0) return "?";
  const first = Array.from(words[0]!)[0] ?? "";
  const last = words.length > 1 ? (Array.from(words[words.length - 1]!)[0] ?? "") : "";
  return (first + last).toLocaleUpperCase("vi-VN");
}

/** "Vừa xong", "5 phút trước", "2 giờ trước", "Hôm qua", "3 ngày trước", rồi ngày "dd/MM". */
export function relativeTime(iso: string, nowMs: number): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "";
  const diff = Math.max(0, nowMs - t);
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 1) return "Vừa xong";
  if (minutes < 60) return `${minutes} phút trước`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} giờ trước`;
  const days = Math.floor(hours / 24);
  if (days === 1) return "Hôm qua";
  if (days < 7) return `${days} ngày trước`;
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Ho_Chi_Minh",
    day: "2-digit",
    month: "2-digit",
  }).formatToParts(new Date(t));
  const pick = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${pick("day")}/${pick("month")}`;
}

/** "Còn 2 ngày", "Còn 5 giờ", "Còn 12 phút"; `null` khi đã qua hạn. */
export function remainingLabel(iso: string, nowMs: number): string | null {
  const t = Date.parse(iso);
  if (!Number.isFinite(t) || t <= nowMs) return null;
  const minutes = Math.ceil((t - nowMs) / 60_000);
  if (minutes < 60) return `Còn ${minutes} phút`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    const rest = minutes % 60;
    return rest > 0 && hours < 6 ? `Còn ${hours} giờ ${rest} phút` : `Còn ${hours} giờ`;
  }
  return `Còn ${Math.floor(hours / 24)} ngày`;
}

/** Dòng chữ gọn cho đánh giá: chỉ các loại có lượt, nhiều lượt trước ("Khả thi 6 · Sáng tạo 4"). */
export function reactionSummary(
  reactions: readonly { readonly type: FeedReactionType; readonly count: number }[],
): string {
  return [...reactions]
    .filter((r) => r.count > 0)
    .sort(
      (a, b) =>
        b.count - a.count || REACTION_ORDER.indexOf(a.type) - REACTION_ORDER.indexOf(b.type),
    )
    .map((r) => `${REACTION_LABELS[r.type]} ${r.count}`)
    .join(" · ");
}

/** Chữ trên nút mở đánh giá: `null` là chưa tải, chuỗi rỗng là bài chưa có lượt nào. */
export function reactionToggleLabel(summary: string | null): string {
  if (summary === null) return "Xem đánh giá";
  return summary === "" ? "Chưa có đánh giá" : summary;
}

/** Ai được gửi yêu cầu kết nối từ một góp ý: người đăng với góp ý của người khác, hoặc người góp ý
 * với chính góp ý của mình (API-61 nhận commentId, một trong hai bên của góp ý). */
export function connectRole(
  post: { readonly alias: string; readonly myAlias: string | null },
  comment: { readonly alias: string },
): "poster" | "commenter" | null {
  if (post.myAlias === null) return null;
  const iAmPoster = post.myAlias === post.alias;
  if (iAmPoster) return comment.alias === post.myAlias ? null : "poster";
  return comment.alias === post.myAlias ? "commenter" : null;
}

/**
 * Trả bài vừa bỏ ẩn về đúng chỗ cũ trong danh sách đang xem (#366). Danh sách đã ngắn đi thì chèn cuối;
 * bài đã có lại (tải lại trang) thì giữ nguyên để không hiện hai lần.
 */
export function reinsertPost<T extends { readonly postId: string }>(
  posts: readonly T[],
  post: T,
  index: number,
): readonly T[] {
  if (posts.some((p) => p.postId === post.postId)) return posts;
  const at = Math.max(0, Math.min(index, posts.length));
  return [...posts.slice(0, at), post, ...posts.slice(at)];
}

/** Hạn nộp bài của một đội cho cột Hạn chót (API-174, #368). */
export interface TeamDeadlineItem {
  readonly teamId: string;
  readonly teamName: string;
  readonly competitionId: string;
  readonly competitionTitle: string;
  readonly competitionBannerUrl?: string | null;
  readonly competitionAppearance?: CompetitionAppearance;
  readonly roundId: string;
  readonly roundName: string;
  readonly submissionDeadline: string;
  readonly state: SubmissionDeadlineState;
}

export const TEAM_DEADLINES_URL = "/api/v1/me/submission-deadlines?limit=3";

export const SUBMISSION_STATE_LABELS: Readonly<Record<SubmissionDeadlineState, string>> = {
  NOT_STARTED: "Chưa nộp",
  DRAFT: "Bản nháp",
  SUBMITTED: "Đã nộp",
  LINK_FIX_REQUIRED: "Cần sửa đường dẫn",
};

/** Trang nộp bài của đội ở đúng vòng. */
export function submissionHref(item: Pick<TeamDeadlineItem, "teamId" | "roundId">): string {
  return `/teams/${item.teamId}/submissions/${item.roundId}`;
}

/** Số cuộc thi hiện sẵn trong cột bộ lọc; phần còn lại mở bằng "Xem thêm". */
export const FEED_FILTER_SHORT_LIMIT = 5;

/** Danh sách rút gọn của bộ lọc: các mục đầu, cộng cuộc thi đang chọn nếu nó nằm ngoài phần đó. */
export function shortFilterList<T extends { readonly id: string }>(
  options: readonly T[],
  selectedId: string | null,
  limit = FEED_FILTER_SHORT_LIMIT,
): readonly T[] {
  return options.filter((option, index) => index < limit || option.id === selectedId);
}

/** Thêm mục cho cuộc thi đang lọc nhưng không còn mở đăng ký, để người xem luôn thấy mình đang lọc gì. */
export function withSelectedCompetition<T extends { readonly id: string; readonly title: string }>(
  competitions: readonly T[],
  selectedId: string | null,
): readonly (T | { readonly id: string; readonly title: string })[] {
  if (selectedId === null || competitions.some((c) => c.id === selectedId)) return competitions;
  return [{ id: selectedId, title: "Cuộc thi đang lọc" }, ...competitions];
}
