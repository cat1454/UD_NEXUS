import type { Metadata } from "next";
import { notFound } from "next/navigation";

import {
  MentorSlotsView,
  type MentorCompetitionOption,
} from "@/components/mentor/mentor-slots-view";
import { getPrisma } from "@/lib/db";
import { getShellContext } from "@/lib/shell/current";

export const metadata: Metadata = {
  title: "Khung giờ cố vấn",
};

export default async function MentorSlotsPage() {
  const context = await getShellContext();
  if (context === null || context.viewer.suspended || !context.viewer.mentor) {
    notFound();
  }

  const prisma = getPrisma();
  const invitations = await prisma.invitation.findMany({
    where: {
      kind: "MENTOR",
      status: "ACCEPTED",
      revokedAt: null,
      acceptedById: context.userId,
      competitionId: { not: null },
    },
    select: {
      competition: {
        select: {
          id: true,
          title: true,
          rounds: {
            where: { mentoringEnabled: true, status: { not: "DONE" } },
            orderBy: { seq: "asc" },
            select: { id: true, name: true },
          },
        },
      },
    },
  });

  const seen = new Set<string>();
  const competitions: MentorCompetitionOption[] = [];
  for (const inv of invitations) {
    if (!inv.competition || seen.has(inv.competition.id)) continue;
    seen.add(inv.competition.id);
    competitions.push(inv.competition);
  }

  return <MentorSlotsView competitions={competitions} />;
}
