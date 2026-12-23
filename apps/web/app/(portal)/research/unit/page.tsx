import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ResearchQueueView } from "@/components/research/research-queue-view";
import { getShellContext } from "@/lib/shell/current";

export const metadata: Metadata = { title: "Xét duyệt đề tài" };

export default async function ResearchUnitPage() {
  const context = await getShellContext();
  if (context === null || !context.viewer.researchUnit) notFound();
  return <ResearchQueueView role="UNIT_OFFICER" />;
}
