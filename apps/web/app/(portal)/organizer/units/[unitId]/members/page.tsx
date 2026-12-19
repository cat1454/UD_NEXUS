import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { UnitMembersView } from "@/components/organizer/unit-members-view";
import { getShellContext } from "@/lib/shell/current";

export const metadata: Metadata = {
  title: "Thành viên Ban Tổ Chức",
};

export default async function OrganizerUnitMembersPage({
  params,
}: {
  params: Promise<{ unitId: string }>;
}) {
  const context = await getShellContext();
  if (context === null || context.viewer.suspended || !context.viewer.organizer) notFound();
  const { unitId } = await params;
  return <UnitMembersView unitId={unitId} />;
}
