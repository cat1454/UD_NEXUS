import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ResearchListView } from "@/components/research/research-list-view";
import { getShellContext } from "@/lib/shell/current";

export const metadata: Metadata = { title: "Nghiên cứu khoa học" };

export default async function ResearchPage() {
  const context = await getShellContext();
  if (context === null || context.viewer.suspended) notFound();
  return <ResearchListView isStudent={context.viewer.system === "STUDENT"} />;
}
