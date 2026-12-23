import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { RecruitingTeams, RecruitmentVersusDropNote } from "@/components/teams/recruiting-teams";
import { getShellContext } from "@/lib/shell/current";
import { loadMyActiveTeams } from "@/lib/teams/server-data";

export const metadata: Metadata = {
  title: "Đội đang tuyển thành viên",
};

export default async function RecruitingTeamsPage() {
  const context = await getShellContext();
  if (context === null || context.viewer.suspended || context.viewer.system !== "STUDENT") {
    notFound();
  }

  const teams = await loadMyActiveTeams(context.userId);

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-2 border-b border-border pb-5">
        <h1 className="text-2xl font-semibold tracking-tight text-text sm:text-3xl">
          Đội đang tuyển thành viên
        </h1>
        <RecruitmentVersusDropNote />
      </header>
      <RecruitingTeams joinedCompetitionIds={teams.map((team) => team.competition.id)} />
    </div>
  );
}
