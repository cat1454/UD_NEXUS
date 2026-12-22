import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { TeamMentoringView } from "@/components/mentor/team-mentoring-view";
import { getShellContext } from "@/lib/shell/current";
import { isUuidString } from "@/lib/teams/view-models";

export const metadata: Metadata = {
  title: "Lịch cố vấn và góp ý",
  robots: { index: false, follow: false },
};

// SC-11 (T-094). Quyền xem theo đội do API-22/42/44/160 quyết định; người ngoài đội nhận 404 chung.
export default async function TeamMentoringPage({
  params,
}: {
  readonly params: Promise<{ readonly teamId: string }>;
}) {
  const [context, { teamId }] = await Promise.all([getShellContext(), params]);
  if (context === null || context.viewer.suspended || !isUuidString(teamId)) notFound();
  return <TeamMentoringView key={teamId} teamId={teamId} />;
}
