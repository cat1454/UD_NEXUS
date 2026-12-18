import { UnitMembersView } from "@/components/organizer/unit-members-view";

export default async function OrganizerUnitMembersPage({
  params,
}: {
  params: Promise<{ unitId: string }>;
}) {
  const { unitId } = await params;
  return <UnitMembersView unitId={unitId} />;
}
