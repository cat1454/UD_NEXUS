import type { ReactNode } from "react";
import { JudgeCoiReminderBanner } from "@/components/judging/judge-coi-reminder-banner";
import { getPrisma } from "@/lib/db";
import { getShellContext } from "@/lib/shell/current";

export default async function JudgeLayout({ children }: { readonly children: ReactNode }) {
  const shell = await getShellContext();
  const pending =
    shell && !shell.viewer.suspended && shell.viewer.judge
      ? await getPrisma().invitation.findMany({
          where: {
            kind: "JUDGE",
            status: "ACCEPTED",
            acceptedById: shell.userId,
            coiDeclaredAt: null,
            competitionId: { not: null },
          },
          select: { competitionId: true, competition: { select: { title: true } } },
          orderBy: { acceptedAt: "desc" },
        })
      : [];
  const competitions = pending
    .filter((item): item is typeof item & { competitionId: string } => item.competitionId !== null)
    .map((item) => ({ id: item.competitionId, title: item.competition?.title ?? "Cuộc thi" }));
  return (
    <>
      <JudgeCoiReminderBanner competitions={competitions} />
      {children}
    </>
  );
}
