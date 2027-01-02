import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ResearchQueueView } from "@/components/research/research-queue-view";
import { getPrisma } from "@/lib/db";
import { advisorFullText, loadAdvisorSlots } from "@/lib/research/advisor-slots";
import { defaultResearchDeps } from "@/lib/research/deps";
import { getShellContext } from "@/lib/shell/current";

export const metadata: Metadata = { title: "Đề tài hướng dẫn" };

export default async function ResearchAdvisorPage() {
  const context = await getShellContext();
  if (context === null || !context.viewer.advisor) notFound();
  const slots = await loadAdvisorSlots(
    getPrisma(),
    context.userId,
    defaultResearchDeps.advisorMaxProjects,
  );
  return <ResearchQueueView role="ADVISOR" notice={advisorFullText(slots)} />;
}
