"use client";
// SC-12 (T-078): thông báo kết quả bảo mật Lớp 2 của một đội. Dữ liệu lấy từ API-39 ở trình duyệt với
// `cache: "no-store"`, không có trong HTML của trang. Đội khác hoặc người ngoài đội nhận 404 chung (QT10).
import type { Route } from "next";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { CompetitionLogo } from "@/components/competitions/competition-logo";
import { PrizeEmblem, hasPrizeEmblem } from "@/components/competitions/prize-emblem";
import { StageBackdrop } from "@/components/competitions/stage-backdrop";
import {
  Button,
  EmptyState,
  ErrorAlert,
  Icon,
  LoadingSkeleton,
  NotFoundState,
  StatusBadge,
} from "@/components/ui";
import { actionStyles } from "@/components/ui/action-styles";
import { cx } from "@/components/ui/cx";
import { competitionStage } from "@/lib/competition-color";
import { schoolVisual } from "@/lib/schools";

import {
  CSRF_HEADER,
  EMPTY_TEAM_RESULTS_CONTEXT,
  NETWORK_PROBLEM,
  OUTCOME_HEADINGS,
  SESSION_API_PATH,
  certificateFileName,
  certificatePath,
  classifyCertificate,
  classifyPostChoice,
  classifyTeam,
  competitionDetailPath,
  formatPublishTime,
  mergeCompetitionMeta,
  parseTeamContext,
  postChoicePath,
  resolveMedal,
  teamResultsPath,
  teamSpacePath,
  type PostChoice,
  type Problem,
  type TeamResult,
  type TeamResultsContext,
  type TeamState,
} from "./outcome-logic";

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

interface ResultCardProps {
  readonly teamId: string;
  readonly context: TeamResultsContext;
  readonly result: TeamResult;
  readonly onChoiceSaved: (resultId: string, choice: PostChoice) => void;
}

function CertificateButton({
  teamId,
  result,
}: {
  readonly teamId: string;
  readonly result: TeamResult;
}) {
  const [isLoading, setIsLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const isBusyRef = useRef(false);

  async function download() {
    if (isBusyRef.current) return;
    isBusyRef.current = true;
    setIsLoading(true);
    setMessage(null);
    try {
      const response = await fetch(certificatePath(teamId, result.resultId), {
        credentials: "same-origin",
        cache: "no-store",
      });
      const outcome = classifyCertificate(response.status, response.headers.get("content-type"));
      if (outcome.kind === "ready") {
        const url = URL.createObjectURL(await response.blob());
        const link = document.createElement("a");
        link.href = url;
        link.download = certificateFileName(teamId, result.resultId);
        link.click();
        URL.revokeObjectURL(url);
      } else if (outcome.kind === "not-ready") {
        setMessage("Chứng nhận đang được tạo. Thử lại sau ít phút.");
      } else {
        setMessage("Chưa tải được chứng nhận. Thử lại sau ít phút.");
      }
    } catch {
      setMessage(NETWORK_PROBLEM.message + " " + NETWORK_PROBLEM.hint);
    } finally {
      isBusyRef.current = false;
      setIsLoading(false);
    }
  }

  return (
    <section
      aria-label="Chứng nhận thành tích"
      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-surface-sunken/50 px-4 py-3.5"
    >
      <div className="min-w-0">
        <p className="font-semibold text-text">Chứng nhận thành tích</p>
        <p className="text-sm text-muted">Tải bản ảnh PNG chính thức của đội.</p>
        {message && (
          <p role="status" className="mt-1.5 text-sm text-muted">
            {message}
          </p>
        )}
      </div>
      <Button type="button" variant="primary" loading={isLoading} onClick={() => void download()}>
        Tải Chứng nhận thành tích
      </Button>
    </section>
  );
}

const CHOICES: readonly {
  readonly value: PostChoice;
  readonly label: string;
  readonly note: string;
}[] = [
  {
    value: "POST_TO_FEED",
    label: "Công bố ý tưởng lên Bảng tin",
    note: "Đăng dưới một bí danh mới để tìm góp ý.",
  },
  {
    value: "ARCHIVE_PRIVATE",
    label: "Lưu trữ nội bộ trong hồ sơ",
    note: "Chỉ đội bạn xem được.",
  },
];

function PostChoiceForm({ teamId, result, onChoiceSaved }: ResultCardProps) {
  const [content, setContent] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const trimmed = content.trim();
  const length = Array.from(trimmed).length;
  const [value, setValue] = useState<PostChoice | "">("");
  const [isSaving, setIsSaving] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const isBusyRef = useRef(false);

  async function submit() {
    if (isBusyRef.current) return;
    if (value === "") {
      setHint("Chọn một trong hai cách xử lý ý tưởng.");
      return;
    }
    if (value === "POST_TO_FEED") {
      if (length < 1 || length > 300) {
        setHint("Nhập ý tưởng từ 1 đến 300 ký tự.");
        return;
      }
      if (!confirmed) {
        setHint("Xem lại và xác nhận nội dung trước khi đăng.");
        return;
      }
    }
    isBusyRef.current = true;
    setIsSaving(true);
    setProblem(null);
    setHint(null);
    try {
      const session = await fetch(SESSION_API_PATH, {
        credentials: "same-origin",
        cache: "no-store",
      });
      const sessionBody = (await readJson(session)) as { csrfToken?: unknown } | null;
      const csrfToken = typeof sessionBody?.csrfToken === "string" ? sessionBody.csrfToken : "";
      const response = await fetch(postChoicePath(teamId, result.resultId), {
        method: "PUT",
        credentials: "same-origin",
        headers: { "content-type": "application/json", [CSRF_HEADER]: csrfToken },
        body: JSON.stringify(
          value === "POST_TO_FEED"
            ? { postChoice: value, content: trimmed }
            : { postChoice: value },
        ),
      });
      const outcome = classifyPostChoice(response.status, await readJson(response));
      if (outcome.kind === "saved") onChoiceSaved(result.resultId, value);
      else if (outcome.kind === "unauthenticated") {
        setProblem({ message: "Phiên đăng nhập đã hết hạn.", hint: "Đăng nhập lại rồi chọn lại." });
      } else setProblem(outcome.problem);
    } catch {
      setProblem(NETWORK_PROBLEM);
    } finally {
      isBusyRef.current = false;
      setIsSaving(false);
    }
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <fieldset className="flex flex-col gap-2.5" disabled={isSaving}>
        <legend className="font-semibold text-text">Bạn muốn làm gì với ý tưởng?</legend>
        <p className="text-sm text-muted">
          Không tự đăng nếu đội chưa chọn. Chỉ Trưởng nhóm chọn được.
        </p>
        {CHOICES.map((choice) => (
          <label
            key={choice.value}
            className="flex min-h-touch cursor-pointer items-start gap-3 rounded-lg border border-border-control bg-surface p-3.5 transition-colors hover:border-primary has-checked:border-primary has-checked:bg-hero/50"
          >
            <input
              type="radio"
              name={`post-choice-${result.resultId}`}
              className="mt-0.5 size-6 shrink-0 accent-primary"
              checked={value === choice.value}
              onChange={() => {
                setValue(choice.value);
                setConfirmed(false);
                setProblem(null);
                setHint(null);
              }}
            />
            <span>
              <span className="block font-medium">{choice.label}</span>
              <span className="block text-sm text-muted">{choice.note}</span>
            </span>
          </label>
        ))}
        {value === "POST_TO_FEED" && (
          <div className="grid min-w-0 gap-3 rounded-md border border-border p-3">
            <label className="grid gap-1 font-medium">
              Nội dung ý tưởng
              <textarea
                rows={4}
                className="w-full rounded-md border border-border-control bg-surface p-3 font-normal"
                value={content}
                onChange={(e) => {
                  setContent(e.target.value);
                  setConfirmed(false);
                  setHint(null);
                  setProblem(null);
                }}
              />
            </label>
            <p className="text-sm text-muted">
              {length}/300 ký tự. Tránh ghi tên, thông tin liên hệ hoặc dữ liệu riêng của đội.
            </p>
            {length > 0 && length <= 300 && (
              <>
                <p className="font-medium">Xem trước bài đăng ẩn danh</p>
                <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{trimmed}</p>
                <label className="flex min-h-touch items-center gap-3">
                  <input
                    type="checkbox"
                    className="size-6 shrink-0 accent-primary"
                    checked={confirmed}
                    onChange={(e) => {
                      setConfirmed(e.target.checked);
                      setHint(null);
                    }}
                  />
                  Tôi xác nhận đăng nội dung trên lên Bảng tin.
                </label>
              </>
            )}
          </div>
        )}
      </fieldset>
      {hint && (
        <p role="alert" className="mt-2 text-sm text-danger">
          {hint}
        </p>
      )}
      {problem && (
        <div className="mt-3">
          <ErrorAlert
            message={problem.message}
            hint={problem.hint}
            correlationId={problem.correlationId}
          />
        </div>
      )}
      <Button type="submit" variant="cta" className="mt-3 w-full sm:w-auto" loading={isSaving}>
        Lưu lựa chọn
      </Button>
    </form>
  );
}

const RESULT_LABELS = {
  AWARDED: "Đạt giải",
  ADVANCED: "Đi tiếp",
  ELIMINATED: "Không đạt",
} as const;

/** Đội đạt giải và đi tiếp đứng trên sân khấu mang màu cuộc thi (T-553); dừng bước giữ nền trắng. */
function ResultHeader({
  teamId,
  context,
  result,
}: {
  readonly teamId: string;
  readonly context: TeamResultsContext;
  readonly result: TeamResult;
}) {
  const roundMeta = context.roundsById[result.roundId];
  const roundName = result.roundName ?? roundMeta?.name ?? null;
  const publishedAt = roundMeta?.publishedAt ?? null;
  const roundSummary =
    roundName !== null && publishedAt !== null
      ? `${roundName} · Công bố lúc ${formatPublishTime(publishedAt)}`
      : roundName !== null
        ? roundName
        : publishedAt !== null
          ? `Công bố lúc ${formatPublishTime(publishedAt)}`
          : null;
  const competition = context.competition;

  if (result.outcome === "ELIMINATED") {
    return (
      <div className="border-b border-border bg-surface px-5 py-5 sm:px-7 sm:py-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0 text-sm text-muted">
            {competition && <span className="font-medium text-text">{competition.title}</span>}
            {competition && roundSummary && <span aria-hidden="true"> · </span>}
            {roundSummary && <span>{roundSummary}</span>}
          </div>
          <StatusBadge status="REJECTED" label={RESULT_LABELS.ELIMINATED} />
        </div>
        <h2 className="mt-1.5 text-xl font-bold text-text sm:text-2xl">
          {OUTCOME_HEADINGS.ELIMINATED}
        </h2>
      </div>
    );
  }

  const isAwarded = result.outcome === "AWARDED";
  const appearance = competition?.appearance ?? null;
  const themeColor = appearance?.themeColor;
  const stageId = competition?.id ?? teamId;
  const medal = resolveMedal(result);
  const showEmblem = isAwarded && hasPrizeEmblem(appearance);
  const showLogo = competition !== null && Boolean(appearance?.logoUrl || competition.bannerUrl);

  return (
    <div
      className="relative isolate overflow-hidden px-6 py-6 sm:px-8 sm:py-8"
      style={competitionStage(stageId, themeColor)}
    >
      <StageBackdrop id={stageId} themeColor={themeColor} url={appearance?.resultsBackgroundUrl} />
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          {showLogo && (
            <CompetitionLogo
              id={stageId}
              title={competition.title}
              slug={competition.slug}
              bannerUrl={competition.bannerUrl}
              appearance={appearance}
              size="sm"
            />
          )}
          <div className="min-w-0 text-sm text-white">
            {competition && (
              <p className="font-semibold [overflow-wrap:anywhere]">{competition.title}</p>
            )}
            {roundSummary && <p className="[overflow-wrap:anywhere]">{roundSummary}</p>}
          </div>
        </div>
        <StatusBadge status="APPROVED" label={RESULT_LABELS[result.outcome]} />
      </div>

      <div
        className={cx(
          "mt-5 grid min-w-0 items-center gap-6",
          showEmblem && "sm:grid-cols-[minmax(0,1fr)_auto]",
        )}
      >
        <div className="flex min-w-0 flex-col gap-1.5">
          <h2
            className={cx(
              "font-semibold",
              isAwarded && result.awardTitle
                ? "text-base text-white sm:text-lg"
                : "text-2xl text-(--stage-accent) sm:text-3xl",
            )}
          >
            {OUTCOME_HEADINGS[result.outcome]}
          </h2>
          {isAwarded && result.awardTitle && (
            <p className="text-3xl leading-[1.12] font-bold tracking-[-0.025em] text-(--stage-accent) [overflow-wrap:anywhere] sm:text-4xl lg:text-5xl">
              {result.awardTitle}
            </p>
          )}
        </div>
        {showEmblem && (
          <PrizeEmblem
            appearance={appearance}
            medal={medal}
            className="order-first w-20 sm:order-last sm:w-28"
          />
        )}
      </div>

      {(context.teamName !== null || context.schools.length > 0) && (
        <div className="mt-5 flex min-w-0 flex-col gap-y-2.5 border-t border-white/20 pt-4 text-sm text-white">
          {context.teamName && (
            <p className="text-lg font-semibold text-white [overflow-wrap:anywhere]">
              {context.teamName}
            </p>
          )}
          {context.schools.length > 0 && (
            <ul
              aria-label="Trường của đội"
              className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2"
            >
              {context.schools.map((school) => {
                const { logoSrc } = schoolVisual(school.code);
                return (
                  <li key={school.code} className="flex min-w-0 items-center gap-2">
                    {logoSrc !== null && (
                      <Image
                        src={logoSrc}
                        alt=""
                        width={28}
                        height={28}
                        className="size-7 shrink-0 rounded-full bg-white object-contain p-0.5"
                      />
                    )}
                    <span className="min-w-0">
                      <span className="font-semibold">{school.code}</span>
                      <span> · {school.name}</span>
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

function ResultCard(props: ResultCardProps) {
  const { teamId, context, result } = props;
  const hasCertificate = result.outcome === "AWARDED" && result.certificateAvailable;
  const hasBody =
    result.extraAwards.length > 0 ||
    Boolean(result.councilComment) ||
    hasCertificate ||
    result.outcome === "ELIMINATED";

  return (
    <article className="overflow-hidden rounded-xl border border-border bg-surface">
      <ResultHeader teamId={teamId} context={context} result={result} />
      {hasBody && (
        <div className="flex flex-col gap-5 p-5 sm:px-8 sm:py-6">
          {result.extraAwards.length > 0 && (
            <section aria-label="Giải phụ">
              <h3 className="text-xs font-semibold tracking-wider text-muted uppercase">
                Đội nhận thêm giải
              </h3>
              <ul className="mt-2 flex flex-wrap gap-2">
                {result.extraAwards.map((title) => (
                  <li
                    key={title}
                    className="rounded-lg border border-border bg-surface-sunken px-3.5 py-2 text-base font-semibold text-text [overflow-wrap:anywhere]"
                  >
                    {title}
                  </li>
                ))}
              </ul>
            </section>
          )}
          {result.councilComment && (
            <section aria-label="Nhận xét của Hội đồng chấm">
              <h3 className="text-xs font-semibold tracking-wider text-muted uppercase">
                Nhận xét của Hội đồng chấm
              </h3>
              <p className="mt-2 rounded-lg border border-border border-l-[3px] border-l-primary bg-surface-sunken/60 px-4 py-3.5 text-base leading-relaxed whitespace-pre-line text-text [overflow-wrap:anywhere]">
                {result.councilComment}
              </p>
            </section>
          )}
          {hasCertificate && <CertificateButton teamId={teamId} result={result} />}
          {result.outcome === "ELIMINATED" &&
            (result.postChoice === null || result.postChoice === undefined ? (
              context.isLeader ? (
                <PostChoiceForm {...props} />
              ) : (
                <p className="text-sm text-muted">
                  Chỉ trưởng nhóm được chọn cách lưu hoặc công bố ý tưởng.
                </p>
              )
            ) : (
              <p
                role="status"
                className="rounded-lg border border-border bg-surface-sunken px-4 py-3 text-sm font-medium text-text"
              >
                {result.postChoice === "POST_TO_FEED"
                  ? "Đội đã chọn công bố ý tưởng lên Bảng tin."
                  : "Đội đã chọn lưu trữ nội bộ trong hồ sơ."}
              </p>
            ))}
        </div>
      )}
    </article>
  );
}

export function TeamResultsView({
  teamId,
  results,
  context,
  onChoiceSaved,
}: {
  readonly teamId: string;
  readonly results: readonly TeamResult[];
  readonly context: TeamResultsContext;
  readonly onChoiceSaved: (resultId: string, choice: PostChoice) => void;
}) {
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href={`/teams/${teamId}` as Route}
          className="inline-flex min-h-target items-center gap-1.5 text-sm font-medium text-muted transition-colors hover:text-primary"
        >
          ← Không gian đội
        </Link>
        {context.competition?.slug && (
          <Link
            href={`/competitions/${context.competition.slug}/results` as Route}
            className={actionStyles("secondary")}
          >
            Xem bảng kết quả công khai
          </Link>
        )}
      </div>
      <div className="mt-3 flex flex-col gap-1">
        <h1 className="text-2xl font-bold tracking-tight text-text sm:text-3xl">Kết quả của đội</h1>
        <p className="inline-flex items-center gap-1.5 text-sm text-muted">
          <Icon name="lock" className="size-4 shrink-0" />
          Chỉ thành viên đội này xem được trang này.
        </p>
      </div>
      <div className="mt-5 flex flex-col gap-5">
        {results.length === 0 ? (
          <EmptyState title="Chưa có kết quả" description="Đội chưa có kết quả nào được công bố." />
        ) : (
          results.map((result) => (
            <ResultCard
              key={result.resultId}
              teamId={teamId}
              context={context}
              result={result}
              onChoiceSaved={onChoiceSaved}
            />
          ))
        )}
      </div>
    </div>
  );
}

export function TeamResultsScreen({ teamId }: { readonly teamId: string }) {
  const [state, setState] = useState<TeamState | { readonly kind: "loading" }>({ kind: "loading" });
  const [context, setContext] = useState<TeamResultsContext>(EMPTY_TEAM_RESULTS_CONTEXT);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    fetch(teamResultsPath(teamId), {
      credentials: "same-origin",
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        const next = classifyTeam(response.status, await readJson(response));
        let nextContext = EMPTY_TEAM_RESULTS_CONTEXT;
        if (next.kind === "ready") {
          // API-22 cung cấp vai trò và ngữ cảnh đội/cuộc thi; API-40 vẫn xác thực lại quyền khi ghi.
          const team = await fetch(teamSpacePath(teamId), {
            credentials: "same-origin",
            cache: "no-store",
            signal: controller.signal,
          }).catch(() => null);
          if (team?.ok) {
            nextContext = parseTeamContext(teamId, await readJson(team));
          }
          if (nextContext.competition?.slug) {
            const comp = await fetch(competitionDetailPath(nextContext.competition.slug), {
              credentials: "same-origin",
              cache: "no-store",
              signal: controller.signal,
            }).catch(() => null);
            if (comp?.ok) {
              nextContext = mergeCompetitionMeta(nextContext, await readJson(comp));
            }
          }
        }
        if (!controller.signal.aborted) {
          setContext(nextContext);
          setState(next);
        }
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setState({ kind: "error", problem: NETWORK_PROBLEM });
      });
    return () => controller.abort();
  }, [teamId, attempt]);

  function saveChoice(resultId: string, choice: PostChoice) {
    setState((current) =>
      current.kind === "ready"
        ? {
            kind: "ready",
            results: current.results.map((item) =>
              item.resultId === resultId ? { ...item, postChoice: choice } : item,
            ),
          }
        : current,
    );
  }

  if (state.kind === "loading")
    return <LoadingSkeleton variant="card" count={1} label="Đang tải kết quả của đội" />;
  if (state.kind === "not-found") return <NotFoundState />;
  if (state.kind === "unauthenticated") {
    return (
      <ErrorAlert
        message="Bạn chưa đăng nhập."
        hint="Đăng nhập bằng tài khoản thành viên đội để xem kết quả."
      />
    );
  }
  if (state.kind === "error") {
    return (
      <ErrorAlert
        title="Chưa tải được kết quả"
        message={state.problem.message}
        hint={state.problem.hint}
        correlationId={state.problem.correlationId}
        onRetry={() => {
          setState({ kind: "loading" });
          setAttempt((value) => value + 1);
        }}
      />
    );
  }
  if (state.kind === "not-published") {
    return (
      <div>
        <Link
          href={`/teams/${teamId}` as Route}
          className="inline-flex min-h-target items-center gap-1.5 text-sm font-medium text-muted transition-colors hover:text-primary"
        >
          ← Không gian đội
        </Link>
        <h1 className="mt-3 text-2xl font-bold tracking-tight text-text">Kết quả của đội</h1>
        <div className="mt-4">
          <EmptyState
            title="Kết quả chưa được công bố"
            description={
              state.publishAt
                ? `Ban tổ chức đã hẹn công bố lúc ${formatPublishTime(state.publishAt)}.`
                : "Khi Ban tổ chức công bố, kết quả riêng của đội sẽ hiện ở đây."
            }
          />
        </div>
      </div>
    );
  }
  return (
    <TeamResultsView
      teamId={teamId}
      results={state.results}
      context={context}
      onChoiceSaved={saveChoice}
    />
  );
}
