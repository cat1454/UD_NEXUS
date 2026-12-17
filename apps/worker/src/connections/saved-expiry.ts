// Đóng kênh kết nối 7 ngày hết hạn (N04, QT5, T-100): chuyển OPEN sang EXPIRED rồi phát WS-16 cho hai bên.
// Hạn gửi tin vẫn được kiểm theo giờ ngay lúc gửi (effectiveSavedStatus), nên Worker chỉ làm trạng thái
// đã ghi khớp với thực tế và báo cho client. Chạy lặp an toàn: lệnh cập nhật có điều kiện trạng thái.
import { savedStatusPayload } from "@ud-nexus/core";
import { expireSavedConnections, type PrismaClient } from "@ud-nexus/db";
import { z } from "zod";

import { defineJob, type JobDefinition } from "../job-registry";
import type { Logger } from "../logger";

export const SAVED_EXPIRE_JOB = "saved-connection-expire";
export const SAVED_EXPIRE_EVERY_MS = 30_000;
const BATCH_SIZE = 100;

export interface SavedExpiryDeps {
  readonly prisma: () => PrismaClient;
  readonly logger: Logger;
  /** Phát thân tin của CONNECTIONS_BRIDGE_CHANNEL cho Realtime; lỗi không làm hỏng việc đã commit. */
  readonly publish: (message: string) => Promise<void>;
  readonly now?: () => Date;
}

export function createSavedExpiryJobs(deps: SavedExpiryDeps) {
  const now = deps.now ?? (() => new Date());

  /** Số kênh lượt này đã chuyển sang EXPIRED. */
  async function sweep(): Promise<number> {
    let total = 0;
    for (;;) {
      const at = now();
      const expired = await expireSavedConnections(deps.prisma(), at, BATCH_SIZE);
      for (const connection of expired) {
        const payload = savedStatusPayload(
          connection.id,
          { status: "EXPIRED", expiresAt: connection.expiresAt },
          at,
        );
        try {
          await deps.publish(JSON.stringify({ type: "channel_status_changed", payload }));
        } catch {
          deps.logger.error(`[worker] Không báo được kênh ${connection.id} hết hạn cho Realtime`);
        }
      }
      total += expired.length;
      if (expired.length < BATCH_SIZE) return total;
    }
  }

  const expireJob = defineJob({
    name: SAVED_EXPIRE_JOB,
    schema: z.object({}).loose(),
    handle: async () => {
      const expired = await sweep();
      if (expired > 0) deps.logger.info(`[worker] Đã đóng ${expired} kênh kết nối hết hạn 7 ngày`);
    },
  });

  const jobs: readonly JobDefinition<unknown>[] = [expireJob];
  return { jobs, sweep };
}
