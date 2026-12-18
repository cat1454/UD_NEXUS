import type { Prisma, PrismaClient } from "./generated/prisma/client";

export function findOfficialSubmissionVersion(
  db: PrismaClient | Prisma.TransactionClient,
  submissionId: string,
  versionNo: number,
) {
  return db.submissionVersion.findUnique({
    where: {
      submissionId_versionNo: { submissionId, versionNo },
      source: { in: ["OFFICIAL", "LINK_FIX"] },
    },
    select: { content: true },
  });
}
