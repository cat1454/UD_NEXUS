import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { GET as getCompetitionDetail } from "@/app/api/v1/competitions/[slug]/route";
import { CompetitionDetailView } from "@/components/competitions/competition-detail-view";
import { parseCompetitionDetail } from "@/components/competitions/detail-view-models";
import { competitionSlugParamsSchema } from "@/lib/competitions/endpoints";
import {
  describePublicCompetition,
  loadPublicCompetitionSummary,
} from "@/lib/competitions/public-summary";
import { getPrisma } from "@/lib/db";
import { publicPageMetadata } from "@/lib/seo";
import { hasSessionCookie, readInitialJson } from "@/lib/portal/initial-data";
import { getShellContext } from "@/lib/shell/current";
import { countOpenRecruitmentsForCompetition, loadMyActiveTeams } from "@/lib/teams/server-data";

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

  const shouldCountRecruitments = competition !== null && competition.status === "PUBLISHED";
  const [teams, openRecruitingCount] = await Promise.all([
    context !== null && initialViewerState === "eligible-student"
      ? loadMyActiveTeams(context.userId)
      : Promise.resolve([]),
    shouldCountRecruitments
      ? countOpenRecruitmentsForCompetition(competition.id)
      : Promise.resolve(undefined),
  ]);

  return (
    <CompetitionDetailView
      slug={parsed.data.slug}
      initialViewerState={initialViewerState}
      joinedCompetitionIds={teams.map((team) => team.competition.id)}
      initialOpenRecruitingCount={openRecruitingCount}
      {...(competition === null
        ? {}
        : { initialCompetition: competition, referenceNowMs: new Date().getTime() })}
    />
  );
}
