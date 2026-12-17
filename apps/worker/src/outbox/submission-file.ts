import { submissionFileCleanupSchema } from "@ud-nexus/core";
import { lockSubmissionForUpdate, officialFiles, type PrismaClient } from "@ud-nexus/db";
import type { ObjectStorage } from "@ud-nexus/object-storage";

import type { Consumer } from "./poll";

export function createSubmissionFileCleanup(
  db: PrismaClient,
  storage: () => ObjectStorage,
): Consumer {
  return async ({ aggregateId: submissionId, payload }) => {
    const { storageKey } = submissionFileCleanupSchema.parse(payload);
    await db.$transaction(
      async (tx) => {
        await lockSubmissionForUpdate(tx, submissionId);
        const file = await tx.submissionFile.findUnique({
          where: { storageKey },
          select: { id: true },
        });
        if (file) return;
        const official = await tx.submissionVersion.findFirst({
          where: { submissionId, ...officialFiles({ objectKey: storageKey }) },
          select: { id: true },
        });
        if (!official) await storage().delete(storageKey);
      },
      { timeout: 20_000 },
    );
  };
}
