"use client";
// Ban tổ chức của một cuộc thi (/organizer/competitions/[competitionId]/organizers, B10, N14, T-439).
import type { Route } from "next";
import { useMemo } from "react";

import {
  assignCompetitionOrganizer,
  inviteCompetitionOrganizer,
  listCompetitionOrganizers,
  revokeCompetitionOrganizer,
} from "@/lib/organizer/portal-client";

import { BackupLeadNotice } from "./backup-lead-notice";
import { OrganizerMembersView, type MembersApi, type MembersData } from "./organizer-members-view";

function needsBackupLead({ canManage, members }: MembersData): boolean {
  return canManage === true && members.filter(({ role }) => role === "LEAD").length === 1;
}

export function CompetitionOrganizersView({
  competitionId,
  title,
  isUnitApproved,
  currentUserId,
}: {
  readonly competitionId: string;
  readonly title: string;
  readonly isUnitApproved: boolean;
  readonly currentUserId: string;
}) {
  const api = useMemo<MembersApi>(
    () => ({
      load: () => listCompetitionOrganizers(competitionId),
      invite: (input) => inviteCompetitionOrganizer(competitionId, input),
      changeRole: (userId, role) => assignCompetitionOrganizer(competitionId, userId, role),
      revoke: (userId) => revokeCompetitionOrganizer(competitionId, userId),
    }),
    [competitionId],
  );
  return (
    <OrganizerMembersView
      api={api}
      currentUserId={currentUserId}
      unitApproved={isUnitApproved}
      notice={(data) => needsBackupLead(data) && <BackupLeadNotice />}
      copy={{
        documentTitle: "Ban tổ chức cuộc thi · UD_NEXUS",
        backHref: `/organizer/competitions/${competitionId}` as Route,
        backLabel: title,
        heading: "Ban tổ chức cuộc thi",
        intro:
          "Chủ trì cuộc thi có mọi quyền với cuộc thi này. Cộng tác viên không phát hành, lưu trữ cuộc thi hay công bố kết quả được.",
        caption: `Ban tổ chức của ${title}`,
        inviteLocked:
          "Chỉ Chủ trì cuộc thi hoặc Chủ trì đơn vị mời được người vào Ban tổ chức của cuộc thi.",
        roleDescription: {
          LEAD: "Có mọi quyền với cuộc thi, gồm phát hành, công bố kết quả và quản lý Ban tổ chức.",
          COLLABORATOR:
            "Chuẩn bị và theo dõi cuộc thi, không phát hành, lưu trữ hay công bố kết quả.",
        },
        roleConsequence: {
          LEAD: "Chủ trì cuộc thi được phát hành, lưu trữ, công bố kết quả và quản lý Ban tổ chức của cuộc thi.",
          COLLABORATOR:
            "Cộng tác viên không còn phát hành, lưu trữ, công bố kết quả hay quản lý Ban tổ chức của cuộc thi.",
        },
        revokeConsequence:
          "Người này mất quyền với cuộc thi ngay lập tức. Các cuộc thi khác họ phụ trách không đổi.",
      }}
    />
  );
}
