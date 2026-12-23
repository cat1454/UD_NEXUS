import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { CompetitionOrganizersView } from "@/components/organizer/competition-organizers-view";
import { getPrisma } from "@/lib/db";
import { findViewerCompetition } from "@/lib/organizer/viewer-competition";
import { getShellContext } from "@/lib/shell/current";
import { isUuidString } from "@/lib/teams/view-models";

export const metadata: Metadata = { title: "Ban tổ chức cuộc thi" };

export default async function CompetitionOrganizersPage({
  params,
}: {
  readonly params: Promise<{ readonly competitionId: string }>;
}) {
  const [context, { competitionId }] = await Promise.all([getShellContext(), params]);
  if (context === null || context.viewer.suspended || !context.viewer.organizer) notFound();
  if (!isUuidString(competitionId)) notFound();
  const viewed = await findViewerCompetition(getPrisma(), context.userId, competitionId);
  if (viewed === null) notFound();
  return (
    <CompetitionOrganizersView
      key={competitionId}
      competitionId={competitionId}
      title={viewed.title}
      isUnitApproved={viewed.isUnitApproved}
      currentUserId={context.userId}
    />
  );
}
