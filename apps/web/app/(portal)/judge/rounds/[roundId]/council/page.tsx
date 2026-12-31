import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";

import { CouncilPanel } from "@/components/results/council-panel";
import { getPrisma } from "@/lib/db";
import { formatRoundLabel } from "@/lib/rounds/round-label";
import { getShellContext } from "@/lib/shell/current";

export const metadata: Metadata = { title: "Xét duyệt kết quả vòng" };

/** Tên cuộc thi và vòng; chỉ trả cho Trưởng BGK của vòng, người khác để API tự báo không có quyền. */
async function loadContext(roundId: string) {
  const shell = await getShellContext();
  if (!shell) return undefined;
  const round = await getPrisma().round.findFirst({
    where: { id: roundId, chairId: shell.userId },
    select: { seq: true, name: true, competition: { select: { title: true } } },
  });
  if (!round) return undefined;
  return {
    competitionTitle: round.competition.title,
    roundLabel: formatRoundLabel(round.seq, round.name),
  };
}

export default async function ReviewPage({ params }: { params: Promise<{ roundId: string }> }) {
  const { roundId } = await params;
  if (!z.uuid().safeParse(roundId).success) notFound();
  return <CouncilPanel roundId={roundId} review context={await loadContext(roundId)} />;
}
