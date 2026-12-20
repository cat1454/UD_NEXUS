import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { JudgeCouncilWorkspace } from "@/components/judges/judge-council-workspace";
import { getShellContext } from "@/lib/shell/current";
import { isUuidString } from "@/lib/teams/view-models";

export const metadata: Metadata = {
  title: "Hội đồng chấm",
  robots: { index: false, follow: false },
};

interface OrganizerJudgesPageProps {
  readonly params: Promise<{ readonly competitionId: string }>;
}

export default async function OrganizerJudgesPage({ params }: OrganizerJudgesPageProps) {
  const [context, resolvedParams] = await Promise.all([getShellContext(), params]);
  if (context === null || context.viewer.suspended || !context.viewer.organizer) {
    notFound();
  }
  if (!isUuidString(resolvedParams.competitionId)) {
    notFound();
  }

  return (
    <JudgeCouncilWorkspace
      key={resolvedParams.competitionId}
      competitionId={resolvedParams.competitionId}
      serverNowIso={new Date().toISOString()}
    />
  );
}
