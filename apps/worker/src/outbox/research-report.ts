import { researchReportCleanupSchema } from "@ud-nexus/core";
import type { PrismaClient } from "@ud-nexus/db";
import type { ObjectStorage } from "@ud-nexus/object-storage";

import type { Consumer } from "./poll";

const CLEANUP_TIMEOUT_MS = 20_000;

/** Xóa tệp báo cáo tổng kết đã lên kho nhưng không gắn với hồ sơ nào (R06, T-158). */
export function createResearchReportCleanup(
  db: PrismaClient,
  storage: () => ObjectStorage,
): Consumer {
  return async ({ aggregateId: projectId, payload }) => {
    const { objectKey } = researchReportCleanupSchema.parse(payload);
    await db.$transaction(
      async (tx) => {
        // Cùng khóa với API-142 để không xóa tệp của lượt nộp đang ghi.
        await tx.$queryRaw`
          SELECT id FROM research_projects WHERE id = ${projectId}::uuid FOR UPDATE`;
        const report = await tx.researchReport.findUnique({
          where: { objectKey },
          select: { id: true },
        });
        if (!report) await storage().delete(objectKey);
      },
      { timeout: CLEANUP_TIMEOUT_MS },
    );
  };
}
