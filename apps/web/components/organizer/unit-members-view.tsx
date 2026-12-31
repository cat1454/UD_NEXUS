"use client";
// Trang Thành viên của một đơn vị (/organizer/units/[unitId]/members, SC-22).
import { useMemo } from "react";

import {
  inviteOrganizerMember,
  listOrganizerMembers,
  revokeOrganizerMember,
  updateOrganizerMemberRole,
} from "@/lib/organizer/portal-client";
import type { OrganizerMemberRole } from "@/lib/organizer/portal-schemas";

import { OrganizerMembersView, type MembersApi } from "./organizer-members-view";

export interface UnitMembersUnitInfo {
  readonly name: string;
  readonly status: string;
  /** Vai trò của chính người đang xem trong đơn vị. */
  readonly viewerRole: OrganizerMemberRole;
}

export function UnitMembersView({
  unitId,
  unit,
  currentUserId,
}: {
  readonly unitId: string;
  /** Thông tin đơn vị do trang máy chủ đọc sẵn; thiếu thì trang vẫn chạy với tiêu đề chung. */
  readonly unit?: UnitMembersUnitInfo;
  readonly currentUserId?: string;
}) {
  const api = useMemo<MembersApi>(
    () => ({
      load: () => listOrganizerMembers(unitId),
      invite: (input) => inviteOrganizerMember(unitId, input),
      changeRole: (userId, role) => updateOrganizerMemberRole(unitId, userId, role),
      revoke: (userId) => revokeOrganizerMember(unitId, userId),
    }),
    [unitId],
  );
  return (
    <OrganizerMembersView
      api={api}
      currentUserId={currentUserId}
      viewerRole={unit?.viewerRole}
      unitApproved={unit === undefined || unit.status === "APPROVED"}
      copy={{
        documentTitle: "Thành viên Ban tổ chức · UD_NEXUS",
        backHref: "/organizer/units/new",
        backLabel: "Đơn vị tổ chức",
        heading: unit ? `Thành viên · ${unit.name}` : "Thành viên Ban tổ chức",
        intro: "Chủ trì đơn vị mời thêm người, đổi vai trò hoặc thu hồi quyền thành viên.",
        caption: `Thành viên của ${unit?.name ?? "đơn vị"}`,
        inviteLocked: "Chỉ Chủ trì đơn vị mời được thành viên mới.",
        roleDescription: {
          LEAD: "Tạo cuộc thi, mời thêm người, đổi vai trò và thu hồi quyền thành viên.",
          COLLABORATOR: "Tham gia vận hành, không tạo cuộc thi hay quản lý thành viên.",
        },
        roleConsequence: {
          LEAD: "Chủ trì đơn vị mời được thành viên mới, đổi vai trò và thu hồi quyền của người khác.",
          COLLABORATOR:
            "Cộng tác viên không còn mời, đổi vai trò hay thu hồi quyền thành viên khác.",
        },
        revokeConsequence: "Người này mất quyền Ban tổ chức của đơn vị ngay lập tức.",
      }}
    />
  );
}
