import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { CompetitionDetailView } from "@/components/competitions/competition-detail-view";
import { competitionSlugParamsSchema } from "@/lib/competitions/endpoints";
import { getShellContext } from "@/lib/shell/current";

export const metadata: Metadata = {
  title: "Chi tiết cuộc thi · UD_NEXUS",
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
  const initialAuthenticated =
    context !== null ? !context.viewer.suspended : null;

  return (
    <CompetitionDetailView
      slug={parsed.data.slug}
      initialAuthenticated={initialAuthenticated}
    />
  );
}
