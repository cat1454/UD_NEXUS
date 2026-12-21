import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { UnitMembersView } from "@/components/organizer/unit-members-view";
import { getPrisma } from "@/lib/db";
import { getShellContext } from "@/lib/shell/current";

export const metadata: Metadata = {
  title: "Thành viên Ban tổ chức",
};

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function OrganizerUnitMembersPage({
  params,
}: {
  params: Promise<{ unitId: string }>;
}) {
  const context = await getShellContext();
  if (context === null || context.viewer.suspended || !context.viewer.organizer) notFound();
  const { unitId } = await params;

  // Tên đơn vị, trạng thái và vai trò của chính người xem để trang nói rõ đang quản lý đơn vị nào và
  // chỉ hiện thao tác người đó được làm. Chỉ đọc đơn vị mà người xem đang là thành viên.
  const unit = UUID_PATTERN.test(unitId)
    ? await getPrisma().organizerUnit.findFirst({
        where: { id: unitId, members: { some: { userId: context.userId, revokedAt: null } } },
        select: {
          name: true,
          status: true,
          members: {
            where: { userId: context.userId, revokedAt: null },
            select: { role: true },
          },
        },
      })
    : null;

  return (
    <UnitMembersView
      unitId={unitId}
      currentUserId={context.userId}
      unit={
        unit === null
          ? undefined
          : {
              name: unit.name,
              status: unit.status,
              viewerRole: unit.members[0]?.role === "LEAD" ? "LEAD" : "COLLABORATOR",
            }
      }
    />
  );
}
