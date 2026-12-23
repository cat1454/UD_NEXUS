"use client";
// Nộp báo cáo tổng kết và xem kết luận nghiệm thu (SC-46, R06, R08, T-164).
import { RESEARCH_REPORT_NOTE_MAX_LENGTH } from "@ud-nexus/core/research";
import { useId, useState } from "react";

import { ReasonField } from "@/components/admin/reason-field";
import { Button, ConfirmDialog } from "@/components/ui";
import {
  researchReportPath,
  submitResearchReport,
  type ResearchProjectDetail,
} from "@/lib/research/api-client";
import { RESEARCH_STATUS_LABELS, availableAction } from "@/lib/research/view-model";
import { formatVietnamDateTime } from "@/lib/teams/view-models";

import { LINK_CLASS, ProblemAlert, ResearchBadge, useAction } from "./parts";

const ACCEPTED_FILES = ".pdf,.pptx,.png,.jpg,.jpeg";

interface ReportProps {
  readonly project: ResearchProjectDetail;
  readonly onChanged: (notice: string) => void;
  readonly onStale: () => void;
}

export function ReportPanel(props: ReportProps) {
  const { project } = props;
  if (project.report !== null) return <SubmittedReport project={project} />;
  if (availableAction(project) === "REPORT") return <ReportForm {...props} />;
  return (
    <p className="text-muted">
      {project.status === "ACTIVE"
        ? "Chủ nhiệm chưa nộp báo cáo tổng kết."
        : `Chủ nhiệm nộp báo cáo tổng kết khi đề tài đang thực hiện. Hiện tại: ${RESEARCH_STATUS_LABELS[project.status].toLowerCase()}.`}
    </p>
  );
}

function ReportForm({ project, onChanged, onStale }: ReportProps) {
  const id = useId();
  const [file, setFile] = useState<File | null>(null);
  const [note, setNote] = useState("");
  const [confirming, setConfirming] = useState(false);
  const { pending, problem, run } = useAction(onStale);

  async function submit() {
    if (file === null) return;
    const isSent = await run(() => submitResearchReport(project.id, file, note));
    setConfirming(false);
    if (isSent) onChanged("Đã nộp báo cáo tổng kết. Đơn vị chủ trì sẽ nghiệm thu.");
  }

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <ProblemAlert problem={problem} />
      <div className="flex min-w-0 flex-col gap-1">
        <label htmlFor={`${id}-file`} className="font-medium text-text">
          Tệp báo cáo tổng kết
        </label>
        <p id={`${id}-file-hint`} className="text-sm text-muted">
          PDF, PPTX, PNG hoặc JPEG, tối đa 20 MB.
        </p>
        <input
          id={`${id}-file`}
          type="file"
          accept={ACCEPTED_FILES}
          aria-describedby={`${id}-file-hint`}
          onChange={(event) => setFile(event.target.files?.[0] ?? null)}
          className="min-h-touch w-full min-w-0 rounded-md border border-border-control bg-surface p-2 text-base text-text"
        />
      </div>
      <ReasonField
        id={`${id}-note`}
        label="Ghi chú"
        required={false}
        placeholder="Điều đơn vị chủ trì cần lưu ý khi đọc báo cáo"
        value={note}
        maxLength={RESEARCH_REPORT_NOTE_MAX_LENGTH}
        error={problem?.fields.note ?? null}
        onChange={setNote}
      />
      <Button
        loading={pending}
        className="self-start"
        disabledReason={file === null ? "Chọn tệp báo cáo để nộp." : undefined}
        onClick={() => setConfirming(true)}
      >
        Nộp báo cáo tổng kết
      </Button>
      <ConfirmDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        onConfirm={() => void submit()}
        loading={pending}
        irreversible
        confirmVariant="primary"
        title="Nộp báo cáo tổng kết?"
        description={`Mỗi đề tài chỉ nộp một lần. Bạn không thay được tệp "${file?.name ?? ""}" sau khi nộp.`}
        confirmLabel="Nộp báo cáo"
      />
    </div>
  );
}

function SubmittedReport({ project }: { readonly project: ResearchProjectDetail }) {
  const { report, acceptance } = project;
  if (report === null) return null;
  return (
    <div className="flex min-w-0 flex-col gap-5">
      <div className="flex flex-col items-start gap-1">
        <a href={researchReportPath(project.id)} download className={LINK_CLASS}>
          Tải báo cáo tổng kết
        </a>
        <p className="text-sm text-muted">
          {report.submitterName} nộp lúc {formatVietnamDateTime(report.submittedAt)}
        </p>
        {report.note !== null && (
          <p className="max-w-prose break-words whitespace-pre-line text-text">{report.note}</p>
        )}
      </div>
      <div className="flex flex-col items-start gap-2 border-t border-border pt-4">
        <h3 className="text-base text-text">Kết luận nghiệm thu</h3>
        <ResearchBadge project={{ status: project.status, outcome: acceptance?.outcome ?? null }} />
        {acceptance !== null && (
          <>
            <p className="max-w-prose break-words whitespace-pre-line text-text">
              {acceptance.comment}
            </p>
            <p className="text-sm text-muted">
              {acceptance.actorName} · {formatVietnamDateTime(acceptance.decidedAt)}
            </p>
          </>
        )}
      </div>
    </div>
  );
}
