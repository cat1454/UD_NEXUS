import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { CompetitionDetailView } from "@/components/competitions/competition-detail-view";
import { competitionSlugParamsSchema } from "@/lib/competitions/endpoints";
import {
  describePublicCompetition,
  loadPublicCompetitionSummary,
} from "@/lib/competitions/public-summary";
import { getPrisma } from "@/lib/db";
import { publicPageMetadata } from "@/lib/seo";
import { getShellContext } from "@/lib/shell/current";
import { loadMyActiveTeams } from "@/lib/teams/server-data";

interface CompetitionDetailPageProps {
  readonly params: Promise<{ readonly slug: string }>;
}

/** Tên và mô tả riêng của cuộc thi đã công bố; bản nháp và địa chỉ sai chỉ có tên chung. */
export async function generateMetadata({ params }: CompetitionDetailPageProps): Promise<Metadata> {
  const parsed = competitionSlugParamsSchema.safeParse(await params);
  const competition = parsed.success
    ? await loadPublicCompetitionSummary(getPrisma(), parsed.data.slug)
    : null;
  if (competition === null) return { title: "Chi tiết cuộc thi" };
  return publicPageMetadata({
    path: `/competitions/${competition.slug}`,
    title: competition.title,
    description: describePublicCompetition(competition),
  });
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
