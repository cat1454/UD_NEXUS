"use client";
// Màn hình Trưởng BGK xét duyệt kết quả vòng (/judge/rounds/[roundId]/council, API-171/172).
// Trưởng BGK xem bảng xếp hạng do BTC soạn, rồi xác nhận (hỏi lại bằng ConfirmDialog) hoặc trả lại
// kèm lý do (Dialog bắt buộc nhập lý do).
import Link from "next/link";
import { Fragment, useEffect, useId, useRef, useState } from "react";

import {
  Button,
  ConfirmDialog,
  Dialog,
  ErrorAlert,
  Icon,
  LoadingSkeleton,
  NotFoundState,
} from "@/components/ui";
import { actionStyles } from "@/components/ui/action-styles";
import { cx } from "@/components/ui/cx";

import {
  councilSteps,
  councilUrl,
  formatRank,
  formatScore,
  loadCouncil,
  outcomeLabel,
  roundLabel,
  sendCouncilAction,
  type CouncilData,
  type CouncilLoadResult,
  type CouncilProblem,
  type CouncilRow,
  type CouncilStep,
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
    <div className={cx("mx-auto flex w-full max-w-5xl flex-col gap-5")}>
      <header className="flex flex-col gap-1">
        {data && <p className="text-sm font-medium text-primary">{roundLabel(data.final)}</p>}
        <h1 className="text-2xl font-bold tracking-tight text-text">Xét duyệt kết quả vòng</h1>
      </header>

      {result === null && (
        <LoadingSkeleton variant="table" count={4} label="Đang tải dự thảo kết quả" />
      )}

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
        <div className="ui-enter flex flex-col gap-5">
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
              <RankingTable rows={data.rows} />
              {data.reason && (
                <details
                  open
                  className="group rounded-lg border border-border bg-surface p-4 shadow-sm"
                >
                  <summary className="flex min-h-touch cursor-pointer list-none items-center gap-2 font-semibold text-text [&::-webkit-details-marker]:hidden">
                    <Icon
                      name="arrow-right"
                      className="transition-transform duration-(--duration-fast) group-open:rotate-90"
                    />
                    Giải trình nội bộ của Ban tổ chức
                  </summary>
                  <p className="pt-1 pl-6 break-words whitespace-pre-line text-text">
                    {data.reason}
                  </p>
                </details>
              )}
            </>
          )}

          {pending && onSend && <ActionBar final={data.final} onSend={onSend} />}
        </div>
      )}
    </div>
  );
}

function StateNote({ data }: { readonly data: CouncilData }) {
  return (
    <>
      {data.state === "PENDING_APPROVAL" ? (
        <p className="text-muted">
          Ban tổ chức đã trình dự thảo. Bạn xem bảng xếp hạng dưới đây, rồi xác nhận kết quả hoặc
          trả lại kèm lý do.
        </p>
      ) : (
        <p role="status" className="rounded-md bg-info-subtle p-3.5 text-sm text-text">
          Dự thảo hiện không chờ bạn duyệt. Ban tổ chức sẽ báo khi có bản mới.
        </p>
      )}
      {data.returnReason && (
        <div className="rounded-md border border-warning/40 bg-warning-subtle p-3.5 text-sm text-text">
          <p className="font-semibold text-warning">Yêu cầu chỉnh sửa lần trước</p>
          <p className="break-words whitespace-pre-line">{data.returnReason}</p>
        </div>
      )}
      {data.state === "APPROVED" && !data.valid && (
        <p role="alert" className="rounded-md bg-danger-subtle p-3.5 text-sm text-danger">
          Xác nhận không còn hiệu lực vì điểm hoặc Trưởng BGK đã thay đổi. Ban tổ chức cần trình
          lại.
        </p>
      )}
    </>
  );
}

export function CouncilStepper({ steps }: { readonly steps: readonly CouncilStep[] }) {
  return (
    <ol
      aria-label="Tiến trình xét duyệt"
      className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-4 shadow-sm sm:flex-row sm:items-center sm:gap-0"
    >
      {steps.map((step, index) => (
        <li
          key={step.label}
          aria-current={step.status === "current" ? "step" : undefined}
          className="flex items-center gap-2.5 sm:flex-1"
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
                "mx-3 hidden h-px flex-1 sm:block",
                step.status === "done" ? "bg-success" : "bg-border",
              )}
            />
          )}
        </li>
      ))}
    </ol>
  );
}

const OUTCOME_TONE: Record<CouncilRow["outcome"], string> = {
  AWARDED: "bg-success-subtle text-success",
  ADVANCED: "bg-info-subtle text-info",
  ELIMINATED: "bg-surface-sunken text-muted",
};

function OutcomeBadge({ row }: { readonly row: CouncilRow }) {
  return (
    <span
      className={cx(
        "inline-flex w-fit items-center rounded-sm px-2 py-0.5 text-sm font-medium break-words",
        OUTCOME_TONE[row.outcome],
      )}
    >
      {outcomeLabel(row)}
    </span>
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
      <p className="rounded-lg border border-border bg-surface p-4 text-muted">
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
      <div className="hidden overflow-x-auto rounded-lg border border-border bg-surface shadow-sm md:block">
        <table className="w-full border-collapse text-left">
          <caption className="sr-only">Bảng xếp hạng dự thảo</caption>
          <thead className="bg-surface-sunken">
            <tr>
              <th scope="col" className="w-20 px-4 py-2.5 text-sm font-semibold text-text">
                Hạng
              </th>
              <th scope="col" className="px-4 py-2.5 text-sm font-semibold text-text">
                Đội
              </th>
              <th scope="col" className="px-4 py-2.5 text-right text-sm font-semibold text-text">
                Điểm TB
              </th>
              <th scope="col" className="px-4 py-2.5 text-sm font-semibold text-text">
                Kết quả
              </th>
              <th scope="col" className="px-4 py-2.5 text-sm font-semibold text-text">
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
                  <tr className="border-t border-border">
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
                      {formatScore(row.score)}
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
              className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-4 shadow-sm"
            >
              <div className="flex items-start gap-3">
                <span className="inline-flex min-w-9 shrink-0 items-center justify-center rounded-md bg-surface-sunken px-2 py-1 font-semibold text-text tabular-nums">
                  <span className="sr-only">Hạng </span>
                  {formatRank(row.rank, rows)}
                </span>
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <h2 className="text-base font-semibold break-words text-text">{row.name}</h2>
                  <p className="text-sm text-muted">
                    Điểm TB{" "}
                    <span className="font-semibold text-text tabular-nums">
                      {formatScore(row.score)}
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

function DoneCard({ action }: { readonly action: "APPROVE" | "RETURN" }) {
  return (
    <div
      role="status"
      className="ui-pop flex flex-col gap-4 rounded-lg border border-success bg-surface p-5 shadow-sm"
    >
      <div className="flex items-start gap-3">
        <span
          aria-hidden="true"
          className="inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-success-subtle text-success"
        >
          <Icon name="check" className="size-5" />
        </span>
        <div className="flex flex-col gap-1">
          <p className="text-lg font-semibold text-text">
            {action === "APPROVE"
              ? "Đã xác nhận kết quả. Ban tổ chức có thể công bố."
              : "Đã trả lại dự thảo cho Ban tổ chức."}
          </p>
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
  final,
  onSend,
}: {
  readonly final: boolean;
  readonly onSend: NonNullable<CouncilReviewViewProps["onSend"]>;
}) {
  const [dialog, setDialog] = useState<"approve" | "return" | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<CouncilProblem | null>(null);
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState(false);
  const reasonId = useId();
  const reasonErrorId = useId();
  const reasonRef = useRef<HTMLTextAreaElement | null>(null);

  function open(next: "approve" | "return") {
    setProblem(null);
    setReasonError(false);
    setDialog(next);
  }

  function close() {
    if (!busy) setDialog(null);
  }

  async function submit(action: "APPROVE" | "RETURN") {
    if (busy) return;
    if (action === "RETURN" && !reason.trim()) {
      setReasonError(true);
      return;
    }
    setBusy(true);
    setProblem(null);
    const failure = await onSend(action, reason.trim());
    setBusy(false);
    if (failure) setProblem(failure);
    else setDialog(null);
  }

  return (
    <>
      <div className="sticky bottom-0 z-(--z-sticky) -mx-4 border-t border-border bg-surface/95 px-4 py-3 shadow-md backdrop-blur max-md:bottom-[calc(3.3125rem+env(safe-area-inset-bottom))] md:mx-0 md:rounded-lg md:border">
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-end sm:gap-3">
          <p className="hidden text-sm text-muted sm:mr-auto sm:block">
            Xem hết bảng xếp hạng trước khi quyết định.
          </p>
          <Button variant="secondary" className="w-full sm:w-auto" onClick={() => open("return")}>
            Trả lại BTC
          </Button>
          <Button className="w-full sm:w-auto" onClick={() => open("approve")}>
            <Icon name="check" />
            Xác nhận kết quả
          </Button>
        </div>
      </div>

      <ConfirmDialog
        open={dialog === "approve"}
        onClose={close}
        onConfirm={() => void submit("APPROVE")}
        title={final ? "Xác nhận kết quả vòng chung kết?" : "Xác nhận kết quả vòng này?"}
        description="Sau khi bạn xác nhận, Ban tổ chức có thể công bố kết quả. Muốn sửa phải nhờ Ban tổ chức thu hồi dự thảo và trình lại."
        confirmLabel={busy ? "Đang xác nhận…" : "Chốt kết quả"}
        cancelLabel="Xem lại"
        icon="check"
        confirmVariant="primary"
        loading={busy}
      >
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
            <Button loading={busy} onClick={() => void submit("RETURN")}>
              {busy ? "Đang trả lại…" : "Trả lại dự thảo"}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-1.5">
          <label htmlFor={reasonId} className="text-sm font-medium text-text">
            Lý do trả lại <span className="text-danger">(bắt buộc)</span>
          </label>
          <textarea
            ref={reasonRef}
            id={reasonId}
            rows={4}
            required
            aria-required="true"
            aria-invalid={reasonError || undefined}
            aria-describedby={reasonError ? reasonErrorId : undefined}
            maxLength={MAX_TEXT_LENGTH}
            value={reason}
            onChange={(event) => {
              setReason(event.target.value);
              if (event.target.value.trim()) setReasonError(false);
            }}
            className="w-full rounded-md border border-border-control bg-surface px-3 py-2 text-text shadow-sm focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 aria-invalid:border-danger"
          />
          <div className="flex items-start justify-between gap-3 text-sm">
            {reasonError ? (
              <p id={reasonErrorId} className="text-danger">
                Nhập lý do để Ban tổ chức biết cần sửa gì.
              </p>
            ) : (
              <p className="text-muted">Ví dụ: đội nào cần xem lại điểm, tiêu chí nào chưa rõ.</p>
            )}
            <span className="shrink-0 text-muted tabular-nums">
              {reason.length}/{MAX_TEXT_LENGTH}
            </span>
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
