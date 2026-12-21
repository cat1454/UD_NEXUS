import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { JudgeConflictsWorkspace } from "@/components/judging/judge-conflicts-workspace";
import { getPrisma } from "@/lib/db";
import { getShellContext } from "@/lib/shell/current";

export const metadata: Metadata = { title: "Khai báo xung đột lợi ích" };

export default async function JudgeConflictsPage({
  searchParams,
}: {
  readonly searchParams: Promise<{ readonly competitionId?: string | string[] }>;
}) {
  const shell = await getShellContext();
  if (!shell) redirect("/login?returnTo=/judge/conflicts");
  if (shell.viewer.suspended || !shell.viewer.judge) notFound();
  const invitations = await getPrisma().invitation.findMany({
    where: {
      kind: "JUDGE",
      status: "ACCEPTED",
      acceptedById: shell.userId,
      competitionId: { not: null },
    },
    select: {
      competitionId: true,
      acceptedAt: true,
      coiDeclaredAt: true,
      competition: { select: { id: true, title: true, slug: true, status: true } },
    },
    orderBy: { acceptedAt: "desc" },
  });
  const competitions = invitations
    .filter((item) => item.competition)
    .map((item) => ({
      id: item.competition!.id,
      title: item.competition!.title,
      slug: item.competition!.slug,
      status: item.competition!.status,
      coiDeclaredAt: item.coiDeclaredAt?.toISOString() ?? null,
    }))
    .sort((a, b) => Number(a.coiDeclaredAt !== null) - Number(b.coiDeclaredAt !== null));
  const requested = (await searchParams).competitionId;
  const selected =
    typeof requested === "string" &&
    z.uuid().safeParse(requested).success &&
    competitions.some((item) => item.id === requested)
      ? requested
      : (competitions[0]?.id ?? null);
  return <JudgeConflictsWorkspace competitions={competitions} initialCompetitionId={selected} />;
}
