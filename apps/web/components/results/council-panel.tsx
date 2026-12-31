"use client";
// Khối Hội đồng xét duyệt (API-171/172). `review` hiển thị màn hình của Trưởng BGK; mặc định là khối
// của BTC trong trang công bố kết quả: chỉ định Trưởng BGK, trình duyệt, thu hồi và xem lịch sử.
import { useEffect, useId, useState } from "react";

import {
  Button,
  ConfirmDialog,
  ErrorAlert,
  Icon,
  LoadingSkeleton,
  StatusBadge,
} from "@/components/ui";

import {
  councilSteps,
  councilUrl,
  loadCouncil,
  sendCouncilAction,
  STATE_LABELS,
  type CouncilAction,
  type CouncilData,
  type CouncilLoadResult,
  type CouncilProblem,
} from "./council-model";
import {
  CouncilHistory,
  CouncilReview,
  CouncilStepper,
  type CouncilRoundContext,
} from "./council-review";

export { CouncilHistory } from "./council-review";

const STATE_BADGE: Readonly<Record<CouncilData["state"], string>> = {
  DRAFT: "DRAFT",
  PENDING_APPROVAL: "PENDING",
  RETURNED: "NEEDS_INFO",
  APPROVED: "APPROVED",
};

const PENDING_LABELS: Readonly<Record<Exclude<CouncilAction, "APPROVE" | "RETURN">, string>> = {
  ASSIGN: "Đang chỉ định…",
  SUBMIT: "Đang gửi duyệt…",
  WITHDRAW: "Đang thu hồi…",
};

const selectClassName =
  "min-h-touch w-full rounded-md border border-border-control bg-surface px-3 py-2 text-text shadow-sm focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30";

export function CouncilPanel({
  roundId,
  review = false,
  dirty = false,
  version,
  locked = false,
  context,
}: {
  roundId: string;
  review?: boolean;
  /** Tên cuộc thi và vòng, chỉ dùng cho màn xét duyệt. */
  context?: CouncilRoundContext;
  dirty?: boolean;
  version?: number;
  locked?: boolean;
}) {
  if (review) return <CouncilReview roundId={roundId} context={context} />;
  return <OrganizerCouncil roundId={roundId} dirty={dirty} version={version} locked={locked} />;
}

function OrganizerCouncil({
  roundId,
  dirty,
  version,
  locked,
}: {
  readonly roundId: string;
  readonly dirty: boolean;
  readonly version?: number;
  readonly locked: boolean;
}) {
  const url = councilUrl(roundId);
  const [result, setResult] = useState<CouncilLoadResult | null>(null);
  const [choice, setChoice] = useState("");
  const [busy, setBusy] = useState<CouncilAction | null>(null);
  const [problem, setProblem] = useState<CouncilProblem | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const [confirming, setConfirming] = useState<"ASSIGN" | "WITHDRAW" | null>(null);
  const chairFieldId = useId();

  useEffect(() => {
    const controller = new AbortController();
    loadCouncil(url, controller.signal)
      .then((next) => {
        if (controller.signal.aborted) return;
        setResult(next);
        if (next.kind === "ok") setChoice(next.data.chairId ?? "");
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [url, version, reloadTick]);

  async function act(action: Exclude<CouncilAction, "APPROVE" | "RETURN">) {
    if (result?.kind !== "ok" || busy) return;
    setBusy(action);
    setProblem(null);
    const response = await sendCouncilAction(url, {
      action,
      version: result.data.version,
      ...(action === "ASSIGN" ? { chairId: choice } : {}),
    });
    if (response.ok) {
      window.location.reload();
      return;
    }
    setProblem(response.problem);
    setBusy(null);
    setConfirming(null);
  }

  if (result === null) {
    return <LoadingSkeleton variant="lines" count={3} label="Đang tải thông tin duyệt kết quả" />;
  }
  if (result.kind !== "ok") {
    return (
      <ErrorAlert
        blocking={false}
        message={
          result.kind === "forbidden"
            ? "Không xem được thông tin duyệt kết quả của vòng này."
            : result.problem.message
        }
        hint={result.kind === "error" ? result.problem.hint : undefined}
        correlationId={result.kind === "error" ? result.problem.correlationId : undefined}
        onRetry={() => {
          setResult(null);
          setReloadTick((tick) => tick + 1);
        }}
      />
    );
  }

  const data = result.data;
  const pending = data.state === "PENDING_APPROVAL";
  const mismatch = version !== undefined && version !== data.version;
  const frozen =
    busy !== null || locked || mismatch || dirty || !!data.scheduledAt || !!data.publishedAt;
  // Thay Trưởng BGK khi dự thảo đang chờ duyệt hoặc đã được xác nhận sẽ hủy bước duyệt hiện tại.
  const reassignCancels = Boolean(data.chairId) && (pending || data.state === "APPROVED");

  return (
    <section
      aria-label="Duyệt kết quả"
      className="my-6 flex flex-col gap-4 rounded-md border border-border bg-surface p-5 shadow-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xl font-semibold text-text">Duyệt kết quả</h2>
        <StatusBadge status={STATE_BADGE[data.state]} label={STATE_LABELS[data.state]} />
      </div>

      <CouncilStepper steps={councilSteps(data.state, Boolean(data.publishedAt))} />

      {data.returnReason && (
        <div className="flex items-start gap-2 rounded-md border border-warning-strong bg-warning-subtle p-3 text-sm">
          <Icon name="alert" className="mt-1 shrink-0 text-warning" />
          <div className="flex min-w-0 flex-col gap-1">
            <p className="font-semibold text-warning">Trưởng Ban giám khảo yêu cầu chỉnh sửa</p>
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
          Xác nhận không còn hiệu lực. Kiểm tra điểm và Trưởng Ban giám khảo, sau đó gửi duyệt lại.
        </p>
      )}
      {mismatch && (
        <p
          role="alert"
          className="flex items-start gap-2 rounded-md bg-warning-subtle p-3 text-sm text-warning"
        >
          <Icon name="alert" className="mt-1 shrink-0" />
          Dự thảo đã thay đổi. Tải lại trang để xem bản mới nhất.
        </p>
      )}
      {problem && (
        <ErrorAlert
          message={problem.message}
          hint={problem.hint}
          correlationId={problem.correlationId}
        />
      )}

      <fieldset disabled={frozen} className="flex flex-col gap-3">
        <div className="flex flex-col gap-2">
          <label htmlFor={chairFieldId} className="text-sm font-medium text-text">
            Trưởng Ban giám khảo
          </label>
          <select
            id={chairFieldId}
            className={selectClassName}
            value={choice}
            onChange={(event) => setChoice(event.target.value)}
          >
            <option value="">Chọn giám khảo đã khai báo xung đột lợi ích</option>
            {data.candidates.map((candidate) => (
              <option key={candidate.id} value={candidate.id}>
                {candidate.name}
              </option>
            ))}
          </select>
          <p className="text-sm text-muted">
            Thay Trưởng Ban giám khảo sẽ hủy xác nhận hiện tại. Hệ thống kiểm tra tư cách với từng
            đội khi chỉ định.
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          <Button
            variant="secondary"
            loading={busy === "ASSIGN"}
            disabledReason={
              busy === null && (!choice || choice === data.chairId)
                ? "Chọn một giám khảo khác để thay đổi."
                : undefined
            }
            onClick={() => (reassignCancels ? setConfirming("ASSIGN") : void act("ASSIGN"))}
          >
            {busy === "ASSIGN" ? PENDING_LABELS.ASSIGN : "Chỉ định Trưởng Ban giám khảo"}
          </Button>
          {data.state === "DRAFT" && (
            <Button
              loading={busy === "SUBMIT"}
              disabledReason={
                busy === null && (!data.chairId || !data.rows.length)
                  ? "Cần Trưởng Ban giám khảo và dự thảo đã lưu."
                  : undefined
              }
              onClick={() => void act("SUBMIT")}
            >
              {busy === "SUBMIT" ? PENDING_LABELS.SUBMIT : "Gửi duyệt"}
            </Button>
          )}
          {(pending || data.state === "APPROVED") && (
            <Button
              variant="danger-outline"
              loading={busy === "WITHDRAW"}
              onClick={() => setConfirming("WITHDRAW")}
            >
              {busy === "WITHDRAW" ? PENDING_LABELS.WITHDRAW : "Thu hồi để chỉnh sửa"}
            </Button>
          )}
        </div>
      </fieldset>
      {dirty && <p className="text-sm text-muted">Lưu dự thảo trước khi gửi duyệt.</p>}

      <details className="rounded-md border border-border p-3">
        <summary className="flex min-h-touch cursor-pointer items-center font-medium text-text">
          Lịch sử xét duyệt
        </summary>
        <CouncilHistory data={data} />
      </details>

      <ConfirmDialog
        open={confirming === "WITHDRAW"}
        onClose={() => {
          if (busy === null) setConfirming(null);
        }}
        onConfirm={() => void act("WITHDRAW")}
        title="Thu hồi dự thảo để chỉnh sửa?"
        description={
          data.state === "APPROVED"
            ? "Xác nhận của Trưởng Ban giám khảo sẽ bị hủy. Sửa xong, bạn cần gửi duyệt lại để Trưởng Ban giám khảo duyệt lần nữa."
            : "Trưởng Ban giám khảo sẽ không duyệt được bản này nữa. Sửa xong, bạn cần gửi duyệt lại."
        }
        confirmLabel={busy === "WITHDRAW" ? PENDING_LABELS.WITHDRAW : "Thu hồi dự thảo"}
        cancelLabel="Giữ nguyên"
        loading={busy === "WITHDRAW"}
      />
      <ConfirmDialog
        open={confirming === "ASSIGN"}
        onClose={() => {
          if (busy === null) setConfirming(null);
        }}
        onConfirm={() => void act("ASSIGN")}
        title="Đổi Trưởng Ban giám khảo?"
        description="Bước duyệt hiện tại sẽ bị hủy. Bạn cần gửi duyệt lại dự thảo cho Trưởng Ban giám khảo mới."
        confirmLabel={busy === "ASSIGN" ? PENDING_LABELS.ASSIGN : "Đổi Trưởng Ban giám khảo"}
        cancelLabel="Giữ nguyên"
        loading={busy === "ASSIGN"}
      />
    </section>
  );
}
