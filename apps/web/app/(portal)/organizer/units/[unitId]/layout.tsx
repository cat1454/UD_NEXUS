import type { ReactNode } from "react";

import { UnitSpaceBar } from "@/components/organizer/unit-space-bar";
import { getPrisma } from "@/lib/db";
import { getShellContext } from "@/lib/shell/current";

/** Trang con tự kiểm quyền; layout chỉ hiện thanh đơn vị khi người xem thật sự thuộc đơn vị đó. */
export default async function OrganizerUnitLayout({
  children,
  params,
}: {
  readonly children: ReactNode;
  readonly params: Promise<{ unitId: string }>;
}) {
  const [context, { unitId }] = await Promise.all([getShellContext(), params]);
  if (context === null || context.viewer.suspended) return children;
  const memberships = await getPrisma().organizerMember.findMany({
    where: { userId: context.userId, revokedAt: null, organizerUnit: { status: "APPROVED" } },
    select: { role: true, organizerUnit: { select: { id: true, name: true, unitType: true } } },
    orderBy: { organizerUnit: { name: "asc" } },
  });
  const spaces = memberships.map(({ role, organizerUnit }) => ({ ...organizerUnit, role }));
  const current = spaces.find(({ id }) => id === unitId);
  return (
    <>
      {current && <UnitSpaceBar current={current} spaces={spaces} />}
      {children}
    </>
  );
}
