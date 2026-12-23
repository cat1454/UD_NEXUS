"use client";
// Danh sách Cố vấn và lời mời, thu hồi hoặc rút Cố vấn (SC-27, API-168, API-169, D21).
import { useState } from "react";

import { ReasonTextarea } from "@/components/judges/judge-dialogs";
import {
  Button,
  ConfirmDialog,
  DataTable,
  ErrorAlert,
  StatusBadge,
  type DataTableColumn,
} from "@/components/ui";
import { MAX_REVOKE_REASON_LENGTH, getShortId } from "@/lib/judging/view-models";
import {
  revokeMentorInvitation,
  type CompetitionMentorItem,
} from "@/lib/mentoring/organizer-client";
import { applicationProblem, type ApplicationProblem } from "@/lib/teams/application-model";

const STATUS_LABELS: Readonly<Record<CompetitionMentorItem["invitationStatus"], string>> = {
  PENDING: "Chờ nhận lời",
  ACCEPTED: "Đã nhận lời",
  REVOKED: "Đã thu hồi",
  EXPIRED: "Hết hạn",
};

/** API không trả email của lời mời chưa nhận, nên chỉ phân biệt được bằng mã. */
const mentorLabel = (mentor: CompetitionMentorItem) =>
  mentor.name ?? `Lời mời #${getShortId(mentor.invitationId)}`;

export interface MentorListProps {
  readonly competitionId: string;
  readonly mentors: readonly CompetitionMentorItem[];
  readonly onRevoked: (message: string) => void;
}

export function MentorList({ competitionId, mentors, onRevoked }: MentorListProps) {
  const [target, setTarget] = useState<CompetitionMentorItem | null>(null);
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<ApplicationProblem | null>(null);
  const isRemoval = target?.invitationStatus === "ACCEPTED";

  function ask(mentor: CompetitionMentorItem) {
    setReason("");
    setReasonError(null);
    setProblem(null);
    setTarget(mentor);
  }

  async function revoke() {
    if (target === null || saving) return;
    if (reason.trim() === "") {
      setReasonError("Nhập lý do trước khi tiếp tục.");
      return;
    }
    setSaving(true);
    setProblem(null);
    try {
      await revokeMentorInvitation(competitionId, target.invitationId, reason.trim());
      setTarget(null);
      onRevoked(isRemoval ? `Đã rút ${mentorLabel(target)} khỏi cuộc thi.` : "Đã thu hồi lời mời.");
    } catch (error) {
      setProblem(applicationProblem(error, "Chưa lưu được thay đổi."));
    } finally {
      setSaving(false);
    }
  }

  const columns: readonly DataTableColumn<CompetitionMentorItem>[] = [
    {
      key: "name",
      header: "Cố vấn",
      cell: (mentor) => <span className="font-medium text-text">{mentorLabel(mentor)}</span>,
    },
    {
      key: "status",
      header: "Lời mời",
      cell: (mentor) => (
        <StatusBadge
          status={mentor.invitationStatus}
          label={STATUS_LABELS[mentor.invitationStatus]}
        />
      ),
    },
    {
      key: "bookings",
      header: "Lịch hẹn sắp tới",
      numeric: true,
      cell: (mentor) => mentor.upcomingBookingCount,
    },
    {
      key: "actions",
      header: "Thao tác",
      cell: (mentor) =>
        mentor.invitationStatus === "PENDING" || mentor.invitationStatus === "ACCEPTED" ? (
          <Button
            size="sm"
            variant="secondary"
            aria-label={`${mentor.invitationStatus === "ACCEPTED" ? "Rút" : "Thu hồi"} ${mentorLabel(mentor)}`}
            disabledReason={
              mentor.upcomingBookingCount > 0 ? "Còn lịch hẹn sắp tới với đội" : undefined
            }
            onClick={() => ask(mentor)}
          >
            {mentor.invitationStatus === "ACCEPTED" ? "Rút…" : "Thu hồi…"}
          </Button>
        ) : (
          <span className="text-sm text-muted">—</span>
        ),
    },
  ];

  return (
    <>
      <DataTable
        caption="Danh sách Cố vấn và lời mời"
        hideCaption
        columns={columns}
        rows={mentors}
        rowKey={(mentor) => mentor.invitationId}
        empty="Chưa mời Cố vấn nào."
      />
      <ConfirmDialog
        open={target !== null}
        onClose={() => {
          if (!saving) setTarget(null);
        }}
        onConfirm={() => void revoke()}
        title={isRemoval && target !== null ? `Rút ${mentorLabel(target)}?` : "Thu hồi lời mời?"}
        description={
          isRemoval
            ? "Người này không còn mở khung giờ hay xem hồ sơ đội trong cuộc thi. Biên bản góp ý cũ vẫn giữ."
            : "Đường dẫn trong thư mời không dùng được nữa."
        }
        confirmLabel={isRemoval ? "Rút Cố vấn" : "Thu hồi lời mời"}
        irreversible
        loading={saving}
      >
        <div className="flex flex-col gap-3">
          <ReasonTextarea
            label="Lý do"
            hint="Lưu vào nhật ký kiểm toán. Đừng ghi thông tin cá nhân."
            value={reason}
            maxLength={MAX_REVOKE_REASON_LENGTH}
            disabled={saving}
            error={reasonError}
            onChange={(value) => {
              setReason(value);
              setReasonError(null);
            }}
          />
          {problem !== null && <ErrorAlert message={problem.message} hint={problem.hint} />}
        </div>
      </ConfirmDialog>
    </>
  );
}
