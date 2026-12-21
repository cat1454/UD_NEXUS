"use client";
// Màn hình Trưởng BGK xét duyệt kết quả vòng (/judge/rounds/[roundId]/council, API-171/172).
// Giống bước duyệt trong rà soát mã hoặc ký điện tử: đầu trang tóm tắt điều sắp duyệt, bảng xếp hạng
// đầy đủ ở giữa, thanh dính đáy có một nút quyết định (Xác nhận kết quả, hỏi lại kèm hậu quả) và một
// lối trả lại kèm lý do bắt buộc.
import Link from "next/link";
import { Fragment, useEffect, useId, useRef, useState, type ReactNode } from "react";

import {
  Button,
  ConfirmDialog,
  Dialog,
  ErrorAlert,
  Icon,
  NotFoundState,
  StatusBadge,
} from "@/components/ui";
import { actionStyles } from "@/components/ui/action-styles";
import { cx } from "@/components/ui/cx";

import {
  ACTION_LABELS,
  actorLabel,
  appendSuggestion,
  councilSteps,
  councilUrl,
  formatCouncilTime,
  formatRank,
  formatScore,
  loadCouncil,
  OUTCOME_BADGE,
  outcomeLabel,
  RETURN_SUGGESTIONS,
  roundLabel,
  sendCouncilAction,
  summarizeCouncil,
  type CouncilData,
  type CouncilLoadResult,
  type CouncilProblem,
  type CouncilRow,
  type CouncilStep,
  type CouncilSummaryCounts,
} from "./council-model";
import { MAX_TEXT_LENGTH } from "./publishing-logic";

type Done = "APPROVE" | "RETURN" | null;

export function CouncilReview({ roundId }: { readonly roundId: string }) {
  const url = councilUrl(roundId);
  const [result, setResult] = useState<CouncilLoadResult | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const [done, setDone] = useState<Done>(null);

  useEffect(() => {
    const controller = new AbortController();
    loadCouncil(url, controller.signal)
      .then((next) => {
        if (!controller.signal.aborted) setResult(next);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [url, reloadTick]);

  function reload() {
    setResult(null);
    setReloadTick((tick) => tick + 1);
  }

  return (
    <CouncilReviewView
      result={result}
      done={done}
      onRetry={reload}
      onSend={async (action, reason) => {
        if (result?.kind !== "ok") return null;
        const response = await sendCouncilAction(url, {
          action,
          version: result.data.version,
          ...(action === "RETURN" ? { reason } : {}),
        });
        if (response.ok) {
          setDone(action);
          return null;
        }
        return response.problem;
      }}
    />
  );
}

export interface CouncilReviewViewProps {
  /** null khi đang tải. */
  readonly result: CouncilLoadResult | null;
  readonly done?: Done;
  readonly onRetry?: () => void;
  /** Gửi thao tác; trả về lỗi để hiện ngay trong hộp thoại, hoặc null khi thành công. */
  readonly onSend?: (
    action: "APPROVE" | "RETURN",
    reason: string,
  ) => Promise<CouncilProblem | null>;
}

export function CouncilReviewView({
  result,
  done = null,
  onRetry,
  onSend,
}: CouncilReviewViewProps) {
  const data = result?.kind === "ok" ? result.data : null;
  const pending = data?.state === "PENDING_APPROVAL" && done === null;

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      <header className="flex flex-col gap-1">
        <nav aria-label="Đường dẫn" className="text-sm text-muted">
          <Link
            href="/judge/assignments"
            className="font-medium text-primary underline underline-offset-4 hover:text-primary-hover"
          >
            Bài được phân công
          </Link>
          <span aria-hidden="true"> / </span>
          <span className="text-text">Xét duyệt kết quả</span>
        </nav>
        <h1 className="text-2xl font-semibold text-text">Xét duyệt kết quả vòng</h1>
        {data && <p className="text-sm text-muted">{roundLabel(data.final)}</p>}
      </header>

      {result === null && <CouncilReviewSkeleton />}

      {result?.kind === "forbidden" && (
        <NotFoundState
          title="Bạn chưa xem được dự thảo này"
          description="Chỉ Trưởng Ban giám khảo được chỉ định mới xem và duyệt kết quả vòng này, khi Ban tổ chức đã trình dự thảo. Nếu bạn vừa xác nhận hoặc trả lại, dự thảo đã về Ban tổ chức."
          backHref="/judge/assignments"
          backLabel="Về bài được phân công"
        />
      )}

      {result?.kind === "error" && (
        <ErrorAlert
          message={result.problem.message}
          hint={result.problem.hint}
          correlationId={result.problem.correlationId}
          onRetry={onRetry}
        />
      )}

      {data && (
        <div className="ui-enter flex flex-col gap-6">
          <CouncilStepper
            steps={councilSteps(
              done === "APPROVE" ? "APPROVED" : done === "RETURN" ? "RETURNED" : data.state,
              Boolean(data.publishedAt),
            )}
          />

          {done !== null ? (
            <DoneCard action={done} />
          ) : (
            <>
              <StateNote data={data} />
              {pending && <ReviewSummary counts={summarizeCouncil(data.rows)} />}
              <RankingTable rows={data.rows} />
              {data.reason && (
                <Disclosure title="Giải trình nội bộ của Ban tổ chức" defaultOpen>
                  <p className="break-words whitespace-pre-line text-text">{data.reason}</p>
                </Disclosure>
              )}
              {data.history.length > 0 && (
                <Disclosure title="Lịch sử xét duyệt">
                  <CouncilHistory data={data} />
                </Disclosure>
              )}
            </>
          )}

          {pending && onSend && <ActionBar data={data} onSend={onSend} />}
        </div>
      )}
    </div>
  );
}

const PULSE =
  "animate-[pulse_1.5s_ease-in-out_3] rounded-sm bg-surface-sunken motion-reduce:animate-none";

/** Khung xương cùng bố cục: thanh ba bước, tóm tắt và bảng xếp hạng. */
export function CouncilReviewSkeleton() {
  return (
    <div role="status" aria-busy="true" aria-live="polite" className="flex flex-col gap-6">
      <span className="sr-only">Đang tải dự thảo kết quả</span>
      <div
        aria-hidden="true"
        className="flex flex-col gap-3 rounded-md border border-border bg-surface p-4 shadow-sm sm:flex-row sm:gap-6"
      >
        {[0, 1, 2].map((index) => (
          <div key={index} className="flex flex-1 items-center gap-3">
            <div className={cx(PULSE, "size-8 rounded-full")} />
            <div className={cx(PULSE, "h-4 w-32")} />
          </div>
        ))}
      </div>
      <div
        aria-hidden="true"
        className="overflow-hidden rounded-md border border-border bg-surface shadow-sm"
      >
        <div className="h-12 bg-surface-sunken" />
        {[0, 1, 2, 3].map((index) => (
          <div key={index} className="flex items-center gap-4 border-t border-border px-4 py-4">
            <div className={cx(PULSE, "h-5 w-8")} />
            <div className={cx(PULSE, "h-5 flex-1")} />
            <div className={cx(PULSE, "h-5 w-12")} />
            <div className={cx(PULSE, "hidden h-6 w-24 sm:block")} />
          </div>
        ))}
      </div>
    </div>
  );
}

function Disclosure({
  title,
  defaultOpen = false,
  children,
}: {
  readonly title: string;
  readonly defaultOpen?: boolean;
  readonly children: ReactNode;
}) {
  return (
    <details
      open={defaultOpen}
      className="group rounded-md border border-border bg-surface p-4 shadow-sm"
    >
      <summary className="flex min-h-touch cursor-pointer list-none items-center gap-2 font-semibold text-text [&::-webkit-details-marker]:hidden">
        <Icon
          name="arrow-right"
          className="transition-transform duration-(--duration-fast) group-open:rotate-90"
        />
        {title}
      </summary>
      <div className="pt-1 pl-6">{children}</div>
    </details>
  );
}

function StateNote({ data }: { readonly data: CouncilData }) {
  return (
    <>
      {data.state === "PENDING_APPROVAL" ? (
        <p className="text-muted">
          Ban tổ chức đã trình dự thảo. Bạn xem hết bảng xếp hạng dưới đây, rồi xác nhận kết quả
          hoặc trả lại kèm lý do.
        </p>
      ) : (
        <p role="status" className="flex items-start gap-2 rounded-md bg-info-subtle p-3 text-sm">
          <Icon name="info" className="mt-1 shrink-0 text-info" />
          <span className="text-text">
            Dự thảo hiện không chờ bạn duyệt. Ban tổ chức sẽ báo khi có bản mới.
          </span>
        </p>
      )}
      {data.returnReason && (
        <div className="flex items-start gap-2 rounded-md border border-warning-strong bg-warning-subtle p-3 text-sm">
          <Icon name="alert" className="mt-1 shrink-0 text-warning" />
          <div className="flex min-w-0 flex-col gap-1">
            <p className="font-semibold text-warning">Yêu cầu chỉnh sửa lần trước</p>
            <p className="break-words whitespace-pre-line text-text">{data.returnReason}</p>
          </div>
        </div>
      )}
      {data.state === "APPROVED" && !data.valid && (
        <p
          role="alert"
          className="flex items-start gap-2 rounded-md bg-danger-subtle p-3 text-sm text-danger"
        >
          <Icon name="alert" className="mt-1 shrink-0" />
          Xác nhận không còn hiệu lực vì điểm hoặc Trưởng BGK đã thay đổi. Ban tổ chức cần trình
          lại.
        </p>
      )}
    </>
  );
}

/** Những con số chính của dự thảo, như phần tóm tắt thay đổi trước khi duyệt. */
export function ReviewSummary({ counts }: { readonly counts: CouncilSummaryCounts }) {
  const stats = [
    { label: "Đội trong bảng", value: counts.teams },
    { label: "Đạt giải", value: counts.awarded },
    { label: "Đi tiếp", value: counts.advanced },
    { label: "Dừng ở vòng này", value: counts.eliminated },
  ].filter((stat, index) => index === 0 || stat.value > 0);
  return (
    <section
      aria-label="Tóm tắt dự thảo"
      className="flex flex-col gap-3 rounded-md border border-border bg-surface p-4 shadow-sm"
    >
      <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        {stats.map((stat) => (
          <div key={stat.label} className="flex flex-col">
            <dt className="text-sm text-muted">{stat.label}</dt>
            <dd className="text-2xl font-semibold text-text tabular-nums">{stat.value}</dd>
          </div>
        ))}
      </dl>
      {(counts.missingScore > 0 || counts.tied > 0) && (
        <ul className="flex flex-col gap-1 border-t border-border pt-3 text-sm">
          {counts.missingScore > 0 && (
            <li className="flex items-start gap-2 text-warning">
              <Icon name="alert" className="mt-1 shrink-0" />
              {counts.missingScore} đội chưa có điểm trung bình. Kiểm tra trước khi xác nhận.
            </li>
          )}
          {counts.tied > 0 && (
            <li className="flex items-start gap-2 text-text">
              <Icon name="info" className="mt-1 shrink-0 text-info" />
              {counts.tied} đội đồng hạng. Xem cột Ghi chú để biết cách phá hòa.
            </li>
          )}
        </ul>
      )}
    </section>
  );
}

export function CouncilStepper({ steps }: { readonly steps: readonly CouncilStep[] }) {
  return (
    <ol
      aria-label="Tiến trình xét duyệt"
      className="flex flex-col gap-2 rounded-md border border-border bg-surface p-4 shadow-sm sm:flex-row sm:items-center sm:gap-0"
    >
      {steps.map((step, index) => (
        <li
          key={step.label}
          aria-current={step.status === "current" ? "step" : undefined}
          className="flex items-center gap-3 sm:flex-1"
        >
          <span
            aria-hidden="true"
            className={cx(
              "inline-flex size-8 shrink-0 items-center justify-center rounded-full text-sm font-semibold",
              step.status === "done" && "bg-success-subtle text-success",
              step.status === "current" && "ui-pop bg-primary text-white shadow-sm",
              step.status === "upcoming" && "border border-border-control text-muted",
            )}
          >
            {step.status === "done" ? <Icon name="check" /> : index + 1}
          </span>
          <span
            className={cx(
              "text-sm",
              step.status === "current" ? "font-semibold text-text" : "text-muted",
            )}
          >
            {step.label}
            <span className="sr-only">
              {step.status === "done"
                ? " (đã xong)"
                : step.status === "current"
                  ? " (bước hiện tại)"
                  : " (chưa tới)"}
            </span>
          </span>
          {index < steps.length - 1 && (
            <span
              aria-hidden="true"
              className={cx(
                "mx-3 hidden h-px flex-1 transition-colors duration-(--duration-base) sm:block",
                step.status === "done" ? "bg-success" : "bg-border",
              )}
            />
          )}
        </li>
      ))}
    </ol>
  );
}

function OutcomeBadge({ row }: { readonly row: CouncilRow }) {
  return (
    <StatusBadge
      status={OUTCOME_BADGE[row.outcome]}
      label={outcomeLabel(row)}
      className="break-words"
    />
  );
}

function hasNotes(row: CouncilRow): boolean {
  return Boolean(row.councilComment?.trim() || row.publicSummary?.trim());
}

function RowNotes({ row }: { readonly row: CouncilRow }) {
  return (
    <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-[auto_1fr]">
      <dt className="text-muted">Nhận xét riêng cho đội</dt>
      <dd className="break-words whitespace-pre-line text-text">{row.councilComment || "—"}</dd>
      <dt className="text-muted">Tóm tắt công khai</dt>
      <dd className="break-words whitespace-pre-line text-text">{row.publicSummary || "—"}</dd>
    </dl>
  );
}

export function RankingTable({ rows }: { readonly rows: readonly CouncilRow[] }) {
  const [openRows, setOpenRows] = useState<ReadonlySet<string>>(new Set());
  const baseId = useId();
  if (rows.length === 0) {
    return (
      <p className="rounded-md border border-border bg-surface p-4 text-muted">
        Dự thảo chưa có đội nào.
      </p>
    );
  }
  function toggle(teamId: string) {
    setOpenRows((prev) => {
      const next = new Set(prev);
      if (next.has(teamId)) next.delete(teamId);
      else next.add(teamId);
      return next;
    });
  }
  return (
    <>
      <div className="hidden overflow-x-auto rounded-md border border-border bg-surface shadow-sm md:block">
        <table className="w-full border-collapse text-left">
          <caption className="sr-only">Bảng xếp hạng dự thảo</caption>
          <thead className="bg-surface-sunken">
            <tr>
              <th scope="col" className="w-20 px-4 py-3 text-sm font-semibold text-text">
                Hạng
              </th>
              <th scope="col" className="px-4 py-3 text-sm font-semibold text-text">
                Đội
              </th>
              <th scope="col" className="px-4 py-3 text-right text-sm font-semibold text-text">
                Điểm TB
              </th>
              <th scope="col" className="px-4 py-3 text-sm font-semibold text-text">
                Kết quả
              </th>
              <th scope="col" className="px-4 py-3 text-sm font-semibold text-text">
                Ghi chú
              </th>
            </tr>
          </thead>
          <tbody className="ui-stagger">
            {rows.map((row) => {
              const open = openRows.has(row.teamId);
              const detailId = `${baseId}-${row.teamId}`;
              return (
                <Fragment key={row.teamId}>
                  <tr className="border-t border-border transition-colors duration-(--duration-fast) hover:bg-surface-page">
                    <td className="px-4 py-3 align-top font-semibold text-text tabular-nums">
                      {formatRank(row.rank, rows)}
                    </td>
                    <th
                      scope="row"
                      className="px-4 py-3 text-left align-top font-semibold text-text"
                    >
                      <span className="break-words">{row.name}</span>
                    </th>
                    <td className="px-4 py-3 text-right align-top text-text tabular-nums">
                      {row.score === null ? (
                        <span className="inline-flex items-center gap-1 text-sm text-warning">
                          <Icon name="alert" />
                          Chưa có điểm
                        </span>
                      ) : (
                        formatScore(row.score)
                      )}
                    </td>
                    <td className="px-4 py-3 align-top">
                      <OutcomeBadge row={row} />
                    </td>
                    <td className="px-4 py-3 align-top">
                      <div className="flex flex-col items-start gap-1">
                        <span className="text-sm break-words text-text">
                          {row.tieBreakNote || "—"}
                        </span>
                        {hasNotes(row) && (
                          <Button
                            variant="text"
                            size="sm"
                            aria-expanded={open}
                            aria-controls={detailId}
                            onClick={() => toggle(row.teamId)}
                          >
                            {open ? "Ẩn nhận xét" : "Xem nhận xét"}
                            <span className="sr-only"> của {row.name}</span>
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                  {hasNotes(row) && (
                    <tr id={detailId} hidden={!open} className="bg-surface-page">
                      <td colSpan={5} className="px-4 py-3">
                        <div className="ui-enter">
                          <RowNotes row={row} />
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>

      <section aria-label="Bảng xếp hạng dự thảo" className="md:hidden">
        <ul className="ui-stagger flex flex-col gap-3">
          {rows.map((row) => (
            <li
              key={row.teamId}
              className="flex flex-col gap-2 rounded-md border border-border bg-surface p-4 shadow-sm"
            >
              <div className="flex items-start gap-3">
                <span className="inline-flex min-w-10 shrink-0 items-center justify-center rounded-md bg-surface-sunken px-2 py-1 font-semibold text-text tabular-nums">
                  <span className="sr-only">Hạng </span>
                  {formatRank(row.rank, rows)}
                </span>
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <h2 className="text-base font-semibold break-words text-text">{row.name}</h2>
                  <p className="text-sm text-muted">
                    Điểm TB{" "}
                    <span className="font-semibold text-text tabular-nums">
                      {row.score === null ? "chưa có" : formatScore(row.score)}
                    </span>
                  </p>
                  <OutcomeBadge row={row} />
                  {row.tieBreakNote && (
                    <p className="text-sm break-words text-text">Ghi chú: {row.tieBreakNote}</p>
                  )}
                </div>
              </div>
              {hasNotes(row) && (
                <details className="group">
                  <summary className="flex min-h-touch cursor-pointer list-none items-center gap-2 text-sm font-medium text-primary [&::-webkit-details-marker]:hidden">
                    <Icon
                      name="arrow-right"
                      className="transition-transform duration-(--duration-fast) group-open:rotate-90"
                    />
                    Xem nhận xét
                  </summary>
                  <div className="pt-1">
                    <RowNotes row={row} />
                  </div>
                </details>
              )}
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}

export function CouncilHistory({ data }: { readonly data: CouncilData }) {
  if (data.history.length === 0) {
    return <p className="pt-2 text-sm text-muted">Chưa có thao tác nào.</p>;
  }
  return (
    <ol className="flex flex-col gap-2 pt-2">
      {data.history.map((item, index) => (
        <li key={index} className="flex flex-col gap-1 border-t border-border pt-2 text-sm">
          <span className="text-text">
            <span className="font-semibold">{ACTION_LABELS[item.action] ?? "Thao tác khác"}</span>
            {" · "}
            {actorLabel(item, data)}
          </span>
          <span className="text-muted tabular-nums">{formatCouncilTime(item.at)}</span>
          {item.reason && (
            <span className="break-words whitespace-pre-line text-text">{item.reason}</span>
          )}
        </li>
      ))}
    </ol>
  );
}

function DoneCard({ action }: { readonly action: "APPROVE" | "RETURN" }) {
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  useEffect(() => {
    headingRef.current?.focus();
  }, []);
  return (
    <div
      role="status"
      className="ui-pop flex flex-col gap-4 rounded-md border border-success bg-surface p-5 shadow-sm"
    >
      <div className="flex items-start gap-3">
        <span
          aria-hidden="true"
          className="inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-success-subtle text-success"
        >
          <Icon name="check" className="size-5" />
        </span>
        <div className="flex flex-col gap-1">
          <h2
            ref={headingRef}
            tabIndex={-1}
            className="text-lg font-semibold text-text focus:outline-none"
          >
            {action === "APPROVE"
              ? "Đã xác nhận kết quả. Ban tổ chức có thể công bố."
              : "Đã trả lại dự thảo cho Ban tổ chức."}
          </h2>
          <p className="text-muted">
            {action === "APPROVE"
              ? "Muốn sửa kết quả, Ban tổ chức cần thu hồi dự thảo và trình lại để bạn duyệt."
              : "Ban tổ chức sẽ sửa theo lý do bạn ghi và trình lại. Bạn sẽ nhận được thông báo."}
          </p>
        </div>
      </div>
      <div>
        <Link href="/judge/assignments" className={actionStyles("secondary")}>
          Về bài được phân công
        </Link>
      </div>
    </div>
  );
}

function ActionBar({
  data,
  onSend,
}: {
  readonly data: CouncilData;
  readonly onSend: NonNullable<CouncilReviewViewProps["onSend"]>;
}) {
  const [dialog, setDialog] = useState<"approve" | "return" | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<CouncilProblem | null>(null);
  const [reason, setReason] = useState("");
  const reasonId = useId();
  const reasonHintId = useId();
  const reasonRef = useRef<HTMLTextAreaElement | null>(null);
  const counts = summarizeCouncil(data.rows);
  const reasonMissing = reason.trim() === "";

  function open(next: "approve" | "return") {
    setProblem(null);
    setDialog(next);
  }

  function close() {
    if (!busy) setDialog(null);
  }

  async function submit(action: "APPROVE" | "RETURN") {
    if (busy || (action === "RETURN" && reasonMissing)) return;
    setBusy(true);
    setProblem(null);
    const failure = await onSend(action, reason.trim());
    setBusy(false);
    if (failure) setProblem(failure);
    else setDialog(null);
  }

  return (
    <>
      {/* Từ md thanh thao tác dính đáy. Trên điện thoại nó nằm cuối nội dung: dính lên trên thanh điều
          hướng dưới sẽ che các mục gập phía trên (axe target-size). */}
      <div className="-mx-4 border-t border-border bg-surface px-4 py-3 md:sticky md:bottom-0 md:z-(--z-sticky) md:mx-0 md:rounded-md md:border md:bg-surface/95 md:shadow-md md:backdrop-blur">
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-end sm:gap-3">
          <p className="hidden text-sm text-muted sm:mr-auto sm:block">
            Xem hết bảng xếp hạng trước khi quyết định.
          </p>
          <Button
            variant="danger-outline"
            className="w-full sm:w-auto"
            onClick={() => open("return")}
          >
            Trả lại BTC
          </Button>
          <Button variant="cta" className="w-full sm:w-auto" onClick={() => open("approve")}>
            <Icon name="check" />
            Xác nhận kết quả
          </Button>
        </div>
      </div>

      <ConfirmDialog
        open={dialog === "approve"}
        onClose={close}
        onConfirm={() => void submit("APPROVE")}
        title={data.final ? "Xác nhận kết quả vòng chung kết?" : "Xác nhận kết quả vòng này?"}
        description="Sau khi bạn xác nhận, Ban tổ chức có thể công bố kết quả cho các đội. Muốn sửa phải nhờ Ban tổ chức thu hồi dự thảo và trình lại."
        confirmLabel={busy ? "Đang chốt…" : "Chốt kết quả"}
        cancelLabel="Xem lại"
        icon="check"
        confirmVariant="cta"
        loading={busy}
      >
        <ApprovalSummary counts={counts} />
        {problem && (
          <ErrorAlert
            message={problem.message}
            hint={problem.hint}
            correlationId={problem.correlationId}
          />
        )}
      </ConfirmDialog>

      <Dialog
        open={dialog === "return"}
        onClose={close}
        closeDisabled={busy}
        initialFocusRef={reasonRef}
        title="Trả lại dự thảo cho Ban tổ chức"
        description="Ban tổ chức sẽ đọc lý do này, sửa dự thảo rồi trình lại để bạn duyệt."
        footer={
          <>
            <Button
              variant="secondary"
              disabledReason={busy ? "Đang gửi" : undefined}
              onClick={close}
            >
              Hủy
            </Button>
            <Button
              loading={busy}
              disabledReason={!busy && reasonMissing ? "Nhập lý do để gửi." : undefined}
              onClick={() => void submit("RETURN")}
            >
              {busy ? "Đang trả lại…" : "Trả lại dự thảo"}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-2">
          <label htmlFor={reasonId} className="text-sm font-medium text-text">
            Lý do trả lại{" "}
            <span aria-hidden="true" className="text-danger">
              *
            </span>
          </label>
          <textarea
            ref={reasonRef}
            id={reasonId}
            rows={4}
            required
            aria-required="true"
            aria-describedby={reasonHintId}
            maxLength={MAX_TEXT_LENGTH}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            className="w-full rounded-md border border-border-control bg-surface px-3 py-2 text-base text-text shadow-sm focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary/30 focus-visible:outline-none"
          />
          <div className="flex items-start justify-between gap-3 text-sm">
            <p id={reasonHintId} className="text-muted">
              Ghi rõ đội nào, tiêu chí nào cần xem lại.
            </p>
            <span className="shrink-0 text-muted tabular-nums">
              {reason.length}/{MAX_TEXT_LENGTH}
            </span>
          </div>
          <div role="group" aria-label="Câu gợi ý" className="flex flex-wrap gap-2 pt-1">
            {RETURN_SUGGESTIONS.map((suggestion) => (
              <button
                key={suggestion}
                type="button"
                onClick={() => {
                  setReason((prev) => appendSuggestion(prev, suggestion, MAX_TEXT_LENGTH));
                  reasonRef.current?.focus();
                }}
                className="inline-flex min-h-8 items-center gap-1 rounded-full border border-border-control bg-surface px-3 text-sm text-text transition-colors duration-(--duration-fast) hover:border-primary hover:text-primary-hover pointer-coarse:min-h-touch"
              >
                <span aria-hidden="true">+</span>
                {suggestion}
              </button>
            ))}
          </div>
        </div>
        {problem && (
          <ErrorAlert
            message={problem.message}
            hint={problem.hint}
            correlationId={problem.correlationId}
          />
        )}
      </Dialog>
    </>
  );
}

/** Tóm tắt điều sắp xác nhận, đặt ngay trong hộp xác nhận (mẫu "bạn đang ký những gì"). */
export function ApprovalSummary({ counts }: { readonly counts: CouncilSummaryCounts }) {
  const parts = [
    counts.awarded > 0 ? `${counts.awarded} đội đạt giải` : null,
    counts.advanced > 0 ? `${counts.advanced} đội đi tiếp` : null,
    counts.eliminated > 0 ? `${counts.eliminated} đội dừng ở vòng này` : null,
  ].filter((part): part is string => part !== null);
  return (
    <div className="flex flex-col gap-2 rounded-md bg-surface-page p-3 text-sm">
      <p className="font-semibold text-text">Bạn đang xác nhận bảng xếp hạng {counts.teams} đội</p>
      {parts.length > 0 && <p className="text-text">{parts.join(" · ")}</p>}
      {counts.missingScore > 0 && (
        <p className="flex items-start gap-2 text-warning">
          <Icon name="alert" className="mt-1 shrink-0" />
          Còn {counts.missingScore} đội chưa có điểm trung bình.
        </p>
      )}
    </div>
  );
}
