import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { LecturerOverviewView } from "@/components/lecturer/lecturer-overview-view";
import { LECTURER_LINK_PATH } from "@/components/login/login-logic";
import { getPrisma } from "@/lib/db";
import { loadLecturerOverview } from "@/lib/lecturer/overview";
import { defaultResearchDeps } from "@/lib/research/deps";
import { getShellContext } from "@/lib/shell/current";

export const metadata: Metadata = { title: "Khu Giảng viên" };

export default async function LecturerPage() {
  const context = await getShellContext();
  if (context === null) redirect("/login?returnTo=%2Flecturer%2Flink");
  if (context.viewer.suspended) notFound();
  if (context.viewer.system === "STUDENT") redirect(LECTURER_LINK_PATH);
  if (!context.viewer.advisor) notFound();
  const overview = await loadLecturerOverview(getPrisma(), context.userId, {
    advisorMaxProjects: defaultResearchDeps.advisorMaxProjects,
    now: new Date(),
  });
  return <LecturerOverviewView viewer={context.viewer} overview={overview} />;
}
