"use client";
// Bảng danh sách Hội đồng chấm và tình trạng khai báo/rà soát xung đột lợi ích (API-97).
import { useState } from "react";

import { Button, DataTable, Icon, StatusBadge, type DataTableColumn } from "@/components/ui";
import type { CompetitionJudgeItem } from "@/lib/judging/api-client";
import {
  describeCoiDeclaration,
  describeFacultyReviewStatus,
  describeJudgeInvitationStatus,
  formatJudgingDateTime,
  getShortId,
  summarizeFacultyReviews,
} from "@/lib/judging/view-models";

export interface JudgeCouncilTableProps {
  readonly judges: readonly CompetitionJudgeItem[];
  readonly onRequestRevoke: (judge: CompetitionJudgeItem) => void;
}

export function JudgeCouncilTable({ judges, onRequestRevoke }: JudgeCouncilTableProps) {
  const [expandedInvitationId, setExpandedInvitationId] = useState<string | null>(null);

  const columns: readonly DataTableColumn<CompetitionJudgeItem>[] = [
    {
      key: "judge",
      header: "Giám khảo",
      cell: (judge) => (
        <div className="flex flex-col gap-0.5">
          <span className="font-medium text-text">{judge.name ?? "Chưa chấp nhận lời mời"}</span>
          <span className="font-mono text-sm text-muted">
            Mã lời mời: {getShortId(judge.invitationId)}
          </span>
        </div>
      ),
    },
    {
      key: "invitationStatus",
      header: "Lời mời",
      cell: (judge) => {
        const info = describeJudgeInvitationStatus(judge.invitationStatus);
        return (
          <StatusBadge status={info.badgeStatus} label={info.label} className="whitespace-nowrap" />
        );
      },
    },
    {
      key: "coi",
      header: "Xung đột lợi ích",
      cell: (judge) => {
        const coi = describeCoiDeclaration(judge);
        return (
          <div className="flex flex-col gap-1">
            <StatusBadge status={coi.badgeStatus} label={coi.label} />
            <span className="text-sm text-muted">{coi.detail}</span>
            {judge.conflictFaculties.length > 0 && (
              <span className="text-sm text-text">
                Khoa khai báo: {judge.conflictFaculties.join(", ")}
              </span>
            )}
          </div>
        );
      },
    },
    {
      key: "facultyReview",
      header: "Rà soát theo khoa",
      cell: (judge) => {
        if (judge.conflictFaculties.length === 0) {
          return <span className="text-sm text-muted">Không có khai báo theo khoa</span>;
        }
        const summary = summarizeFacultyReviews(judge);
        const expanded = expandedInvitationId === judge.invitationId;
        return (
          <div className="flex flex-col gap-1.5">
            <div className="flex flex-wrap gap-1.5">
              {summary.pending > 0 && (
                <StatusBadge status="PENDING" label={`${summary.pending} chờ rà soát`} />
              )}
              {summary.cleared > 0 && (
                <StatusBadge status="ELIGIBLE" label={`${summary.cleared} không trùng`} />
              )}
              {summary.conflict > 0 && (
                <StatusBadge status="REJECTED" label={`${summary.conflict} xung đột`} />
              )}
              {judge.facultyReviews.length === 0 && (
                <span className="text-sm text-muted">Chưa có đội nào cần rà soát</span>
              )}
            </div>
            {judge.facultyReviews.length > 0 && (
              <Button
                variant="text"
                size="sm"
                className="w-fit px-0"
                aria-expanded={expanded}
                onClick={() => setExpandedInvitationId(expanded ? null : judge.invitationId)}
              >
                {expanded ? "Ẩn chi tiết rà soát" : "Xem chi tiết theo đội"}
              </Button>
            )}
          </div>
        );
      },
    },
    {
      key: "assignmentCount",
      header: "Bài phụ trách",
      numeric: true,
      cell: (judge) => (
        <span className="font-medium text-text tabular-nums">{judge.assignmentCount}</span>
      ),
    },
    {
      key: "actions",
      header: "Thao tác",
      cell: (judge) => {
        const canRevoke =
          judge.invitationStatus === "PENDING" || judge.invitationStatus === "ACCEPTED";
        const disabledReason =
          judge.invitationStatus === "EXPIRED"
            ? "Lời mời đã hết hạn"
            : judge.invitationStatus === "REVOKED"
              ? "Đã thu hồi trước đó"
              : judge.invitationStatus === "ACCEPTED" && judge.openAssignmentCount > 0
                ? `Còn ${judge.openAssignmentCount} bài chưa khóa điểm. Thay người ở các bài đó trước.`
                : undefined;
        return (
          <Button
            variant="secondary"
            size="sm"
            className="whitespace-nowrap"
            disabledReason={disabledReason}
            onClick={() => {
              if (canRevoke) onRequestRevoke(judge);
            }}
          >
            {judge.invitationStatus === "ACCEPTED" ? "Rút giám khảo" : "Thu hồi lời mời"}
          </Button>
        );
      },
    },
  ];

  const expandedJudge =
    expandedInvitationId === null
      ? null
      : (judges.find((judge) => judge.invitationId === expandedInvitationId) ?? null);

  return (
    <section aria-labelledby="hoi-dong-cham-heading" className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 id="hoi-dong-cham-heading" className="text-xl font-semibold text-text">
          Danh sách Hội đồng chấm
        </h2>
        <p className="text-sm text-muted">
          Hiển thị trạng thái lời mời, tình trạng khai báo xung đột lợi ích và số bài đang phụ trách
          hiện hành của từng thành viên Hội đồng chấm.
        </p>
      </div>

      <DataTable
        caption="Danh sách lời mời và thành viên Hội đồng chấm"
        hideCaption
        columns={columns}
        rows={judges}
        rowKey={(judge) => judge.invitationId}
        empty="Chưa có giám khảo nào được mời vào cuộc thi này. Dùng nút Mời giám khảo để bắt đầu."
      />

      {expandedJudge !== null && expandedJudge.facultyReviews.length > 0 && (
        <div
          role="region"
          aria-label={`Chi tiết rà soát theo khoa của ${expandedJudge.name ?? "giám khảo"}`}
          className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-5 shadow-sm"
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="font-semibold text-text">
                Chi tiết rà soát xung đột lợi ích theo khoa —{" "}
                {expandedJudge.name ?? `Lời mời ${getShortId(expandedJudge.invitationId)}`}
              </h3>
              <p className="text-sm text-muted">
                Khoa đã khai báo: {expandedJudge.conflictFaculties.join(", ")}
              </p>
            </div>
            <Button variant="secondary" size="sm" onClick={() => setExpandedInvitationId(null)}>
              Đóng chi tiết
            </Button>
          </div>

          <div
            role="note"
            className="flex items-start gap-2.5 rounded-md border border-warning-strong bg-warning-subtle p-3.5 text-sm text-warning"
          >
            <Icon name="alert" className="mt-0.5 shrink-0" />
            <p>
              Để ghi kết quả rà soát, mở mục “Rà soát theo khoa” của từng đội trong bảng Ma trận
              phân công bên dưới.
            </p>
          </div>

          <ul className="flex flex-col gap-2">
            {expandedJudge.facultyReviews.map((review) => {
              const statusInfo = describeFacultyReviewStatus(review.status);
              return (
                <li
                  key={review.teamId}
                  className="flex flex-col gap-1 rounded-md border border-border bg-surface-page p-3 text-sm"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono font-medium text-text">
                      Đội #{getShortId(review.teamId)}
                    </span>
                    <StatusBadge status={statusInfo.badgeStatus} label={statusInfo.label} />
                  </div>
                  {review.reviewedAt !== null && (
                    <p className="text-muted">
                      Rà soát lúc {formatJudgingDateTime(review.reviewedAt)} · Đã đối chiếu{" "}
                      {review.reviewedMemberCount ?? 0} thành viên
                    </p>
                  )}
                  {review.reason !== null && (
                    <p className="text-text">
                      <span className="font-medium">Lý do:</span> {review.reason}
                    </p>
                  )}
                  {review.evidence !== null && (
                    <p className="text-muted">
                      <span className="font-medium text-text">Căn cứ:</span> {review.evidence}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}
