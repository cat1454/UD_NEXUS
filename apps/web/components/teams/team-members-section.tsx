"use client";
// Danh sách thành viên trong Không gian đội (SC-09, U06, T-117): chuyển Trưởng nhóm, loại thành viên, rời đội.
import { isTeamMembershipChangeOpen } from "@ud-nexus/core/team";
import { useState } from "react";

import {
  Button,
  ConfirmDialog,
  DataTable,
  ErrorAlert,
  StatusBadge,
  type DataTableColumn,
} from "@/components/ui";
import { cx } from "@/components/ui/cx";
import type { TeamMemberItem, TeamSpaceData } from "@/lib/teams/api-client";
import { applicationProblem, type ApplicationProblem } from "@/lib/teams/application-model";
import { removeTeamMember, transferTeamLeader } from "@/lib/teams/membership-client";
import {
  describeVerificationBadge,
  formatTeamMemberRole,
  formatVietnamDateTime,
} from "@/lib/teams/view-models";

type MembershipAction = "TRANSFER" | "REMOVE" | "LEAVE" | "WITHDRAW";

interface PendingAction {
  readonly action: MembershipAction;
  readonly member: TeamMemberItem;
}

interface RegistrationWindow {
  readonly isOpen: boolean;
  /** Hạn đăng ký, đã đổi sang giờ Việt Nam. */
  readonly deadline: string;
}

/** Hết hạn đăng ký thì API-21, API-24 không nhận người vào đội nữa: rời đội lúc này là rời hẳn cuộc thi. */
const cannotReturn = (deadline: string) =>
  `Hạn đăng ký đã qua từ ${deadline}, nên bạn sẽ không thể tham gia lại cuộc thi này.`;

const ACTION_COPY = {
  TRANSFER: {
    title: (name: string) => `Chuyển Trưởng nhóm cho ${name}?`,
    description: () =>
      "Bạn trở thành thành viên thường. Chỉ Trưởng nhóm mới nộp bài chính thức, mời và loại thành viên.",
    confirmLabel: "Chuyển Trưởng nhóm",
    done: (name: string) => `${name} đã là Trưởng nhóm.`,
    irreversible: false,
  },
  REMOVE: {
    title: (name: string) => `Loại ${name} khỏi đội?`,
    description: ({ isOpen, deadline }: RegistrationWindow) =>
      `Người này không mở được hồ sơ của đội nữa. Đội được kiểm tra lại quy mô và số trường.${
        isOpen
          ? ""
          : ` Hạn đăng ký đã qua từ ${deadline}, nên đội không nhận lại hoặc thêm được thành viên.`
      }`,
    confirmLabel: "Loại khỏi đội",
    done: (name: string) => `${name} đã ra khỏi đội.`,
    irreversible: true,
  },
  LEAVE: {
    title: () => "Rời đội?",
    description: ({ isOpen, deadline }: RegistrationWindow) =>
      `Bạn không mở được hồ sơ của đội nữa. ${
        isOpen
          ? `Bạn có thể quay lại bằng mã mời, hoặc vào đội khác, trước hạn đăng ký ${deadline}.`
          : cannotReturn(deadline)
      }`,
    confirmLabel: "Rời đội",
    done: () => "",
    irreversible: true,
  },
  WITHDRAW: {
    title: () => "Rời đội và rút khỏi cuộc thi?",
    description: ({ isOpen, deadline }: RegistrationWindow) =>
      `Đội chỉ còn bạn nên sẽ rút khỏi cuộc thi và không mở lại được, kể cả khi đã nộp bài. ${
        isOpen
          ? `Bạn có thể vào hoặc lập đội khác trước hạn đăng ký ${deadline}.`
          : cannotReturn(deadline)
      }`,
    confirmLabel: "Rời và rút đội",
    done: () => "",
    irreversible: true,
  },
} as const satisfies Record<MembershipAction, object>;

export interface TeamMembersSectionProps {
  readonly team: TeamSpaceData;
  readonly currentUserId: string;
  /** Giờ máy chủ lúc tải trang; thiếu thì để API quyết định. */
  readonly serverNowIso?: string;
  readonly onChanged: () => void;
  readonly onLeft: () => void;
}

export function TeamMembersSection({
  team,
  currentUserId,
  serverNowIso,
  onChanged,
  onLeft,
}: TeamMembersSectionProps) {
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<ApplicationProblem | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const me = team.members.find((member) => member.userId === currentUserId);
  const isLeader = team.myRole === "LEADER";
  const isAlone = team.members.length === 1;
  const canChange = team.status !== "WITHDRAWN" && isChangeOpen(team, serverNowIso);
  const requiresInterSchool = team.competition.minUniversities > 1;
  const schoolCodes = [...new Set(team.members.map((member) => member.university.code))];

  function ask(action: MembershipAction, member: TeamMemberItem) {
    setNotice(null);
    setProblem(null);
    setPending({ action, member });
  }

  async function confirm({ action, member }: PendingAction) {
    if (saving) return;
    setSaving(true);
    setProblem(null);
    try {
      if (action === "TRANSFER") await transferTeamLeader(team.teamId, member.userId);
      else await removeTeamMember(team.teamId, member.userId);
      setPending(null);
      if (action === "LEAVE" || action === "WITHDRAW") {
        onLeft();
        return;
      }
      setNotice(ACTION_COPY[action].done(member.fullName));
      onChanged();
    } catch (error) {
      setProblem(applicationProblem(error, "Chưa lưu được thay đổi."));
    } finally {
      setSaving(false);
    }
  }

  const columns: readonly DataTableColumn<TeamMemberItem>[] = [
    ...memberColumns(currentUserId),
    ...(isLeader && canChange && !isAlone
      ? [
          {
            key: "actions",
            header: "Thao tác",
            cell: (member: TeamMemberItem) =>
              member.userId === currentUserId ? (
                <span className="text-sm text-muted">—</span>
              ) : (
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    aria-label={`Chuyển quyền Trưởng nhóm cho ${member.fullName}`}
                    onClick={() => ask("TRANSFER", member)}
                  >
                    Chuyển quyền…
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    aria-label={`Loại ${member.fullName} khỏi đội`}
                    onClick={() => ask("REMOVE", member)}
                  >
                    Loại…
                  </Button>
                </div>
              ),
          },
        ]
      : []),
  ];
  const copy = pending === null ? null : ACTION_COPY[pending.action];

  return (
    <section
      aria-labelledby="team-members-heading"
      className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-5 shadow-sm"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="team-members-heading" className="text-xl text-text">
          Danh sách thành viên ({team.eligibility.memberCount}/{team.competition.maxTeamSize})
        </h2>
        {requiresInterSchool && (
          <p className="text-sm text-muted tabular-nums">
            Liên trường: {team.eligibility.universityCount}/{team.competition.minUniversities}{" "}
            trường
            {schoolCodes.length > 0 ? ` (${schoolCodes.join(", ")})` : ""}
          </p>
        )}
      </div>
      {notice !== null && (
        <p role="status" className="rounded-md bg-success-subtle px-3 py-2 text-sm text-success">
          {notice}
        </p>
      )}
      <DataTable
        caption="Danh sách thành viên đội thi"
        hideCaption
        columns={columns}
        rows={team.members}
        rowKey={(member) => member.userId}
        empty="Chưa có thành viên nào trong đội."
      />
      {canChange && me !== undefined ? (
        isLeader && !isAlone ? (
          <p className="text-sm text-muted">
            Muốn rời đội, hãy chuyển Trưởng nhóm cho người khác trước.
          </p>
        ) : (
          <Button
            variant="secondary"
            className="w-fit"
            onClick={() => ask(isLeader ? "WITHDRAW" : "LEAVE", me)}
          >
            Rời đội…
          </Button>
        )
      ) : (
        team.status !== "WITHDRAWN" && (
          <p className="text-sm text-muted">
            Danh sách thành viên đã chốt vì vòng hiện tại không còn nhận bài.
          </p>
        )
      )}
      <ConfirmDialog
        open={pending !== null}
        onClose={() => {
          if (!saving) setPending(null);
        }}
        onConfirm={() => {
          if (pending !== null) void confirm(pending);
        }}
        title={pending === null ? "" : (copy?.title(pending.member.fullName) ?? "")}
        description={copy?.description(registrationWindow(team, serverNowIso)) ?? ""}
        confirmLabel={copy?.confirmLabel ?? "Rời đội"}
        irreversible={copy?.irreversible ?? false}
        loading={saving}
      >
        {pending !== null && submittedTeamWarning(team, pending) !== null && (
          <p
            role="note"
            className="rounded-md bg-warning-subtle px-3 py-2 text-sm font-medium text-warning"
          >
            {submittedTeamWarning(team, pending)}
          </p>
        )}
        {problem !== null && <ErrorAlert message={problem.message} hint={problem.hint} />}
      </ConfirmDialog>
    </section>
  );
}

/**
 * Đội đã nộp bài vẫn đổi thành viên được trước hạn (API-26), nhưng thiếu người hoặc thiếu trường thì mất
 * điều kiện dự thi dù bài vẫn ghi là đã nộp. Đội tự rút (WITHDRAW) đã có lời cảnh báo riêng.
 */
export function submittedTeamWarning(
  team: TeamSpaceData,
  { action, member }: PendingAction,
): string | null {
  if (team.currentRound?.hasOfficialSubmission !== true) return null;
  if (action !== "LEAVE" && action !== "REMOVE") return null;
  const remaining = team.members.filter((other) => other.userId !== member.userId);
  const schoolCount = new Set(remaining.map((other) => other.university.id)).size;
  const { minTeamSize, minUniversities } = team.competition;
  const missing = [
    ...(remaining.length < minTeamSize
      ? [`còn ${remaining.length}/${minTeamSize} thành viên tối thiểu`]
      : []),
    ...(schoolCount < minUniversities
      ? [`còn ${schoolCount}/${minUniversities} trường tối thiểu`]
      : []),
  ];
  if (missing.length === 0) return null;
  return `Đội đã nộp bài. Sau thao tác này đội ${missing.join(" và ")}, nên không còn đủ điều kiện dự thi cho tới khi bổ sung thành viên.`;
}

/** Cùng quy tắc với API-21, API-24: đúng hạn vẫn còn nhận. Thiếu giờ máy chủ thì chỉ nêu hạn. */
function registrationWindow(
  { competition: { registrationDeadline } }: TeamSpaceData,
  serverNowIso: string | undefined,
): RegistrationWindow {
  return {
    isOpen:
      serverNowIso === undefined ||
      new Date(serverNowIso).getTime() <= new Date(registrationDeadline).getTime(),
    deadline: formatVietnamDateTime(registrationDeadline),
  };
}

/** Cùng quy tắc với API-26, API-27; `currentRound` của API-22 chính là vòng mà quy tắc này xét. */
function isChangeOpen(team: TeamSpaceData, serverNowIso: string | undefined): boolean {
  if (team.currentRound === null) return false;
  const deadline = new Date(team.currentRound.submissionDeadline);
  const now = serverNowIso === undefined ? deadline : new Date(serverNowIso);
  return isTeamMembershipChangeOpen(
    team.competition.status,
    [{ ...team.currentRound, submissionDeadline: deadline }],
    now,
  );
}

function memberColumns(currentUserId: string): readonly DataTableColumn<TeamMemberItem>[] {
  return [
    {
      key: "member",
      header: "Thành viên",
      cell: (member) => (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-semibold text-text">{member.fullName}</span>
          {member.userId === currentUserId && (
            <span className="rounded-sm bg-primary-subtle px-1.5 py-0.5 text-xs font-semibold text-primary">
              Bạn
            </span>
          )}
        </div>
      ),
    },
    {
      key: "university",
      header: "Trường thành viên",
      cell: (member) => (
        <div className="flex flex-col">
          <span className="font-medium text-text">{member.university.code}</span>
          <span className="text-sm text-muted">{member.university.name}</span>
        </div>
      ),
    },
    {
      key: "role",
      header: "Vai trò",
      cell: (member) => (
        <span
          className={cx(
            "whitespace-nowrap",
            member.role === "LEADER" ? "font-semibold text-text" : "text-muted",
          )}
        >
          {formatTeamMemberRole(member.role)}
        </span>
      ),
    },
    {
      key: "verification",
      header: "Xác thực",
      cell: (member) => {
        const badge = describeVerificationBadge(member.verificationStatus);
        return <StatusBadge status={badge.statusKey} label={badge.label} />;
      },
    },
  ];
}
