import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { CompetitionTeamsWorkspaceTabs } from "@/components/organizer/competition-teams-workspace-tabs";
import { isValidUuid } from "@/components/organizer/student-verification-model";
import { managedCompetitionsWhere } from "@/lib/access/managed-competitions";
import { getPrisma } from "@/lib/db";
import { getShellContext } from "@/lib/shell/current";

export const metadata: Metadata = {
  title: "Xác minh sinh viên | Ban tổ chức",
};

interface OrganizerCompetitionTeamsPageProps {
  readonly params: Promise<{ readonly competitionId: string }>;
}

export default async function OrganizerCompetitionTeamsPage({
  params,
}: OrganizerCompetitionTeamsPageProps) {
  const [context, resolvedParams] = await Promise.all([getShellContext(), params]);
  if (context === null || context.viewer.suspended || !context.viewer.organizer) {
    notFound();
  }

  const competitionId = resolvedParams.competitionId;
  if (!isValidUuid(competitionId)) {
    notFound();
  }

  const prisma = getPrisma();
  const competition = await prisma.competition.findFirst({
    where: {
      id: competitionId,
      ...managedCompetitionsWhere(context.userId),
    },
    select: {
      id: true,
      title: true,
      status: true,
      organizerUnit: {
        select: {
          name: true,
        },
      },
    },
  });

  if (competition === null) {
    notFound();
  }

  return (
    <CompetitionTeamsWorkspaceTabs
      competitionId={competition.id}
      competitionTitle={competition.title}
      competitionStatus={competition.status}
      organizerUnitName={competition.organizerUnit.name}
    />
  );
}
