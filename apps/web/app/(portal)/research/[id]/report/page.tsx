import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ResearchReportView } from "@/components/research/research-report-view";
import { canReadProject } from "@/lib/research/page-access";
import { getShellContext } from "@/lib/shell/current";

export const metadata: Metadata = { title: "Báo cáo tổng kết" };

export default async function ResearchReportPage({
  params,
}: {
  readonly params: Promise<{ readonly id: string }>;
}) {
  const [context, { id }] = await Promise.all([getShellContext(), params]);
  if (context === null || context.viewer.suspended) notFound();
  if (!(await canReadProject(context.userId, id))) notFound();
  return <ResearchReportView key={id} projectId={id} />;
}
