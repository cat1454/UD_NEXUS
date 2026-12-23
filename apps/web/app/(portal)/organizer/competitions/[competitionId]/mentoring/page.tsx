import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { MentorConfigWorkspace } from "@/components/mentor/mentor-config-workspace";
import { getShellContext } from "@/lib/shell/current";
import { isUuidString } from "@/lib/teams/view-models";

export const metadata: Metadata = {
  title: "Cố vấn chuyên môn",
  robots: { index: false, follow: false },
};

interface OrganizerMentoringPageProps {
  readonly params: Promise<{ readonly competitionId: string }>;
}

export default async function OrganizerMentoringPage({ params }: OrganizerMentoringPageProps) {
  const [context, resolvedParams] = await Promise.all([getShellContext(), params]);
  if (context === null || context.viewer.suspended || !context.viewer.organizer) {
    notFound();
  }
  if (!isUuidString(resolvedParams.competitionId)) {
    notFound();
  }

  return (
    <MentorConfigWorkspace
      key={resolvedParams.competitionId}
      competitionId={resolvedParams.competitionId}
    />
  );
}
