import type { Prisma } from "./generated/prisma/client";

/** Serialize draft, manifest and file mutations for the same submission. */
export async function lockSubmissionForUpdate(
  tx: Prisma.TransactionClient,
  submissionId: string,
): Promise<void> {
  const key = `ud_nexus:submission:${submissionId.trim().toLowerCase()}`;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`;
}
