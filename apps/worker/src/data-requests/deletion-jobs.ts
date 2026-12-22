// Xóa tài khoản theo yêu cầu (U04, QT12, T-046): sự kiện Outbox ẩn danh hóa tài khoản, job quét thay nốt nội
// dung từng được giữ làm bằng chứng và đóng yêu cầu lỗi.
import { ACCOUNT_DELETION_BLOCKERS, DATA_DELETE_REQUESTED } from "@ud-nexus/core";
import { processAccountDeletion, redactReleasedContent, type PrismaClient } from "@ud-nexus/db";
import { z } from "zod";

import { defineJob, type JobDefinition } from "../job-registry";
import type { Logger } from "../logger";
import type { Consumer } from "../outbox/poll";
import { closeFailedRequests } from "./close-failed";

export const ACCOUNT_DELETION_SWEEP_JOB = "account-deletion-sweep";
export const ACCOUNT_DELETION_SWEEP_EVERY_MS = 10 * 60_000;
const SWEEP_USER_LIMIT = 50;
const DELETION_FAILED =
  "Không xử lý được yêu cầu xóa. Tài khoản chưa thay đổi, hãy gửi lại yêu cầu.";

export interface AccountDeletionDeps {
  readonly prisma: () => PrismaClient;
  readonly logger: Logger;
  readonly now?: () => Date;
}

export function createAccountDeletionJobs({
  prisma,
  logger,
  now = () => new Date(),
}: AccountDeletionDeps) {
  const deleteAccount: Consumer = async ({ aggregateId: requestId }) => {
    const { outcome } = await processAccountDeletion(prisma(), requestId, now(), (blocker) => {
      const { message, hint } = ACCOUNT_DELETION_BLOCKERS[blocker];
      return `${message} ${hint}`;
    });
    if (outcome !== "SKIPPED") {
      logger.info(`[worker] Yêu cầu xóa tài khoản ${requestId}: ${outcome}`);
    }
  };

  async function sweep(): Promise<{ readonly closed: number; readonly redacted: number }> {
    const db = prisma();
    const closed = await closeFailedRequests(
      db,
      "DELETE",
      DATA_DELETE_REQUESTED,
      DELETION_FAILED,
      now(),
    );
    const redacted = await redactReleasedContent(db, SWEEP_USER_LIMIT);
    if (closed + redacted > 0) {
      logger.info(
        `[worker] Xóa tài khoản: thay ${redacted} nội dung hết là bằng chứng, đóng ${closed} yêu cầu lỗi`,
      );
    }
    return { closed, redacted };
  }

  const sweepJob = defineJob({
    name: ACCOUNT_DELETION_SWEEP_JOB,
    schema: z.object({}).loose(),
    handle: async () => {
      await sweep();
    },
  });
  const jobs: readonly JobDefinition<unknown>[] = [sweepJob];
  const outboxHandlers = new Map<string, Consumer>([[DATA_DELETE_REQUESTED, deleteAccount]]);
  return { jobs, sweep, outboxHandlers };
}
