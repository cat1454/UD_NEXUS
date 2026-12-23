import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { NewResearchView } from "@/components/research/new-research-view";
import { getShellContext } from "@/lib/shell/current";

export const metadata: Metadata = { title: "Tạo đề tài NCKH" };

export default async function NewResearchPage() {
  const context = await getShellContext();
  if (context === null || context.viewer.suspended || context.viewer.system !== "STUDENT") {
    notFound();
  }
  return <NewResearchView />;
}
