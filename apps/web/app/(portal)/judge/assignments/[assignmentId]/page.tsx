import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";

import { JudgeScoreWorkspace } from "@/components/judging/judge-score-workspace";
import { getShellContext } from "@/lib/shell/current";

export const metadata: Metadata = { title: "Chấm điểm bài dự thi" };

export default async function JudgeAssignmentPage({
  params,
}: {
  readonly params: Promise<{ readonly assignmentId: string }>;
}) {
  const shell = await getShellContext();
  if (shell === null || shell.viewer.suspended || !shell.viewer.judge) notFound();

  const { assignmentId } = await params;
  if (!z.uuid().safeParse(assignmentId).success) notFound();

  return <JudgeScoreWorkspace assignmentId={assignmentId} />;
}
