import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ResearchProjectView } from "@/components/research/research-project-view";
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
  return <ResearchProjectView key={id} projectId={id} />;
}
