// Dọn dữ liệu hằng đêm (T-086, QT12, D15): tin nhắn quá 90 ngày ở phòng Phiên ghép đội, kênh kết nối 7 ngày
// và kênh trao đổi Bảng tin, trừ tin đang là bằng chứng của báo cáo chưa kết luận; phiên đăng nhập hết hạn.
import {
  PURGEABLE_MESSAGE_KINDS,
  purgeExpiredAuthSessions,
  purgeExpiredMessages,
  type PrismaClient,
  type PurgeBatch,
} from "@ud-nexus/db";
import { z } from "zod";

import { defineJob, type JobDefinition } from "../job-registry";
import type { Logger } from "../logger";

export const RETENTION_JOB = "retention-purge";
/** 02:30 mỗi ngày, giờ Việt Nam. */
export const RETENTION_CRON = "30 2 * * *";
const DEFAULT_BATCH_SIZE = 500;

export interface RetentionDeps {
  readonly prisma: () => PrismaClient;
  readonly logger: Logger;
  readonly now?: () => Date;
  readonly batchSize?: number;
}

export function createRetentionJobs(deps: RetentionDeps) {
  const now = deps.now ?? (() => new Date());
  const batchSize = deps.batchSize ?? DEFAULT_BATCH_SIZE;

  async function drain(purgeBatch: () => Promise<PurgeBatch>): Promise<number> {
    let total = 0;
    for (;;) {
      const { examined, deleted } = await purgeBatch();
      total += deleted;
      if (examined < batchSize) return total;
    }
  }

  /** Dọn mọi loại dữ liệu hết hạn, trả tổng số dòng đã xóa. Log chỉ có số lượng, không có nội dung. */
  async function purge(): Promise<number> {
    const prisma = deps.prisma();
    const at = now();
    const report: Record<string, number> = {};
    for (const kind of PURGEABLE_MESSAGE_KINDS) {
      report[kind] = await drain(() => purgeExpiredMessages(prisma, kind, at, batchSize));
    }
    report.AUTH_SESSION = await drain(() => purgeExpiredAuthSessions(prisma, at, batchSize));
    const total = Object.values(report).reduce((sum, count) => sum + count, 0);
    if (total > 0) deps.logger.info(`[worker] Dọn dữ liệu hết hạn: ${JSON.stringify(report)}`);
    return total;
  }

  const purgeJob = defineJob({
    name: RETENTION_JOB,
    schema: z.object({}).loose(),
    handle: async () => {
      await purge();
    },
  });

  const jobs: readonly JobDefinition<unknown>[] = [purgeJob];
  return { jobs, purge };
}
