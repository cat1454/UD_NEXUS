// Màn hình SC-10: Soạn & nộp bài dự thi theo vòng (/teams/[teamId]/submissions/[roundId], U07, U08, T-074).
// Chỉ kiểm tra phiên đăng nhập qua getShellContext (QT10: khách hoặc tài khoản bị khóa trả 404);
// toàn bộ dữ liệu đội & hồ sơ đi qua API chính thức (API-22, API-28, API-167, API-29..API-35), không truy cập Prisma trực tiếp.
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";

import { SubmissionWorkspace } from "@/components/submissions/submission-workspace";
import { getShellContext } from "@/lib/shell/current";

export const metadata: Metadata = {
  title: "Soạn hồ sơ dự thi · UD_NEXUS",
};

const uuidSchema = z.uuid();

export default async function TeamRoundSubmissionPage({
  params,
}: {
  readonly params: Promise<{ readonly teamId: string; readonly roundId: string }>;
}) {
  const shell = await getShellContext();
  if (shell === null || shell.viewer.suspended) {
    notFound();
  }

  const { teamId, roundId } = await params;
  if (!uuidSchema.safeParse(teamId).success || !uuidSchema.safeParse(roundId).success) {
    notFound();
  }

  return (
    <SubmissionWorkspace
      teamId={teamId}
      roundId={roundId}
      currentUserId={shell.userId}
      serverNowIso={new Date().toISOString()}
    />
  );
}
