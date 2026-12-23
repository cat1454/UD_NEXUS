import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";

import { CompetitionAdminWorkspace } from "@/components/organizer/competition-admin-workspace";
import { getPrisma } from "@/lib/db";
import { findViewerCompetition } from "@/lib/organizer/viewer-competition";
import { getShellContext } from "@/lib/shell/current";

export const metadata: Metadata = { title: "Quản trị cuộc thi" };

export default async function OrganizerCompetitionPage({
  params,
}: {
  readonly params: Promise<{ readonly competitionId: string }>;
}) {
  const shell = await getShellContext();
  if (shell === null || shell.viewer.suspended || !shell.viewer.organizer) notFound();
  const { competitionId } = await params;
  if (!z.uuid().safeParse(competitionId).success) notFound();
  const viewed = await findViewerCompetition(getPrisma(), shell.userId, competitionId);
  const canLead = viewed?.role === "LEAD";
  return (
    <CompetitionAdminWorkspace
      key={competitionId}
      competitionId={competitionId}
      canLead={canLead}
      needsBackupLead={canLead && viewed.leadCount === 1}
    />
  );
}
