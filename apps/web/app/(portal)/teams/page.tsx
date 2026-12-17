import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { TeamHubView } from "@/components/teams/team-hub-view";
import { getShellContext } from "@/lib/shell/current";
import { loadMyActiveTeams, loadStudentIdentityState } from "@/lib/teams/server-data";

export const metadata: Metadata = {
  title: "Đội của tôi · UD_NEXUS",
};

export default async function TeamsHubPage() {
  const context = await getShellContext();
  if (context === null || context.viewer.suspended || context.viewer.system !== "STUDENT") {
    notFound();
  }

  const [identity, teams] = await Promise.all([
    loadStudentIdentityState(context.userId),
    loadMyActiveTeams(context.userId),
  ]);
  if (identity === null) {
    notFound();
  }

  return <TeamHubView initialIdentity={identity} initialTeams={teams} />;
}
