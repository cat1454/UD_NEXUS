import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ResearchProjectView } from "@/components/research/research-project-view";
import { getPrisma } from "@/lib/db";
import { advisorFullText, loadAdvisorSlots } from "@/lib/research/advisor-slots";
import { defaultResearchDeps } from "@/lib/research/deps";
import { canReadProject } from "@/lib/research/page-access";
import { getShellContext } from "@/lib/shell/current";

export const metadata: Metadata = { title: "Hồ sơ đề tài" };

export default async function ResearchProjectPage({
  params,
}: {
  readonly params: Promise<{ readonly id: string }>;
}) {
  const [context, { id }] = await Promise.all([getShellContext(), params]);
  if (context === null || context.viewer.suspended) notFound();
  if (!(await canReadProject(context.userId, id))) notFound();
  const fullText = context.viewer.advisor
    ? advisorFullText(
        await loadAdvisorSlots(getPrisma(), context.userId, defaultResearchDeps.advisorMaxProjects),
      )
    : null;
  return <ResearchProjectView key={id} projectId={id} advisorFullText={fullText} />;
}
