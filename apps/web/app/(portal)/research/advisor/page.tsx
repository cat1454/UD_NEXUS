import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ResearchQueueView } from "@/components/research/research-queue-view";
import { getShellContext } from "@/lib/shell/current";

export const metadata: Metadata = { title: "Đề tài hướng dẫn" };

export default async function ResearchAdvisorPage() {
  const context = await getShellContext();
  if (context === null || !context.viewer.advisor) notFound();
  return <ResearchQueueView role="ADVISOR" />;
}
