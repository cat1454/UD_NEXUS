import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";

import { CompetitionAdminWorkspace } from "@/components/organizer/competition-admin-workspace";
import { getShellContext } from "@/lib/shell/current";

export const metadata: Metadata = { title: "Quản trị cuộc thi" };

export default async function OrganizerCompetitionPage({
  params,
}: {
  readonly params: Promise<{ readonly competitionId: string }>;
}) {
  const shell = await getShellContext();
  if (shell === null || shell.viewer.suspended || !shell.viewer.organizer) notFound();
  const { competitionId } = await params;
  if (!z.uuid().safeParse(competitionId).success) notFound();
  return <CompetitionAdminWorkspace key={competitionId} competitionId={competitionId} />;
}
