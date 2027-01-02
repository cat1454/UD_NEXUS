"use client";
// GVHD xác nhận, đơn vị chủ trì duyệt và ghi nghiệm thu (SC-44, SC-45, R04, R05, R07, T-164).
import {
  RESEARCH_DECISION_REASON_MAX_LENGTH,
  type ResearchAcceptanceOutcome,
} from "@ud-nexus/core/research";
import { useId, useState } from "react";

import { ReasonField } from "@/components/admin/reason-field";
import { Button, ConfirmDialog } from "@/components/ui";
import {
  decideAsAdvisor,
  decideAsUnit,
  recordResearchAcceptance,
  type ResearchProjectDetail,
} from "@/lib/research/api-client";
import { availableAction } from "@/lib/research/view-model";

import { ProblemAlert, useAction } from "./parts";

interface DecisionProps {
  readonly project: ResearchProjectDetail;
  readonly advisorFullText?: string | null;
  readonly onChanged: (notice: string) => void;
  readonly onStale: () => void;
}

const REVIEWS = {
  ADVISOR: {
    decide: decideAsAdvisor,
    approveLabel: "Xác nhận hướng dẫn",
    approveHint: (project: ResearchProjectDetail) =>
      `Sau khi bạn xác nhận, đề tài được gửi tới ${project.unit?.name ?? "đơn vị chủ trì"} để xét duyệt.`,
    approved: "Đã xác nhận hướng dẫn và gửi đề tài tới đơn vị chủ trì.",
  },
  UNIT: {
    decide: decideAsUnit,
    approveLabel: "Phê duyệt thực hiện",
    approveHint: () => "Nhóm bắt đầu thực hiện và nộp báo cáo tổng kết khi xong.",
    approved: "Đã phê duyệt đề tài.",
  },
} as const;

/** Chỉ hiện khi người xem đúng vai trò và đề tài đang chờ họ. */
export function DecisionPanel(props: DecisionProps) {
  const action = availableAction(props.project);
  if (action === "ADVISOR" || action === "UNIT") return <ReviewForm {...props} stage={action} />;
  if (action === "ACCEPTANCE") return <AcceptanceForm {...props} />;
  return null;
}

function ReviewForm({
  project,
  advisorFullText = null,
  onChanged,
  onStale,
  stage,
}: DecisionProps & { readonly stage: keyof typeof REVIEWS }) {
  const reasonId = useId();
  const [reason, setReason] = useState("");
  const { pending, problem, run } = useAction(onStale);
  const review = REVIEWS[stage];
  const isAdvisorFull = stage === "ADVISOR" && advisorFullText !== null;

  async function decide(isApproved: boolean) {
    if (await run(() => review.decide(project.id, isApproved, reason.trim()))) {
      onChanged(isApproved ? review.approved : "Đã trả đề tài về bản nháp kèm lý do.");
    }
  }

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <ProblemAlert problem={problem} />
      <div className="flex flex-col items-start gap-2">
        {!isAdvisorFull && <p className="text-text">{review.approveHint(project)}</p>}
        <Button
          loading={pending}
          disabledReason={isAdvisorFull ? advisorFullText : undefined}
          onClick={() => void decide(true)}
        >
          {review.approveLabel}
        </Button>
      </div>
      <div className="flex flex-col gap-3 border-t border-border pt-4">
        <ReasonField
          id={reasonId}
          label="Lý do trả về"
          placeholder="Nêu mục cần sửa để chủ nhiệm biết việc phải làm"
          value={reason}
          maxLength={RESEARCH_DECISION_REASON_MAX_LENGTH}
          error={problem?.fields.reason ?? null}
          onChange={setReason}
        />
        <Button
          variant="secondary"
          loading={pending}
          className="self-start"
          disabledReason={reason.trim() === "" ? "Nhập lý do để trả về." : undefined}
          onClick={() => void decide(false)}
        >
          Trả về bản nháp
        </Button>
      </div>
    </div>
  );
}

const OUTCOMES: readonly (readonly [ResearchAcceptanceOutcome, string])[] = [
  ["PASS", "Đạt"],
  ["FAIL", "Không đạt"],
];

function AcceptanceForm({ project, onChanged, onStale }: DecisionProps) {
  const id = useId();
  const [outcome, setOutcome] = useState<ResearchAcceptanceOutcome | null>(null);
  const [comment, setComment] = useState("");
  const [confirming, setConfirming] = useState(false);
  const { pending, problem, run } = useAction(onStale);
  const isComplete = outcome !== null && comment.trim() !== "";
  const outcomeLabel = outcome === "PASS" ? "Đạt" : "Không đạt";

  async function record() {
    if (outcome === null) return;
    const isRecorded = await run(() =>
      recordResearchAcceptance(project.id, outcome, comment.trim()),
    );
    setConfirming(false);
    if (isRecorded) onChanged("Đã ghi kết quả nghiệm thu và đóng đề tài.");
  }

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <ProblemAlert problem={problem} />
      <fieldset className="flex flex-col gap-1">
        <legend className="font-medium text-text">Kết luận nghiệm thu</legend>
        <div className="flex flex-wrap gap-x-6">
          {OUTCOMES.map(([value, label]) => (
            <label key={value} className="flex min-h-touch cursor-pointer items-center gap-2">
              <input
                type="radio"
                name={`${id}-outcome`}
                value={value}
                checked={outcome === value}
                onChange={() => setOutcome(value)}
                className="size-6 accent-primary"
              />
              {label}
            </label>
          ))}
        </div>
      </fieldset>
      <ReasonField
        id={`${id}-comment`}
        label="Nhận xét nghiệm thu"
        placeholder="Nhận xét về số liệu và mức đạt mục tiêu"
        value={comment}
        maxLength={RESEARCH_DECISION_REASON_MAX_LENGTH}
        error={problem?.fields.comment ?? null}
        onChange={setComment}
      />
      <Button
        loading={pending}
        className="self-start"
        disabledReason={isComplete ? undefined : "Chọn kết luận và nhập nhận xét."}
        onClick={() => setConfirming(true)}
      >
        Ghi kết quả nghiệm thu
      </Button>
      <ConfirmDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        onConfirm={() => void record()}
        loading={pending}
        irreversible
        title={`Ghi kết luận "${outcomeLabel}"?`}
        description="Đề tài sẽ đóng và không sửa được kết luận hay nhận xét sau khi ghi."
        confirmLabel={`Ghi kết luận ${outcomeLabel}`}
      />
    </div>
  );
}
