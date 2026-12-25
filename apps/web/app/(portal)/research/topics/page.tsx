import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { ResearchTopicsView } from "@/components/research/research-topics-view";
import { getShellContext } from "@/lib/shell/current";

export const metadata: Metadata = { title: "Đề tài giảng viên gợi ý" };

export default async function ResearchTopicsPage() {
  const context = await getShellContext();
  if (context === null || context.viewer.suspended) notFound();
  if (context.viewer.advisor) redirect("/lecturer/topics");
  if (context.viewer.system !== "STUDENT") notFound();
  return <ResearchTopicsView />;
}
