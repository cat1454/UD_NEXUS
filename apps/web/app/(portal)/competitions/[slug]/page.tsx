import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { CompetitionDetailView } from "@/components/competitions/competition-detail-view";
import { competitionSlugParamsSchema } from "@/lib/competitions/endpoints";
import { getShellContext } from "@/lib/shell/current";
import { loadMyActiveTeams } from "@/lib/teams/server-data";

export const metadata: Metadata = {
  title: "Chi tiết cuộc thi",
};

interface CompetitionDetailPageProps {
  readonly params: Promise<{ readonly slug: string }>;
}

export default async function CompetitionDetailPage({ params }: CompetitionDetailPageProps) {
  const { slug: rawSlug } = await params;
  const parsed = competitionSlugParamsSchema.safeParse({ slug: rawSlug });
  if (!parsed.success) {
    notFound();
  }

  const context = await getShellContext();
  const initialViewerState =
    context === null
      ? null
      : context.viewer.suspended
        ? "suspended"
        : context.viewer.system === "STUDENT"
          ? "eligible-student"
          : "ineligible-role";

  const teams =
    context !== null && initialViewerState === "eligible-student"
      ? await loadMyActiveTeams(context.userId)
      : [];

  return (
    <CompetitionDetailView
      slug={parsed.data.slug}
      initialViewerState={initialViewerState}
      joinedCompetitionIds={teams.map((team) => team.competition.id)}
    />
  );
}
