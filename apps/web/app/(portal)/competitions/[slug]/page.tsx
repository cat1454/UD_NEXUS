import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { GET as getCompetitionDetail } from "@/app/api/v1/competitions/[slug]/route";
import { CompetitionDetailView } from "@/components/competitions/competition-detail-view";
import { parseCompetitionDetail } from "@/components/competitions/detail-view-models";
import { competitionSlugParamsSchema } from "@/lib/competitions/endpoints";
import { hasSessionCookie, readInitialJson } from "@/lib/portal/initial-data";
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

  const [context, detailBody, mayBeSignedIn] = await Promise.all([
    getShellContext(),
    readInitialJson(
      getCompetitionDetail,
      `/api/v1/competitions/${encodeURIComponent(parsed.data.slug)}`,
      parsed.data,
    ),
    hasSessionCookie(),
  ]);
  const competition = parseCompetitionDetail(detailBody);
  // Không có cookie phiên thì chắc chắn là khách, khỏi hỏi API-04 rồi nhận 401. Có cookie mà phiên đã
  // hết hạn thì để màn hình tự hỏi lại.
  const initialViewerState =
    context === null
      ? mayBeSignedIn
        ? null
        : "guest"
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
      {...(competition === null
        ? {}
        : { initialCompetition: competition, referenceNowMs: new Date().getTime() })}
    />
  );
}
