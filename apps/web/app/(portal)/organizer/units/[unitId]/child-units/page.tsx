import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";

import { ChildUnitsView } from "@/components/organizer/child-units-view";
import { getPrisma } from "@/lib/db";
import { getShellContext } from "@/lib/shell/current";

export const metadata: Metadata = {
  title: "Đơn vị trực thuộc",
};

export default async function OrganizerChildUnitsPage({
  params,
}: {
  params: Promise<{ unitId: string }>;
}) {
  const context = await getShellContext();
  if (context === null || context.viewer.suspended || !context.viewer.organizer) notFound();
  const { unitId } = await params;
  if (!z.uuid().safeParse(unitId).success) notFound();
  const membership = await getPrisma().organizerMember.findFirst({
    where: {
      organizerUnitId: unitId,
      userId: context.userId,
      role: "LEAD",
      revokedAt: null,
      organizerUnit: { status: "APPROVED" },
    },
    select: { userId: true },
  });
  if (membership === null) notFound();
  return <ChildUnitsView key={unitId} unitId={unitId} />;
}
