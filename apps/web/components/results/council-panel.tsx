"use client";
// Khối Hội đồng xét duyệt (API-171/172). `review` hiển thị màn hình của Trưởng BGK; mặc định là khối
// của BTC trong trang công bố kết quả: chỉ định Trưởng BGK, trình duyệt, thu hồi và xem lịch sử.
import { useEffect, useId, useState } from "react";

import { Button, ErrorAlert, LoadingSkeleton, StatusBadge } from "@/components/ui";

import {
  ACTION_LABELS,
  actorLabel,
  councilSteps,
  councilUrl,
  formatCouncilTime,
  loadCouncil,
  sendCouncilAction,
  STATE_LABELS,
  type CouncilAction,
  type CouncilData,
  type CouncilLoadResult,
  type CouncilProblem,
} from "./council-model";
import { CouncilReview, CouncilStepper } from "./council-review";

const STATE_BADGE: Readonly<Record<CouncilData["state"], string>> = {
  DRAFT: "DRAFT",
  PENDING_APPROVAL: "PENDING",
  RETURNED: "NEEDS_INFO",
  APPROVED: "APPROVED",
};

const PENDING_LABELS: Readonly<Record<Exclude<CouncilAction, "APPROVE" | "RETURN">, string>> = {
  ASSIGN: "Đang chỉ định…",
  SUBMIT: "Đang trình…",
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
}: {
  roundId: string;
  review?: boolean;
  dirty?: boolean;
  version?: number;
  locked?: boolean;
}) {
  if (review) return <CouncilReview roundId={roundId} />;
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
  }

  if (result === null) {
    return (
      <LoadingSkeleton variant="lines" count={3} label="Đang tải thông tin Hội đồng xét duyệt" />
    );
  }
  if (result.kind !== "ok") {
    return (
      <ErrorAlert
        blocking={false}
        message={
          result.kind === "forbidden"
            ? "Không xem được thông tin Hội đồng xét duyệt của vòng này."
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

  return (
    <section
      aria-label="Xét duyệt Hội đồng"
      className="my-6 flex flex-col gap-4 rounded-lg border border-border bg-surface p-5 shadow-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xl text-text">Hội đồng xét duyệt</h2>
        <StatusBadge status={STATE_BADGE[data.state]} label={STATE_LABELS[data.state]} />
      </div>

      <CouncilStepper steps={councilSteps(data.state, Boolean(data.publishedAt))} />

      {data.returnReason && (
        <div className="rounded-md border border-warning/40 bg-warning-subtle p-3.5 text-sm text-text">
          <p className="font-semibold text-warning">Trưởng BGK yêu cầu chỉnh sửa</p>
          <p className="break-words whitespace-pre-line">{data.returnReason}</p>
        </div>
      )}
      {data.state === "APPROVED" && !data.valid && (
        <p role="alert" className="rounded-md bg-danger-subtle p-3.5 text-sm text-danger">
          Xác nhận không còn hiệu lực. Kiểm tra điểm và Trưởng BGK, sau đó trình lại.
        </p>
      )}
      {mismatch && (
        <p role="alert" className="rounded-md bg-warning-subtle p-3.5 text-sm text-warning">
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
        <div className="flex flex-col gap-1.5">
          <label htmlFor={chairFieldId} className="text-sm font-medium text-text">
            Trưởng BGK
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
            Thay Trưởng BGK sẽ hủy xác nhận hiện tại. Hệ thống kiểm tra tư cách với từng đội khi chỉ
            định.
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
            onClick={() => void act("ASSIGN")}
          >
            {busy === "ASSIGN" ? PENDING_LABELS.ASSIGN : "Chỉ định Trưởng BGK"}
          </Button>
          {data.state === "DRAFT" && (
            <Button
              loading={busy === "SUBMIT"}
              disabledReason={
                busy === null && (!data.chairId || !data.rows.length)
                  ? "Cần Trưởng BGK và dự thảo đã lưu."
                  : undefined
              }
              onClick={() => void act("SUBMIT")}
            >
              {busy === "SUBMIT" ? PENDING_LABELS.SUBMIT : "Trình duyệt"}
            </Button>
          )}
          {(pending || data.state === "APPROVED") && (
            <Button
              variant="secondary"
              loading={busy === "WITHDRAW"}
              onClick={() => void act("WITHDRAW")}
            >
              {busy === "WITHDRAW" ? PENDING_LABELS.WITHDRAW : "Thu hồi để chỉnh sửa"}
            </Button>
          )}
        </div>
      </fieldset>
      {dirty && <p className="text-sm text-muted">Lưu dự thảo trước khi trình duyệt.</p>}

      <details className="rounded-md border border-border p-3">
        <summary className="flex min-h-touch cursor-pointer items-center font-medium text-text">
          Lịch sử xét duyệt
        </summary>
        <CouncilHistory data={data} />
      </details>
    </section>
  );
}

export function CouncilHistory({ data }: { readonly data: CouncilData }) {
  if (data.history.length === 0) {
    return <p className="pt-2 text-sm text-muted">Chưa có thao tác nào.</p>;
  }
  return (
    <ol className="flex flex-col gap-2 pt-2">
      {data.history.map((item, index) => (
        <li key={index} className="flex flex-col gap-0.5 border-t border-border pt-2 text-sm">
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
