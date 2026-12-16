import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { CreateTeamView } from "@/components/teams/create-team-view";
import { getShellContext } from "@/lib/shell/current";
import { loadMyActiveTeams, loadStudentIdentityState } from "@/lib/teams/server-data";
import { isUuidString } from "@/lib/teams/view-models";

export const metadata: Metadata = {
  title: "Tạo đội thi mới · UD_NEXUS",
};

interface CreateTeamPageProps {
  readonly searchParams: Promise<{ readonly competitionId?: string | string[] }>;
}

export default async function CreateTeamPage({ searchParams }: CreateTeamPageProps) {
  const context = await getShellContext();
  if (context === null || context.viewer.suspended || context.viewer.system !== "STUDENT") {
    notFound();
  }

  const [identity, teams, resolvedSearch] = await Promise.all([
    loadStudentIdentityState(context.userId),
    loadMyActiveTeams(context.userId),
    searchParams,
  ]);
  if (identity === null) {
    notFound();
  }

  const rawCompetitionId = Array.isArray(resolvedSearch.competitionId)
    ? resolvedSearch.competitionId[0]
    : resolvedSearch.competitionId;
  const initialCompetitionId =
    typeof rawCompetitionId === "string" && isUuidString(rawCompetitionId) ? rawCompetitionId : "";

  return (
    <CreateTeamView
      initialIdentity={identity}
      existingTeamCompetitionIds={teams.map((team) => team.competition.id)}
      initialCompetitionId={initialCompetitionId}
    />
  );
}
