import { decideAccess } from "@ud-nexus/core";
import { findAccessGrants } from "@ud-nexus/db";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";

import { CompetitionMetrics } from "@/components/statistics/competition-metrics";
import { actionStyles } from "@/components/ui/action-styles";
import { getPrisma } from "@/lib/db";
import { getShellContext } from "@/lib/shell/current";

export const metadata: Metadata = { title: "Chỉ số cuộc thi" };

export default async function CompetitionStatsPage({
  params,
}: {
  readonly params: Promise<{ readonly competitionId: string }>;
}) {
  const [shell, { competitionId }] = await Promise.all([getShellContext(), params]);
  if (shell === null || shell.viewer.suspended || !shell.viewer.organizer) notFound();
  if (!z.uuid().safeParse(competitionId).success) notFound();
  const prisma = getPrisma();
  const grants = await findAccessGrants(prisma, shell.userId);
  const competition = await prisma.competition.findUnique({
    where: { id: competitionId },
    select: { id: true, title: true, organizerUnitId: true },
  });
  if (competition === null) notFound();
  const decision = decideAccess(
    { userId: shell.userId, systemRole: shell.viewer.system, grants },
    { scope: "competitionOrganizer", competition, roles: ["LEAD", "COLLABORATOR"] },
  );
  if (decision !== "ALLOW") notFound();
  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-2">
          <h1 className="text-2xl font-semibold text-text">Chỉ số cuộc thi</h1>
          <p className="break-words text-muted">{competition.title}</p>
        </div>
        <Link
          href={`/organizer/competitions/${competitionId}`}
          prefetch={false}
          className={actionStyles("secondary")}
        >
          Về trang quản trị
        </Link>
      </header>
      <CompetitionMetrics competitionId={competitionId} />
    </div>
  );
}
