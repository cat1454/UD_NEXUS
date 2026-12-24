import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { LecturerLinkView } from "@/components/lecturer/lecturer-link-view";
import { LECTURER_HOME_PATH } from "@/components/login/login-logic";
import { defaultHomePath } from "@/components/shell/navigation";
import { getPrisma } from "@/lib/db";
import { loadLecturerLinkState } from "@/lib/lecturer/link-state";
import { getShellContext } from "@/lib/shell/current";

export const metadata: Metadata = { title: "Liên kết email cán bộ" };

export default async function LecturerLinkPage() {
  const context = await getShellContext();
  if (context === null) redirect("/login?returnTo=%2Flecturer%2Flink");
  if (context.viewer.suspended) notFound();
  if (context.viewer.advisor) redirect(LECTURER_HOME_PATH);
  if (context.viewer.system !== "STUDENT") redirect(defaultHomePath(context.viewer));
  return <LecturerLinkView state={await loadLecturerLinkState(getPrisma(), context.userId)} />;
}
