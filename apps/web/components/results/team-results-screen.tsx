"use client";
// SC-12 (T-078): thông báo kết quả bảo mật Lớp 2 của một đội. Dữ liệu lấy từ API-39 ở trình duyệt với
// `cache: "no-store"`, không có trong HTML của trang. Đội khác hoặc người ngoài đội nhận 404 chung (QT10).
import { useEffect, useRef, useState } from "react";

import {
  Button,
  EmptyState,
  ErrorAlert,
  LoadingSkeleton,
  NotFoundState,
  StatusBadge,
} from "@/components/ui";

import {
  CSRF_HEADER,
  NETWORK_PROBLEM,
  OUTCOME_HEADINGS,
  SESSION_API_PATH,
  certificateFileName,
  certificatePath,
  classifyCertificate,
  classifyPostChoice,
  classifyTeam,
  formatPublishTime,
  postChoicePath,
  teamResultsPath,
  type PostChoice,
  type Problem,
  type TeamResult,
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
  readonly canChoose: boolean;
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
    <div className="mt-4">
      <Button type="button" variant="primary" loading={isLoading} onClick={() => void download()}>
        Tải Chứng nhận thành tích
      </Button>
      {message && (
        <p role="status" className="mt-2 text-muted">
          {message}
        </p>
      )}
    </div>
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
      className="mt-4"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <fieldset className="flex flex-col gap-2" disabled={isSaving}>
        <legend className="font-medium">Bạn muốn làm gì với ý tưởng?</legend>
        <p className="text-sm text-muted">
          Không tự đăng nếu đội chưa chọn. Chỉ Trưởng nhóm chọn được.
        </p>
        {CHOICES.map((choice) => (
          <label
            key={choice.value}
            className="flex min-h-touch cursor-pointer items-start gap-3 rounded-md border border-border-control p-3"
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

/** Đội đạt giải và đi tiếp có đầu thẻ xanh, tên giải là chữ lớn nhất; dừng bước giữ nền trắng. */
function ResultHeader({ result }: { readonly result: TeamResult }) {
  if (result.outcome === "ELIMINATED") {
    return (
      <div className="p-5 pb-0 sm:p-8 sm:pb-0">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-2xl font-bold">{OUTCOME_HEADINGS.ELIMINATED}</h2>
          <StatusBadge status="REJECTED" label={RESULT_LABELS.ELIMINATED} />
        </div>
        {result.roundName && <p className="text-muted">{result.roundName}</p>}
      </div>
    );
  }
  const isAwarded = result.outcome === "AWARDED";
  const content = (
    <div className="flex min-w-0 flex-col gap-2">
      <h2 className="text-lg font-semibold sm:text-xl">{OUTCOME_HEADINGS[result.outcome]}</h2>
      {isAwarded && result.awardTitle && (
        <p className="text-4xl leading-tight font-bold [overflow-wrap:anywhere] sm:text-6xl">
          {result.awardTitle}
        </p>
      )}
      {result.roundName && <p className="text-base">{result.roundName}</p>}
      <div>
        <StatusBadge status="APPROVED" label={RESULT_LABELS[result.outcome]} />
      </div>
    </div>
  );
  return <div className="bg-primary p-6 text-white sm:p-8">{content}</div>;
}

function ResultCard(props: ResultCardProps) {
  const { teamId, result } = props;
  return (
    <article className="overflow-hidden rounded-xl border border-border bg-surface">
      <ResultHeader result={result} />
      <div className="p-5 pt-2 sm:p-8 sm:pt-4">
        {result.extraAwards.length > 0 && (
          <section className="mt-3" aria-label="Giải phụ">
            <h3 className="text-base">Đội nhận thêm giải</h3>
            <ul className="mt-1 flex flex-col gap-1">
              {result.extraAwards.map((title) => (
                <li
                  key={title}
                  className="text-2xl leading-tight font-bold [overflow-wrap:anywhere]"
                >
                  {title}
                </li>
              ))}
            </ul>
          </section>
        )}
        {result.councilComment && (
          <section className="mt-3" aria-label="Nhận xét của Hội đồng chấm">
            <h3 className="text-base">Nhận xét của Hội đồng chấm</h3>
            <p className="mt-1 whitespace-pre-line">{result.councilComment}</p>
          </section>
        )}
        {result.outcome === "AWARDED" && result.certificateAvailable && (
          <CertificateButton teamId={teamId} result={result} />
        )}
        {result.outcome === "ELIMINATED" &&
          (result.postChoice === null || result.postChoice === undefined ? (
            props.canChoose ? (
              <PostChoiceForm {...props} />
            ) : (
              <p className="mt-4 text-muted">
                Chỉ trưởng nhóm được chọn cách lưu hoặc công bố ý tưởng.
              </p>
            )
          ) : (
            <p role="status" className="mt-4 rounded-md bg-surface-sunken p-3">
              {result.postChoice === "POST_TO_FEED"
                ? "Đội đã chọn công bố ý tưởng lên Bảng tin."
                : "Đội đã chọn lưu trữ nội bộ trong hồ sơ."}
            </p>
          ))}
      </div>
    </article>
  );
}

export function TeamResultsScreen({ teamId }: { readonly teamId: string }) {
  const [state, setState] = useState<TeamState | { readonly kind: "loading" }>({ kind: "loading" });
  const [leaderOf, setLeaderOf] = useState<string | null>(null);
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
        let leader = false;
        if (
          next.kind === "ready" &&
          next.results.some((r) => r.outcome === "ELIMINATED" && !r.postChoice)
        ) {
          // API-22 cung cấp vai trò. API-40 vẫn phải xác thực lại quyền khi ghi.
          const team = await fetch("/api/v1/teams/" + encodeURIComponent(teamId), {
            credentials: "same-origin",
            cache: "no-store",
            signal: controller.signal,
          }).catch(() => null);
          if (team?.ok) {
            const body = await readJson(team);
            leader =
              typeof body === "object" &&
              body !== null &&
              "myRole" in body &&
              body.myRole === "LEADER" &&
              "teamId" in body &&
              body.teamId === teamId;
          }
        }
        if (!controller.signal.aborted) {
          setLeaderOf(leader ? teamId : null);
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
        <h1 className="text-2xl">Kết quả của đội</h1>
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
    <div>
      <h1 className="text-3xl font-bold">Kết quả của đội</h1>
      <p className="mt-1 text-muted">Chỉ thành viên đội này xem được trang này.</p>
      <div className="mt-4 flex flex-col gap-4">
        {state.results.length === 0 ? (
          <EmptyState title="Chưa có kết quả" description="Đội chưa có kết quả nào được công bố." />
        ) : (
          state.results.map((result) => (
            <ResultCard
              key={result.resultId}
              teamId={teamId}
              result={result}
              canChoose={leaderOf === teamId}
              onChoiceSaved={saveChoice}
            />
          ))
        )}
      </div>
    </div>
  );
}
