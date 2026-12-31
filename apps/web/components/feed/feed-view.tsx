"use client";
// Bảng tin ý tưởng (SC-04) theo bản vẽ gọn: cột trái "Đội và cuộc thi của bạn", cột giữa dải Phiên ghép
// đội, ô đăng ý tưởng, lọc theo cuộc thi và danh sách bài ngăn bằng đường kẻ mảnh; cột phải hạn đăng ký
// sắp tới và hạn nộp bài của đội. Trên màn hẹp chỉ còn cột giữa.
import Link from "next/link";
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";

import { ConnectCommentButton } from "@/components/connections/connect-comment-button";
import { ReportDialog } from "@/components/drop/chat/report-dialog";
import { aliasAvatarTone } from "@/components/drop/chat/chat-model";
import { useOpenCompetitions } from "@/components/shell/open-competitions";
import { Button, Dialog, EmptyState, ErrorAlert, Icon, LoadingSkeleton } from "@/components/ui";
import { CompetitionLogo } from "@/components/competitions/competition-logo";
import { cx } from "@/components/ui/cx";
import { competitionColor } from "@/lib/competition-color";
import { formatVnDateTime } from "@/components/organizer/unit-labels";
import { requestPortalJson as api } from "@/lib/portal/api-client";
import { choiceParam, replaceUrlParams } from "@/lib/portal/url-params";
import { useUrlParams } from "@/lib/portal/use-url-params";

import { FeedFilterColumn } from "./feed-filter-column";
import {
  DEADLINE_WARNING_MS,
  DEFAULT_FEED_SORT,
  FEED_COMMENT_LIMIT,
  FEED_POST_LIMIT,
  REACTION_LABELS,
  REACTION_ORDER,
  TAG_LABELS,
  TAG_ORDER,
  aliasInitials,
  connectRole,
  feedPostsUrl,
  parseFeedFilters,
  reactionSummary,
  reactionToggleLabel,
  reinsertPost,
  SUBMISSION_STATE_LABELS,
  submissionHref,
  TEAM_DEADLINES_URL,
  type TeamDeadlineItem,
  relativeTime,
  remainingLabel,
  type FeedCommentItem,
  type FeedCommentTag,
  type FeedPage,
  type FeedPostDetail,
  type FeedPostItem,
  type FeedReactionType,
  type FeedSort,
  withSelectedCompetition,
} from "./feed-model";

export interface FeedTeamItem {
  readonly teamId: string;
  readonly name: string;
  readonly competitionTitle: string;
}

export interface FeedViewProps {
  /** Khách chỉ đọc trích đoạn (G04), không đăng, không góp ý. */
  readonly guest: boolean;
  readonly teams: readonly FeedTeamItem[];
  /** Trang bài đầu tiên máy chủ đọc sẵn (T-504); bỏ trống thì trình duyệt tự tải. */
  readonly initialPage?: FeedPage<FeedPostItem> | undefined;
  /** Giờ máy chủ lúc dựng trang, để "2 giờ trước" giống nhau ở máy chủ và trình duyệt. */
  readonly initialNowMs: number;
}

interface FeedListState {
  readonly key: string;
  readonly posts: readonly FeedPostItem[];
  readonly page: number;
  readonly totalPages: number;
  readonly error: string;
}

const feedKey = (filter: string | null, sort: FeedSort, reloadToken: number) =>
  `${filter ?? "all"}|${sort}|${reloadToken}`;

const fieldClass =
  "block w-full rounded-md border border-border-control bg-surface px-3 py-2 text-base text-text hover:border-primary focus:border-primary";

/** Thông báo ngắn ở đáy màn hình, tự tắt sau 3 giây, đọc nhẹ bằng role="status". */
/** Thao tác kèm thông báo, ví dụ "Hoàn tác" sau khi ẩn bài. */
interface NoticeAction {
  readonly label: string;
  readonly run: () => void;
}
const NOTICE_MS = 3000;
/** Thông báo có thao tác ở lâu hơn và dừng đếm khi chuột hoặc bàn phím đang ở trên nó. */
const NOTICE_ACTION_MS = 8000;

function useNotice() {
  const [state, setState] = useState<{ text: string; action: NoticeAction | null }>({
    text: "",
    action: null,
  });
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const actionRef = useRef<HTMLButtonElement>(null);
  const focusAction = useRef(false);
  const arm = useCallback((ms: number) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setState({ text: "", action: null }), ms);
  }, []);
  const show = useCallback(
    (text: string, action: NoticeAction | null = null, focus = false) => {
      setState({ text, action });
      focusAction.current = focus && action !== null;
      arm(action ? NOTICE_ACTION_MS : NOTICE_MS);
    },
    [arm],
  );
  useEffect(() => {
    if (!focusAction.current) return;
    focusAction.current = false;
    actionRef.current?.focus();
  }, [state]);
  useEffect(() => () => clearTimeout(timer.current), []);
  const { text, action } = state;
  const node = (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 bottom-24 z-(--z-dialog) flex justify-center px-4 md:bottom-8"
    >
      {text && (
        <div
          className="ui-pop pointer-events-auto flex items-center gap-4 rounded-md bg-cta px-4 py-2 text-sm font-medium text-white shadow-lg"
          onMouseEnter={() => action && clearTimeout(timer.current)}
          onMouseLeave={() => action && arm(NOTICE_ACTION_MS)}
          onFocus={() => action && clearTimeout(timer.current)}
          onBlur={() => action && arm(NOTICE_ACTION_MS)}
        >
          <p>{text}</p>
          {action && (
            <button
              ref={actionRef}
              type="button"
              onClick={() => {
                clearTimeout(timer.current);
                setState({ text: "", action: null });
                action.run();
              }}
              className="min-h-touch font-semibold underline underline-offset-2"
            >
              {action.label}
            </button>
          )}
        </div>
      )}
    </div>
  );
  return { node, show };
}

export function FeedView({ guest, teams, initialPage, initialNowMs }: FeedViewProps) {
  const open = useOpenCompetitions();
  const competitions = useMemo(() => (open?.kind === "ready" ? open.items : []), [open]);
  // Đồng hồ trang chạy theo giờ máy chủ, cập nhật mỗi phút để "2 giờ trước", "Còn …" không đứng yên
  // và vẫn đúng khi đồng hồ của máy người xem bị lệch.
  const [nowMs, setNowMs] = useState(initialNowMs);
  const serverTime = open?.kind === "ready" ? open.serverTime : null;
  useEffect(() => {
    const serverMs = serverTime === null ? initialNowMs : Date.parse(serverTime);
    const startedAt = Date.now();
    const tick = () => setNowMs(serverMs + (Date.now() - startedAt));
    const first = setTimeout(tick, 0);
    const timer = setInterval(tick, 60_000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [initialNowMs, serverTime]);
  const titleById = useMemo(
    () => new Map(competitions.map((c) => [c.id, c.title] as const)),
    [competitions],
  );
  const notice = useNotice();

  const { competitionId: filter, sort } = parseFeedFilters(useUrlParams());
  const [loadingMore, setLoadingMore] = useState(false);
  const [reloadToken, setReloadToken] = useState(0);
  // Kết quả gắn với khóa (lọc, sắp xếp, lần tải lại): đổi khóa thì danh sách cũ coi như đang tải lại,
  // không cần đặt state đồng bộ trong effect.
  const key = feedKey(filter, sort, reloadToken);
  const [seed] = useState<FeedListState | null>(() =>
    initialPage === undefined
      ? null
      : {
          key: feedKey(filter, sort, 0),
          posts: initialPage.data,
          page: 1,
          totalPages: initialPage.meta.totalPages,
          error: "",
        },
  );
  const [list, setList] = useState<FeedListState | null>(seed);
  const current = list?.key === key ? list : null;
  const posts = current?.posts ?? null;
  const page = current?.page ?? 1;
  const totalPages = current?.totalPages ?? 1;
  const loadError = current?.error ?? "";

  useEffect(() => {
    let alive = true;
    void api<FeedPage<FeedPostItem>>(feedPostsUrl({ page: 1, sort, competitionId: filter })).then(
      (r) => {
        if (!alive) return;
        setList((prev) => {
          if (prev?.key === key) {
            // Đang hiện sẵn danh sách của khóa này: lỗi thì giữ nguyên, và không đè lên bài người xem
            // vừa ẩn hoặc vừa tải thêm trong lúc chờ.
            if (!r.ok || prev !== seed) return prev;
          }
          return r.ok
            ? { key, posts: r.data.data, page: 1, totalPages: r.data.meta.totalPages, error: "" }
            : { key, posts: [], page: 1, totalPages: 1, error: r.problem.message };
        });
      },
    );
    return () => {
      alive = false;
    };
  }, [filter, sort, key, seed]);

  /** Ẩn bài khỏi Bảng tin của riêng mình (API-173): bỏ khỏi danh sách ngay, lỗi thì trả lại chỗ cũ. */
  async function hidePost(post: FeedPostItem) {
    if (!current) return;
    const index = current.posts.findIndex((p) => p.postId === post.postId);
    const restore = () =>
      setList((prev) =>
        prev && prev.key === key ? { ...prev, posts: reinsertPost(prev.posts, post, index) } : prev,
      );
    setList({ ...current, posts: current.posts.filter((p) => p.postId !== post.postId) });
    const r = await api(`/api/v1/feed/posts/${post.postId}/hide`, { method: "PUT" });
    if (!r.ok) {
      restore();
      notice.show(r.problem.message);
      return;
    }
    notice.show(
      `Đã ẩn bài của ${post.alias}.`,
      {
        label: "Hoàn tác",
        run: () => {
          void api(`/api/v1/feed/posts/${post.postId}/hide`, { method: "DELETE" }).then((u) => {
            if (!u.ok) {
              notice.show(u.problem.message);
              return;
            }
            restore();
            notice.show("Đã hiện lại bài.");
          });
        },
      },
      true,
    );
  }

  async function loadMore() {
    if (loadingMore || !current) return;
    setLoadingMore(true);
    const next = page + 1;
    const r = await api<FeedPage<FeedPostItem>>(
      feedPostsUrl({ page: next, sort, competitionId: filter }),
    );
    setLoadingMore(false);
    if (!r.ok) {
      notice.show(r.problem.message);
      return;
    }
    const seen = new Set(current.posts.map((p) => p.postId));
    setList({
      ...current,
      posts: [...current.posts, ...r.data.data.filter((p) => !seen.has(p.postId))],
      page: next,
      totalPages: r.data.meta.totalPages,
    });
  }

  const nextDrop = useMemo(() => {
    const times = competitions
      .map((c) => c.nextDropSessionAt)
      .filter((t): t is string => t !== null && Date.parse(t) > nowMs)
      .sort((a, b) => Date.parse(a) - Date.parse(b));
    return times[0] ?? null;
  }, [competitions, nowMs]);

  const filterOptions = withSelectedCompetition(competitions, filter);

  return (
    // Từ xl: nền trắng tràn ngang, ba cột ngăn bằng hai đường kẻ dọc 1 px chạy hết chiều cao (kiểu báo),
    // tiêu đề cột bên là nhãn nhỏ viết hoa giãn chữ. Dưới xl chỉ còn cột giữa.
    // Khách: -mb-18 = đệm dưới 32 px của main + lề trên 40 px của chân trang. Đã đăng nhập (không có footer): -mb-8.
    <div
      className={cx(
        "xl:-mt-8 xl:grid xl:min-h-[calc(100dvh-4rem)] xl:grid-cols-[232px_minmax(0,1fr)_240px] xl:bg-surface xl:shadow-[0_0_0_100vmax_var(--color-surface)] xl:[clip-path:inset(0_-100vmax)]",
        guest ? "xl:-mb-18" : "xl:-mb-8",
      )}
    >
      <h1 className="sr-only">Bảng tin</h1>

      <aside aria-labelledby="bang-tin-doi" className="hidden xl:block xl:py-8 xl:pr-8">
        <div className="pinned-pane -mr-4 -ml-1 flex flex-col gap-4 pr-4 pl-1">
          <FeedFilterColumn
            competitions={filterOptions}
            selectedId={filter}
            sort={sort}
            onSelect={(competitionId) => replaceUrlParams({ competition: competitionId })}
            onSort={(value) => replaceUrlParams({ sort: choiceParam(value, DEFAULT_FEED_SORT) })}
          />
          <h2
            id="bang-tin-doi"
            className="text-xs font-semibold tracking-wider text-muted uppercase"
          >
            Đội và cuộc thi của bạn
          </h2>
          {guest ? (
            <p className="text-sm text-muted">Đăng nhập để thấy đội và cuộc thi của bạn.</p>
          ) : teams.length === 0 ? (
            <p className="text-sm text-muted">Bạn chưa vào đội nào.</p>
          ) : (
            <ul className="flex flex-col gap-3">
              {teams.slice(0, 4).map((team) => (
                <li key={team.teamId}>
                  <Link
                    href={{ pathname: `/teams/${team.teamId}` }}
                    prefetch={false}
                    className="-mx-2 flex min-h-touch items-center gap-3 rounded-md px-2 py-1 hover:bg-surface-sunken"
                  >
                    <span
                      aria-hidden="true"
                      className={cx(
                        "inline-flex size-9 shrink-0 items-center justify-center rounded-md text-sm font-semibold",
                        aliasAvatarTone(team.name),
                      )}
                    >
                      {aliasInitials(team.name)}
                    </span>
                    <span className="flex min-w-0 flex-col">
                      <span className="truncate text-sm font-medium text-text">{team.name}</span>
                      <span className="truncate text-sm text-muted">{team.competitionTitle}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          <Link
            href={{ pathname: guest ? "/login" : "/teams" }}
            prefetch={false}
            className="text-sm font-medium text-primary hover:underline"
          >
            {guest ? "Đăng nhập" : "Xem tất cả"}
          </Link>
        </div>
      </aside>

      <div className="mx-auto flex w-full max-w-[600px] min-w-0 flex-col gap-6 xl:max-w-none xl:border-x xl:border-border xl:px-8 xl:py-8">
        <DropStrip at={nextDrop} nowMs={nowMs} guest={guest} />
        {guest ? (
          <div className="flex flex-col items-start gap-3 rounded-md border border-dashed border-border-control bg-surface p-4">
            <p className="flex items-center gap-2 font-medium text-text">
              <Icon name="lock" />
              Bạn đang xem bản rút gọn
            </p>
            <p className="text-sm text-muted">
              Để bảo vệ ý tưởng của sinh viên, khách chỉ đọc được vài dòng đầu và không xem góp ý.
            </p>
            <Link
              href={{ pathname: "/login", query: { returnTo: "/feed" } }}
              className="text-sm font-semibold text-primary hover:underline"
            >
              Đăng nhập để đọc đủ và góp ý
            </Link>
          </div>
        ) : (
          <Composer
            competitions={competitions.map((c) => ({ id: c.id, title: c.title }))}
            onPosted={(message) => {
              notice.show(message);
              replaceUrlParams({ competition: "", sort: "" });
              setReloadToken((n) => n + 1);
            }}
          />
        )}

        <div className="flex flex-col gap-0">
          <div className="flex items-end justify-between gap-4 border-b border-border xl:hidden">
            <div
              role="group"
              aria-label="Lọc theo cuộc thi"
              className="-mb-px flex min-w-0 gap-6 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            >
              {[{ id: null, title: "Tất cả" }, ...filterOptions].map((c) => {
                const selected = filter === c.id;
                return (
                  <button
                    key={c.id ?? "all"}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => replaceUrlParams({ competition: c.id ?? "" })}
                    className={cx(
                      "min-h-touch shrink-0 border-b-2 text-sm whitespace-nowrap transition-colors duration-(--duration-fast)",
                      selected
                        ? "border-primary font-semibold text-text"
                        : "border-transparent font-medium text-muted hover:text-text",
                    )}
                  >
                    {c.title}
                  </button>
                );
              })}
            </div>
            <label className="flex shrink-0 items-center gap-2 text-sm text-muted">
              <span className="sr-only">Sắp xếp</span>
              <select
                value={sort}
                onChange={(e) =>
                  replaceUrlParams({ sort: choiceParam(e.target.value, DEFAULT_FEED_SORT) })
                }
                className="min-h-touch rounded-md bg-transparent px-2 text-base font-medium text-muted hover:text-text"
              >
                <option value="createdAt,desc">Mới đăng trước</option>
                <option value="createdAt,asc">Cũ trước</option>
              </select>
            </label>
          </div>

          {loadError && (
            <ErrorAlert
              className="mt-4"
              message={loadError}
              onRetry={() => setReloadToken((n) => n + 1)}
            />
          )}
          {posts === null ? (
            <LoadingSkeleton variant="lines" count={4} label="Đang tải bài đăng" className="mt-6" />
          ) : posts.length === 0 && !loadError ? (
            <EmptyState
              className="mt-6"
              title="Chưa có ý tưởng nào"
              description={guest ? "Quay lại sau nhé." : "Đăng ý tưởng đầu tiên để tìm đồng đội."}
            />
          ) : (
            <ul className="flex flex-col">
              {posts.map((post) => (
                <FeedPostRow
                  key={post.postId}
                  post={post}
                  guest={guest}
                  competitionTitle={
                    post.competitionId ? (titleById.get(post.competitionId) ?? null) : null
                  }
                  nowMs={nowMs}
                  onNotice={notice.show}
                  onHide={() => void hidePost(post)}
                  onDeleted={() => {
                    setList((prev) =>
                      prev && prev.key === key
                        ? { ...prev, posts: prev.posts.filter((p) => p.postId !== post.postId) }
                        : prev,
                    );
                    notice.show("Đã xóa bài của bạn.");
                  }}
                />
              ))}
            </ul>
          )}
          {posts !== null && page < totalPages && (
            <div className="flex justify-center pt-6">
              <Button variant="secondary" loading={loadingMore} onClick={() => void loadMore()}>
                {loadingMore ? "Đang tải…" : "Xem thêm bài"}
              </Button>
            </div>
          )}
        </div>
      </div>

      <aside aria-labelledby="bang-tin-han" className="hidden xl:block xl:py-8 xl:pl-8">
        <div className="pinned-pane -mx-1 flex flex-col gap-4 px-1">
          <div className="flex items-baseline justify-between">
            <h2
              id="bang-tin-han"
              className="text-xs font-semibold tracking-wider text-muted uppercase"
            >
              Hạn chót
            </h2>
            <span className="text-xs font-medium text-muted">GMT+7</span>
          </div>
          {open === null ? (
            <LoadingSkeleton variant="lines" count={3} label="Đang tải hạn chót" />
          ) : competitions.length === 0 ? (
            <p className="text-sm text-muted">Chưa có cuộc thi nào đang mở đăng ký.</p>
          ) : (
            <ul className="flex flex-col gap-5">
              {competitions.slice(0, 3).map((c) => {
                const left = remainingLabel(c.registrationDeadline, nowMs);
                const warn = Date.parse(c.registrationDeadline) - nowMs < DEADLINE_WARNING_MS;
                return (
                  <li
                    key={c.id}
                    className={cx(
                      guest ? GUEST_DEADLINE_ITEM : DEADLINE_ITEM,
                      "border-l-[3px] pl-3",
                    )}
                    style={{ borderLeftColor: competitionColor(c.id, c.appearance?.themeColor) }}
                  >
                    {!guest && (
                      <CompetitionLogo
                        id={c.id}
                        title={c.title}
                        slug={c.slug}
                        bannerUrl={c.bannerUrl}
                        appearance={c.appearance}
                        size="sm"
                        className="row-span-3"
                      />
                    )}
                    <Link
                      href={{ pathname: `/competitions/${c.slug}` }}
                      prefetch={false}
                      className="text-sm font-medium text-text hover:text-primary hover:underline"
                    >
                      {c.title}
                    </Link>
                    <span className="text-sm text-muted">
                      Hạn đăng ký {formatVnDateTime(c.registrationDeadline)}
                    </span>
                    {left && (
                      <span
                        className={cx(
                          "inline-flex items-center gap-1 text-sm",
                          warn ? "font-semibold text-warning" : "text-muted",
                        )}
                      >
                        <Icon name="clock" />
                        {left}
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          {!guest && <TeamDeadlines nowMs={nowMs} />}
          <Link
            href={{ pathname: "/competitions" }}
            prefetch={false}
            className="text-sm font-medium text-primary hover:underline"
          >
            Xem lịch cuộc thi
          </Link>
        </div>
      </aside>
      {notice.node}
    </div>
  );
}

const GUEST_DEADLINE_ITEM = "flex flex-col gap-0.5";
/** Ô hình của cuộc thi ở cột trái, các dòng chữ xếp ở cột phải. */
const DEADLINE_ITEM =
  "grid grid-cols-[auto_minmax(0,1fr)] content-start gap-x-3 gap-y-0.5 [&>*:not(:first-child)]:col-start-2";

/** Hạn nộp bài của các đội người xem đang tham gia (API-174, #368). Không có hạn nào thì không chiếm chỗ. */
function TeamDeadlines({ nowMs }: { readonly nowMs: number }) {
  const [items, setItems] = useState<readonly TeamDeadlineItem[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let alive = true;
    void api<{ data: TeamDeadlineItem[] }>(TEAM_DEADLINES_URL).then((r) => {
      if (!alive) return;
      if (r.ok) setItems(r.data.data);
      else setError(r.problem.message);
    });
    return () => {
      alive = false;
    };
  }, []);
  if (error) return <p className="text-sm text-muted">Không tải được hạn nộp bài của đội.</p>;
  if (items === null)
    return <LoadingSkeleton variant="lines" count={2} label="Đang tải hạn nộp bài của đội" />;
  if (items.length === 0) return null;
  return (
    <section aria-labelledby="bang-tin-han-doi" className="flex flex-col gap-3">
      <h3 id="bang-tin-han-doi" className="text-sm font-semibold text-text">
        Hạn nộp bài của đội bạn
      </h3>
      <ul className="flex flex-col gap-5">
        {items.map((item) => {
          const left = remainingLabel(item.submissionDeadline, nowMs);
          const done = item.state === "SUBMITTED";
          const warn = !done && Date.parse(item.submissionDeadline) - nowMs < DEADLINE_WARNING_MS;
          return (
            <li key={`${item.teamId}:${item.roundId}`} className={DEADLINE_ITEM}>
              <CompetitionLogo
                id={item.competitionId}
                title={item.competitionTitle}
                bannerUrl={item.competitionBannerUrl}
                appearance={item.competitionAppearance}
                size="sm"
                className="row-span-4"
              />
              <Link
                href={{ pathname: submissionHref(item) }}
                prefetch={false}
                className="text-sm font-medium text-text hover:text-primary hover:underline"
              >
                {item.teamName}, {item.roundName}
              </Link>
              <span className="text-sm text-muted">{item.competitionTitle}</span>
              <span className="text-sm text-muted">
                Hạn nộp {formatVnDateTime(item.submissionDeadline)},{" "}
                <span className={cx(done ? "font-medium text-success" : "font-medium text-text")}>
                  {SUBMISSION_STATE_LABELS[item.state]}
                </span>
              </span>
              {left && !done && (
                <span
                  className={cx(
                    "inline-flex items-center gap-1 text-sm",
                    warn ? "font-semibold text-warning" : "text-muted",
                  )}
                >
                  <Icon name="clock" />
                  {left}
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function DropStrip({
  at,
  nowMs,
  guest,
}: {
  readonly at: string | null;
  readonly nowMs: number;
  readonly guest: boolean;
}) {
  const left = at ? remainingLabel(at, nowMs) : null;
  return (
    <div className="flex min-h-12 flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-hero/60 px-3.5 py-2.5">
      <Icon name="clock" className="size-5 shrink-0 text-primary" />
      <p className="min-w-0 flex-1 text-sm">
        {at ? (
          <>
            <span className="font-semibold text-text">Phiên ghép đội {formatVnDateTime(at)}</span>
            {left && <span className="ml-2 text-muted">{left}</span>}
          </>
        ) : (
          <span className="font-medium text-text">Chưa có lịch Phiên ghép đội sắp tới</span>
        )}
      </p>
      <Link
        href={guest ? { pathname: "/login", query: { returnTo: "/drop" } } : { pathname: "/drop" }}
        prefetch={false}
        className="inline-flex min-h-touch items-center gap-1 text-sm font-semibold text-primary hover:underline"
      >
        {at ? "Đăng ký" : "Xem Phiên ghép đội"}
        <Icon name="arrow-right" />
      </Link>
    </div>
  );
}

function Composer({
  competitions,
  onPosted,
}: {
  readonly competitions: readonly { readonly id: string; readonly title: string }[];
  readonly onPosted: (message: string) => void;
}) {
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  const [content, setContent] = useState("");
  const [competitionId, setCompetitionId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const length = Array.from(content).length;
  const tooLong = length > FEED_POST_LIMIT;

  async function submit() {
    if (busy || content.trim() === "" || tooLong) return;
    setBusy(true);
    setError("");
    const r = await api<{ postId: string; alias: string }>("/api/v1/feed/posts", {
      method: "POST",
      body: { content: content.trim(), ...(competitionId ? { competitionId } : {}) },
    });
    setBusy(false);
    if (!r.ok) {
      setError(r.problem.hint ? `${r.problem.message} ${r.problem.hint}` : r.problem.message);
      return;
    }
    setContent("");
    setCompetitionId("");
    setExpanded(false);
    onPosted(`Đã đăng ý tưởng dưới bí danh ${r.data.alias}.`);
  }

  return (
    <form
      className="flex flex-col gap-3 rounded-md border border-border bg-surface p-2"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <div className="flex items-start gap-3">
        <span
          aria-hidden="true"
          className="mt-1 inline-flex size-9 shrink-0 items-center justify-center rounded-full text-muted"
        >
          <Icon name="mask" className="size-5" />
        </span>
        <label htmlFor={`${id}-noi-dung`} className="sr-only">
          Nội dung ý tưởng
        </label>
        <textarea
          id={`${id}-noi-dung`}
          rows={expanded ? 3 : 1}
          value={content}
          maxLength={FEED_POST_LIMIT * 2}
          onFocus={() => setExpanded(true)}
          onChange={(e) => {
            setContent(e.target.value);
            if (error) setError("");
          }}
          placeholder="Bạn đang tìm đồng đội cho ý tưởng nào?"
          aria-describedby={`${id}-goi-y`}
          // Thu gọn trên điện thoại: chữ gợi ý xuống hai dòng, giữ đủ hai dòng để không bị cắt nửa chữ.
          className={cx(
            "min-h-touch min-w-0 flex-1 resize-none bg-transparent py-2.5 text-base text-text placeholder:text-muted",
            !expanded && "overflow-hidden max-sm:min-h-18",
          )}
        />
        {/* Dưới sm không có chỗ cho nút: chạm vào ô là mở rộng và hiện nút Đăng ý tưởng bên dưới. */}
        {!expanded && (
          <Button
            type="submit"
            className="shrink-0 max-sm:hidden"
            onClick={() => setExpanded(true)}
          >
            Đăng ý tưởng
          </Button>
        )}
      </div>
      {expanded && (
        <div className="flex flex-col gap-3 border-t border-border px-2 pt-3 pb-1">
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex min-w-0 items-center gap-2 text-sm whitespace-nowrap text-muted">
              Gắn cuộc thi
              <select
                value={competitionId}
                onChange={(e) => setCompetitionId(e.target.value)}
                className="min-h-touch min-w-0 max-w-56 rounded-md border border-border-control bg-surface px-2 text-base text-text md:text-sm"
              >
                <option value="">Không gắn</option>
                {competitions.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title}
                  </option>
                ))}
              </select>
            </label>
            <span
              id={`${id}-goi-y`}
              className={cx("ml-auto text-sm tabular-nums", tooLong ? "text-danger" : "text-muted")}
            >
              {length}/{FEED_POST_LIMIT}
            </span>
          </div>
          <p className="text-sm text-muted">
            Bài đăng dưới một bí danh mới. Không ghi số điện thoại, email, đường dẫn hay tên trường.
          </p>
          {error && <ErrorAlert message={error} />}
          <div className="flex items-start justify-end gap-2">
            <Button
              variant="secondary"
              className="whitespace-nowrap"
              onClick={() => {
                setExpanded(false);
                setError("");
              }}
            >
              Thu gọn
            </Button>
            <Button
              type="submit"
              loading={busy}
              disabledReason={
                busy
                  ? undefined
                  : content.trim() === ""
                    ? "Viết vài dòng trước khi đăng"
                    : tooLong
                      ? `Tối đa ${FEED_POST_LIMIT} ký tự`
                      : undefined
              }
            >
              {busy ? "Đang đăng…" : "Đăng ý tưởng"}
            </Button>
          </div>
        </div>
      )}
    </form>
  );
}

function FeedPostRow({
  post,
  guest,
  competitionTitle,
  nowMs,
  onNotice,
  onHide,
  onDeleted,
}: {
  readonly post: FeedPostItem;
  readonly guest: boolean;
  readonly competitionTitle: string | null;
  readonly nowMs: number;
  readonly onNotice: (text: string) => void;
  readonly onHide: () => void;
  readonly onDeleted: () => void;
}) {
  const panelId = useId();
  const menuId = useId();
  const [open, setOpen] = useState(false);
  const [focusComposer, setFocusComposer] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [summary, setSummary] = useState<string | null>(() =>
    post.reactions ? reactionSummary(post.reactions) : null,
  );
  const [commentCount, setCommentCount] = useState(post.commentCount);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!menuOpen) return undefined;
    // Mở menu thì đưa focus vào mục đầu để bàn phím dùng được ngay (mẫu menu của WAI-ARIA).
    menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    const outside = (event: MouseEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setMenuOpen(false);
    };
    document.addEventListener("mousedown", outside);
    return () => document.removeEventListener("mousedown", outside);
  }, [menuOpen]);

  function closeMenu(returnFocus: boolean) {
    setMenuOpen(false);
    if (returnFocus) menuButtonRef.current?.focus();
  }

  function handleMenuKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    const items = Array.from(
      event.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]'),
    );
    const index = items.indexOf(document.activeElement as HTMLElement);
    const focusAt = (next: number) => {
      event.preventDefault();
      items[(next + items.length) % items.length]?.focus();
    };
    if (event.key === "ArrowDown") focusAt(index + 1);
    else if (event.key === "ArrowUp") focusAt(index - 1);
    else if (event.key === "Home") focusAt(0);
    else if (event.key === "End") focusAt(items.length - 1);
    else if (event.key === "Escape") {
      event.preventDefault();
      closeMenu(true);
    } else if (event.key === "Tab") closeMenu(false);
  }

  return (
    <li className="flex flex-col gap-3 border-b border-border py-6">
      <div className="flex items-start gap-3">
        <span
          aria-hidden="true"
          className={cx(
            "inline-flex size-9 shrink-0 items-center justify-center rounded-full text-sm font-semibold",
            aliasAvatarTone(post.alias),
          )}
        >
          {aliasInitials(post.alias)}
        </span>
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="flex min-w-0 items-baseline gap-x-2 text-sm">
            <span className="truncate font-semibold text-text">{post.alias}</span>
            <time dateTime={post.createdAt} className="shrink-0 text-muted">
              {relativeTime(post.createdAt, nowMs)}
            </time>
          </span>
          {competitionTitle && (
            <span className="text-sm text-muted [overflow-wrap:anywhere]">{competitionTitle}</span>
          )}
        </div>
        {!guest && (
          <div ref={menuRef} className="relative">
            <button
              ref={menuButtonRef}
              type="button"
              aria-label={`Tùy chọn bài của ${post.alias}`}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              aria-controls={menuOpen ? menuId : undefined}
              onClick={() => setMenuOpen((v) => !v)}
              className="inline-flex min-h-touch min-w-touch items-center justify-center rounded-full text-muted hover:bg-surface-sunken hover:text-text"
            >
              <Icon name="more" className="size-5" />
            </button>
            {menuOpen && (
              <div
                id={menuId}
                role="menu"
                aria-label={`Tùy chọn bài của ${post.alias}`}
                onKeyDown={handleMenuKeyDown}
                className="absolute right-0 z-(--z-dropdown) mt-1 w-56 rounded-md border border-border bg-surface p-1 shadow-md"
              >
                <button
                  type="button"
                  role="menuitem"
                  tabIndex={-1}
                  onClick={() => {
                    closeMenu(false);
                    onHide();
                  }}
                  className="flex min-h-touch w-full items-center gap-3 rounded-sm px-3 text-left text-sm font-medium text-text hover:bg-surface-sunken"
                >
                  <Icon name="eye-off" />
                  Ẩn bài này
                </button>
                <button
                  type="button"
                  role="menuitem"
                  tabIndex={-1}
                  onClick={() => {
                    // Đưa focus về nút "⋯" trước khi mở hộp thoại để đóng hộp thoại thì focus quay lại đó.
                    closeMenu(true);
                    setReporting(true);
                  }}
                  className="flex min-h-touch w-full items-center gap-3 rounded-sm px-3 text-left text-sm font-medium text-danger hover:bg-danger-subtle"
                >
                  <Icon name="flag" />
                  Báo cáo bài đăng
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      <p className="text-base leading-relaxed break-words whitespace-pre-line text-text">
        {post.content}
      </p>

      {guest ? (
        <Link
          href={{ pathname: "/login", query: { returnTo: "/feed" } }}
          className="text-sm font-semibold text-primary hover:underline"
        >
          Đăng nhập để đọc đủ và góp ý
        </Link>
      ) : (
        <div className="flex flex-wrap items-center gap-x-6 gap-y-1">
          <button
            type="button"
            aria-controls={panelId}
            aria-expanded={open}
            onClick={() => setOpen((v) => !v)}
            className="mr-auto min-h-touch text-left text-sm text-muted hover:text-text"
          >
            {reactionToggleLabel(summary)}
          </button>
          <button
            type="button"
            aria-controls={panelId}
            aria-expanded={open}
            onClick={() => {
              setFocusComposer(false);
              setOpen((v) => !v);
            }}
            className="min-h-touch text-sm font-semibold text-primary hover:underline"
          >
            Góp ý {commentCount}
          </button>
          <button
            type="button"
            aria-controls={panelId}
            onClick={() => {
              setOpen(true);
              setFocusComposer(true);
            }}
            className="min-h-touch text-sm font-semibold text-primary hover:underline"
          >
            Kết nối ẩn danh
          </button>
        </div>
      )}

      <div id={panelId}>
        {open && !guest && (
          <PostPanel
            post={post}
            nowMs={nowMs}
            focusComposer={focusComposer}
            onSummary={setSummary}
            onCommented={() => setCommentCount((n) => n + 1)}
            onNotice={onNotice}
            onDeleted={onDeleted}
          />
        )}
      </div>

      <ReportDialog
        open={reporting}
        author={post.alias}
        excerpt={post.content}
        title="Báo cáo bài đăng"
        subject="Bài"
        onClose={() => setReporting(false)}
        onSubmit={async (reason, note) => {
          const r = await api("/api/v1/reports", {
            method: "POST",
            body: {
              targetType: "FEED_POST",
              targetId: post.postId,
              reason,
              ...(note ? { note } : {}),
            },
          });
          if (!r.ok) return r.problem.message;
          setReporting(false);
          onNotice(`Đã gửi báo cáo bài của ${post.alias}. Bộ phận kiểm duyệt sẽ xem xét.`);
          return null;
        }}
      />
    </li>
  );
}

function PostPanel({
  post,
  nowMs,
  focusComposer,
  onSummary,
  onCommented,
  onNotice,
  onDeleted,
}: {
  readonly post: FeedPostItem;
  readonly nowMs: number;
  readonly focusComposer: boolean;
  readonly onSummary: (text: string) => void;
  readonly onCommented: () => void;
  readonly onNotice: (text: string) => void;
  readonly onDeleted: () => void;
}) {
  const id = useId();
  const [detail, setDetail] = useState<FeedPostDetail | null>(null);
  const [comments, setComments] = useState<FeedCommentItem[] | null>(null);
  const [error, setError] = useState("");
  const [pending, setPending] = useState<FeedReactionType | null>(null);
  const [tag, setTag] = useState<FeedCommentTag>("JOIN_TEAM");
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState("");
  const [reporting, setReporting] = useState<FeedCommentItem | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    let alive = true;
    void Promise.all([
      api<FeedPostDetail>(`/api/v1/feed/posts/${post.postId}`),
      api<FeedPage<FeedCommentItem>>(`/api/v1/feed/posts/${post.postId}/comments?page=1&size=20`),
    ]).then(([d, c]) => {
      if (!alive) return;
      if (!d.ok || !c.ok) {
        setError(
          (!d.ok ? d.problem : !c.ok ? c.problem : null)?.message ?? "Không tải được góp ý.",
        );
        return;
      }
      setDetail(d.data);
      onSummary(reactionSummary(d.data.reactions));
      setComments([...c.data.data]);
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- chỉ tải lại khi đổi bài
  }, [post.postId]);

  useEffect(() => {
    if (focusComposer && detail) inputRef.current?.focus();
  }, [focusComposer, detail]);

  async function toggle(type: FeedReactionType) {
    if (!detail || pending) return;
    const on = detail.myReactions.includes(type);
    setPending(type);
    const r = await api(`/api/v1/feed/posts/${post.postId}/reactions/${type}`, {
      method: on ? "DELETE" : "PUT",
    });
    setPending(null);
    if (!r.ok) {
      onNotice(r.problem.message);
      return;
    }
    const next: FeedPostDetail = {
      ...detail,
      myReactions: on
        ? detail.myReactions.filter((t) => t !== type)
        : [...detail.myReactions, type],
      reactions: detail.reactions.map((x) =>
        x.type === type ? { ...x, count: Math.max(0, x.count + (on ? -1 : 1)) } : x,
      ),
    };
    setDetail(next);
    onSummary(reactionSummary(next.reactions));
  }

  async function send() {
    if (sending || text.trim() === "") return;
    setSending(true);
    setSendError("");
    const r = await api<FeedCommentItem>(`/api/v1/feed/posts/${post.postId}/comments`, {
      method: "POST",
      body: { content: text.trim(), tag },
    });
    setSending(false);
    if (!r.ok) {
      setSendError(r.problem.message);
      return;
    }
    setText("");
    setComments((list) => [...(list ?? []), r.data]);
    setDetail((d) => (d && d.myAlias === null ? { ...d, myAlias: r.data.alias } : d));
    onCommented();
  }

  async function deletePost() {
    if (deleting) return;
    setDeleting(true);
    setDeleteError("");
    const r = await api(`/api/v1/feed/posts/${post.postId}`, { method: "DELETE" });
    setDeleting(false);
    if (!r.ok) {
      setDeleteError(r.problem.message);
      return;
    }
    setConfirmingDelete(false);
    onDeleted();
  }

  if (error) return <ErrorAlert message={error} />;
  if (!detail || !comments)
    return <LoadingSkeleton variant="lines" count={3} label="Đang tải góp ý" />;

  const iAmPoster = detail.myAlias !== null && detail.myAlias === detail.alias;
  const length = Array.from(text).length;

  return (
    <div className="flex flex-col gap-4 rounded-md bg-surface-page p-4">
      <div role="group" aria-label="Đánh giá ý tưởng" className="flex flex-wrap gap-2">
        {REACTION_ORDER.map((type) => {
          const on = detail.myReactions.includes(type);
          const count = detail.reactions.find((x) => x.type === type)?.count ?? 0;
          return (
            <button
              key={type}
              type="button"
              aria-pressed={on}
              disabled={pending !== null}
              onClick={() => void toggle(type)}
              className={cx(
                "inline-flex min-h-8 items-center gap-2 rounded-full border px-3 text-sm pointer-coarse:min-h-touch",
                on
                  ? "border-primary bg-primary-subtle font-semibold text-primary"
                  : "border-border-control bg-surface font-medium text-text hover:border-primary",
              )}
            >
              {REACTION_LABELS[type]}
              <span className="tabular-nums">{count}</span>
            </button>
          );
        })}
      </div>

      {comments.length === 0 ? (
        <p className="text-sm text-muted">Chưa có góp ý nào.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {comments.map((c) => {
            const role = connectRole(detail, c);
            return (
              <li key={c.commentId} className="flex flex-col gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-sm bg-success-subtle px-2 py-0.5 text-xs font-semibold text-success">
                    {TAG_LABELS[c.tag]}
                  </span>
                  <span className="text-sm font-semibold text-text">
                    {c.alias}
                    {c.alias === detail.myAlias && (
                      <span className="font-normal text-muted"> (bạn)</span>
                    )}
                  </span>
                  <span className="text-sm text-muted">{relativeTime(c.createdAt, nowMs)}</span>
                  {c.alias !== detail.myAlias && (
                    <button
                      type="button"
                      aria-label={`Báo cáo góp ý của ${c.alias}`}
                      onClick={() => setReporting(c)}
                      className="ml-auto inline-flex min-h-8 items-center gap-1 rounded-sm px-1 text-sm text-muted hover:text-danger pointer-coarse:min-h-touch"
                    >
                      <Icon name="flag" />
                      Báo cáo
                    </button>
                  )}
                </div>
                <p className="text-sm break-words whitespace-pre-line text-text">{c.content}</p>
                {role && (
                  <ConnectCommentButton
                    commentId={c.commentId}
                    label={role === "poster" ? "Kết nối ẩn danh" : "Kết nối với người đăng"}
                    onRequested={() =>
                      onNotice("Đã gửi yêu cầu kết nối. Theo dõi ở trang Kết nối.")
                    }
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}

      <form
        className="flex flex-col gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        {!iAmPoster && (
          <p className="text-sm text-muted">
            Muốn kết nối ẩn danh với người đăng? Gửi một góp ý, rồi bấm Kết nối với người đăng ở góp
            ý của bạn.
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor={`${id}-nhan`} className="text-sm text-muted">
            Nhãn
          </label>
          <select
            id={`${id}-nhan`}
            value={tag}
            onChange={(e) => setTag(e.target.value as FeedCommentTag)}
            className="min-h-touch rounded-md border border-border-control bg-surface px-2 text-base text-text md:text-sm"
          >
            {TAG_ORDER.map((t) => (
              <option key={t} value={t}>
                {TAG_LABELS[t]}
              </option>
            ))}
          </select>
          <span
            className={cx(
              "ml-auto text-sm tabular-nums",
              length > FEED_COMMENT_LIMIT ? "text-danger" : "text-muted",
            )}
          >
            {length}/{FEED_COMMENT_LIMIT}
          </span>
        </div>
        <label htmlFor={`${id}-gop-y`} className="sr-only">
          Góp ý cho bài của {post.alias}
        </label>
        <textarea
          id={`${id}-gop-y`}
          ref={inputRef}
          rows={2}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            if (sendError) setSendError("");
          }}
          placeholder="Viết góp ý…"
          className={fieldClass}
        />
        {sendError && <ErrorAlert message={sendError} />}
        <div className="flex justify-end">
          <Button
            type="submit"
            size="sm"
            loading={sending}
            disabledReason={
              sending
                ? undefined
                : text.trim() === ""
                  ? "Viết góp ý trước khi gửi"
                  : length > FEED_COMMENT_LIMIT
                    ? `Tối đa ${FEED_COMMENT_LIMIT} ký tự`
                    : undefined
            }
          >
            {sending ? "Đang gửi…" : "Gửi góp ý"}
          </Button>
        </div>
      </form>

      {iAmPoster && (
        <div className="border-t border-border pt-3">
          <Button
            variant="danger-outline"
            size="sm"
            onClick={() => {
              setDeleteError("");
              setConfirmingDelete(true);
            }}
          >
            Xóa bài của tôi
          </Button>
        </div>
      )}

      <ReportDialog
        key={reporting?.commentId ?? "none"}
        open={reporting !== null}
        author={reporting?.alias ?? ""}
        excerpt={reporting?.content}
        title="Báo cáo góp ý"
        subject="Góp ý"
        onClose={() => setReporting(null)}
        onSubmit={async (reason, note) => {
          if (!reporting) return null;
          const r = await api("/api/v1/reports", {
            method: "POST",
            body: {
              targetType: "FEED_COMMENT",
              targetId: reporting.commentId,
              reason,
              ...(note ? { note } : {}),
            },
          });
          if (!r.ok) return r.problem.message;
          setReporting(null);
          onNotice(`Đã gửi báo cáo góp ý của ${reporting.alias}. Bộ phận kiểm duyệt sẽ xem xét.`);
          return null;
        }}
      />

      <Dialog
        open={confirmingDelete}
        onClose={() => {
          if (!deleting) setConfirmingDelete(false);
        }}
        title="Xóa bài này?"
        description="Bài và các góp ý không còn hiện trên Bảng tin. Các kênh kết nối mở từ bài này cũng đóng. Không thể hoàn tác."
        closeDisabled={deleting}
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => setConfirmingDelete(false)}
              aria-disabled={deleting || undefined}
            >
              Giữ lại
            </Button>
            <Button variant="danger" loading={deleting} onClick={() => void deletePost()}>
              {deleting ? "Đang xóa…" : "Xóa bài"}
            </Button>
          </>
        }
      >
        {deleteError && <ErrorAlert message={deleteError} />}
      </Dialog>
    </div>
  );
}
