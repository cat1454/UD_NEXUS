"use client";
// Chi tiết một nội dung bị báo cáo: bản chụp, lý do, lịch sử chế tài, xem danh tính và kết luận. Danh tính
// chỉ nằm trong state của khung này; cha đặt `key` theo báo cáo nên đổi báo cáo là mất danh tính đã xem.
import { useEffect, useRef, useState } from "react";

import { formatVnDateTime } from "@/components/organizer/unit-labels";
import { Button, StatusBadge } from "@/components/ui";
import { requestPortalJson } from "@/lib/portal/api-client";

import {
  buildResolveBody,
  isActionableReport,
  nextSanctionLevel,
  readEvidence,
  reportReasonText,
  reportStatusBadge,
  sanctionHistoryText,
  sanctionText,
  targetTypeText,
  verdictOptions,
  type ModerationReport,
  type ResolveResult,
  type RevealedIdentity,
} from "./admin-moderation-model";
import { IdentityRevealDialog } from "./identity-reveal-dialog";
import { ModerationDecisionDialog } from "./moderation-decision-dialog";

export interface ModerationReportDetailProps {
  readonly report: ModerationReport;
  readonly onResolved: (result: ResolveResult) => void;
  readonly onStale: () => void;
}

export function ModerationReportDetail({
  report,
  onResolved,
  onStale,
}: ModerationReportDetailProps) {
  const [dialog, setDialog] = useState<"reveal" | "resolve" | null>(null);
  const [identity, setIdentity] = useState<RevealedIdentity | null>(null);
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  const evidence = readEvidence(report.evidenceSnapshot);
  const badge = reportStatusBadge(report.status);
  const level = nextSanctionLevel(report.priorSanctionsSummary);
  const actionable = isActionableReport(report);

  // Mở chi tiết thì đưa focus tới tiêu đề, vì trên màn hình hẹp khung này nằm dưới danh sách. Xem xong danh
  // tính cũng vậy, vì nút vừa bấm đã biến mất.
  useEffect(() => {
    headingRef.current?.focus();
  }, [identity]);

  return (
    <section
      aria-labelledby="moderation-detail-heading"
      className="flex min-w-0 flex-col gap-4 rounded-md border border-border bg-surface p-4 shadow-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2
          id="moderation-detail-heading"
          ref={headingRef}
          tabIndex={-1}
          className="text-lg font-semibold text-text"
        >
          Chi tiết báo cáo
        </h2>
        <StatusBadge status={badge.status} label={badge.label} />
      </div>

      <figure className="flex flex-col gap-2">
        <figcaption className="text-sm text-muted">
          Bản chụp nội dung lúc bị báo cáo, giữ làm bằng chứng
        </figcaption>
        <blockquote className="max-h-60 overflow-y-auto overscroll-contain rounded-md bg-surface-sunken p-3 break-words whitespace-pre-wrap text-text">
          {evidence.body ?? "Bản chụp không có nội dung chữ."}
        </blockquote>
      </figure>

      <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <dt className="text-sm text-muted">Bí danh</dt>
          <dd className="break-words">{evidence.alias ?? "Không có"}</dd>
        </div>
        <div>
          <dt className="text-sm text-muted">Nơi đăng</dt>
          <dd>{targetTypeText(report.targetType)}</dd>
        </div>
        <div>
          <dt className="text-sm text-muted">Đăng lúc</dt>
          <dd>{formatVnDateTime(evidence.createdAt)}</dd>
        </div>
        <div>
          <dt className="text-sm text-muted">Báo cáo đầu tiên</dt>
          <dd>{formatVnDateTime(report.createdAt)}</dd>
        </div>
        <div className="sm:col-span-2">
          <dt className="text-sm text-muted">Lịch sử xử lý vi phạm</dt>
          <dd>{sanctionHistoryText(report.priorSanctionsSummary)}</dd>
        </div>
        <div className="sm:col-span-2">
          <dt className="text-sm text-muted">Lý do báo cáo ({report.reportCount} lượt)</dt>
          <dd>
            <ul className="flex list-disc flex-col gap-1 pl-5">
              {report.reasons.map((reason) => (
                <li key={`${reason.code}:${reason.detail ?? ""}`} className="break-words">
                  {reportReasonText(reason.code)}
                  {reason.detail !== null && `: ${reason.detail}`}
                </li>
              ))}
            </ul>
          </dd>
        </div>
      </dl>

      {identity !== null && (
        <div
          role="status"
          className="flex flex-col gap-1 rounded-md border border-border-control bg-surface-sunken p-3"
        >
          <p className="text-sm text-muted">Danh tính thật · lượt xem đã ghi nhật ký</p>
          <p className="font-semibold break-words text-text">{identity.displayName}</p>
          <p className="break-words">{identity.university ?? "Chưa có thông tin trường"}</p>
        </div>
      )}

      <div className="flex flex-wrap gap-3">
        {identity === null && (
          <Button variant="secondary" onClick={() => setDialog("reveal")}>
            Xem danh tính thật
          </Button>
        )}
        {actionable && <Button onClick={() => setDialog("resolve")}>Kết luận báo cáo</Button>}
      </div>

      {dialog === "reveal" && (
        <IdentityRevealDialog
          reportId={report.reportId}
          onClose={() => setDialog(null)}
          onRevealed={(revealed) => {
            setIdentity(revealed);
            setDialog(null);
          }}
        />
      )}
      {dialog === "resolve" && (
        <ModerationDecisionDialog
          title="Kết luận báo cáo"
          description={`Quyết định áp dụng cho cả ${report.reportCount} báo cáo của nội dung này và không sửa lại được.`}
          legend="Kết luận"
          options={verdictOptions(level)}
          noteLabel="Lý do kết luận"
          notePlaceholder="Nêu rõ căn cứ để người xử lý sau đối chiếu được."
          submit={(verdict, note) =>
            requestPortalJson<ResolveResult>(
              `/api/v1/moderation/reports/${report.reportId}/resolve`,
              { method: "POST", body: buildResolveBody(verdict, note, level) },
            )
          }
          onDone={onResolved}
          onClose={() => setDialog(null)}
          onStale={onStale}
        >
          <p className="text-sm text-muted">
            Mức xử lý tăng dần theo số lần vi phạm: cảnh cáo, hạn chế ẩn danh 7 ngày, khóa tài
            khoản. Bậc kế tiếp của người này là{" "}
            <strong className="text-text">{sanctionText(level).toLowerCase()}</strong>.
          </p>
        </ModerationDecisionDialog>
      )}
    </section>
  );
}
