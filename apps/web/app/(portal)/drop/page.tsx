import { notFound } from "next/navigation";
import { z } from "zod";

import { Registration } from "@/components/drop/registration";
import type { DropSessionSummary } from "@/components/drop/registration-model";
import { getPrisma } from "@/lib/db";
import { getShellContext } from "@/lib/shell/current";
import { loadMyActiveTeams } from "@/lib/teams/server-data";

export const metadata = { title: "Phiên ghép đội" };

const uuidSchema = z.uuid();

interface DropPageProps {
  searchParams: Promise<{
    sessionId?: string | string[];
    teamId?: string | string[];
    competitionId?: string | string[];
  }>;
}

function singleParam(value: string | string[] | undefined): string | undefined {
  return typeof value === "string" ? value : undefined;
}

export default async function DropPage({ searchParams }: DropPageProps) {
  const context = await getShellContext();
  if (!context || context.viewer.suspended || context.viewer.system !== "STUDENT") notFound();

  const resolvedParams = await searchParams;
  const sessionIdParam = singleParam(resolvedParams.sessionId);
  const teamIdParam = singleParam(resolvedParams.teamId);
  const competitionIdParam = singleParam(resolvedParams.competitionId);

  const prisma = getPrisma();
  const [teams, competitions, extraSessionRow] = await Promise.all([
    loadMyActiveTeams(context.userId),
    prisma.competition.findMany({
      where: { status: { not: "DRAFT" } },
      select: { id: true, title: true },
    }),
    sessionIdParam && uuidSchema.safeParse(sessionIdParam).success
      ? prisma.dropSession.findFirst({
          where: {
            id: sessionIdParam,
            OR: [{ isTrial: true }, { competition: { status: { not: "DRAFT" } } }],
          },
          select: {
            id: true,
            competitionId: true,
            startsAt: true,
            status: true,
            isTrial: true,
            promptSnapshot: true,
            competition: { select: { title: true } },
            registrations: {
              where: { userId: context.userId },
              select: { id: true, kind: true, filterStatus: true, confirmedAt: true },
            },
          },
        })
      : Promise.resolve(null),
  ]);

  const competitionNames: Record<string, string> = {};
  for (const competition of competitions) {
    competitionNames[competition.id] = competition.title;
  }

  let initialExtraSession: DropSessionSummary | null = null;
  if (extraSessionRow) {
    const mine = extraSessionRow.registrations[0];
    initialExtraSession = {
      sessionId: extraSessionRow.id,
      competitionId: extraSessionRow.competitionId,
      competitionTitle: extraSessionRow.competition.title,
      startsAt: extraSessionRow.startsAt.toISOString(),
      status: extraSessionRow.status,
      isTrial: extraSessionRow.isTrial,
      prompt: extraSessionRow.promptSnapshot,
      myRegistration: mine
        ? {
            registrationId: mine.id,
            kind: mine.kind as "INDIVIDUAL" | "TEAM",
            filterStatus: mine.filterStatus as "ACCEPTED" | "REJECTED",
            confirmedAt: mine.confirmedAt?.toISOString() ?? null,
          }
        : null,
    };
  }

  const eligibleTeams = teams
    .filter(
      (t) =>
        t.myRole === "LEADER" &&
        t.status === "RECRUITING" &&
        t.memberCount < t.competition.maxTeamSize,
    )
    .map((t) => ({
      id: t.teamId,
      name: t.name,
      competitionId: t.competition.id,
      remainingSlots: t.competition.maxTeamSize - t.memberCount,
    }));

  return (
    <Registration
      teams={eligibleTeams}
      competitionNames={competitionNames}
      serverNowIso={new Date().toISOString()}
      initialExtraSession={initialExtraSession}
      initialTeamId={
        teamIdParam && uuidSchema.safeParse(teamIdParam).success ? teamIdParam : undefined
      }
      initialCompetitionId={
        competitionIdParam && uuidSchema.safeParse(competitionIdParam).success
          ? competitionIdParam
          : undefined
      }
    />
  );
}
