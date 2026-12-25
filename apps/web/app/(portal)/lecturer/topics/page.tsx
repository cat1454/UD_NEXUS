import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { LecturerTopicsView } from "@/components/lecturer/lecturer-topics-view";
import { getPrisma } from "@/lib/db";
import { loadAdvisorSlots } from "@/lib/research/advisor-slots";
import { defaultResearchDeps } from "@/lib/research/deps";
import { getShellContext } from "@/lib/shell/current";

export const metadata: Metadata = { title: "Đề tài gợi ý" };

export default async function LecturerTopicsPage() {
  const context = await getShellContext();
  if (context === null || !context.viewer.advisor) notFound();
  const slots = await loadAdvisorSlots(
    getPrisma(),
    context.userId,
    defaultResearchDeps.advisorMaxProjects,
  );
  return <LecturerTopicsView slots={slots} />;
}
