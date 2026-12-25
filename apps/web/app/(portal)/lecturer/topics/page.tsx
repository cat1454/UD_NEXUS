import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { LecturerTopicsView } from "@/components/lecturer/lecturer-topics-view";
import { getShellContext } from "@/lib/shell/current";

export const metadata: Metadata = { title: "Đề tài gợi ý" };

export default async function LecturerTopicsPage() {
  const context = await getShellContext();
  if (context === null || !context.viewer.advisor) notFound();
  return <LecturerTopicsView />;
}
