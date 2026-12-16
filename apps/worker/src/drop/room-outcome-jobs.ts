// Chốt kết quả phòng thảo luận sau 1,5 phút lựa chọn (N04, QT3, QT5, T-098). Quét định kỳ các phòng
// đến hạn (hoặc kết thúc sớm) chưa có kết quả; mỗi phòng chốt trong một transaction có khóa dòng
// (resolveDropRoom) nên chạy lặp, chạy song song với API-52 hay Worker khác chỉ tạo kết quả một lần.
import {
  decideDropOutcome,
  isDropRoomDue,
  savedConnectionExpiresAt,
  type DropOutcome,
} from "@ud-nexus/core";
import { findDueDropRoomIds, resolveDropRoom, type PrismaClient } from "@ud-nexus/db";
import { z } from "zod";

import { defineJob, type JobDefinition } from "../job-registry";
import type { Logger } from "../logger";

export const ROOM_RESOLVE_JOB = "drop-room-resolve";
/** Chu kỳ quét; cũng là độ trễ tối đa từ lúc hết giờ chọn tới lúc có kết quả. */
export const ROOM_RESOLVE_EVERY_MS = 5_000;
const BATCH_SIZE = 50;

export interface DropRoomOutcomeJobDeps {
  readonly prisma: () => PrismaClient;
  readonly logger: Logger;
  /** Báo Realtime phòng đã có kết quả (Redis Pub/Sub); lỗi không làm mất kết quả đã commit. */
  readonly publish: (roomId: string) => Promise<void>;
  readonly now?: () => Date;
}

const RULES = {
  isDue: isDropRoomDue,
  decide: decideDropOutcome,
  savedConnectionExpiresAt,
};

export function createDropRoomOutcomeJobs(deps: DropRoomOutcomeJobDeps) {
  const now = deps.now ?? (() => new Date());

  /** Chốt một phòng; trả kết quả nếu lượt này là lượt tạo ra nó. */
  async function resolveRoom(roomId: string): Promise<DropOutcome | null> {
    const result = await resolveDropRoom(deps.prisma(), { roomId, now: now() }, RULES);
    if (result.status !== "RESOLVED") return null;
    if (result.fallbackReasons.length > 0) {
      deps.logger.error(
        `[worker] Bất thường khi chốt phòng ${roomId}: không còn đủ điều kiện (${result.fallbackReasons.join(", ")}), hạ xuống ${result.outcome}`,
      );
    }
    try {
      await deps.publish(roomId);
    } catch (error) {
      deps.logger.error(`[worker] Không báo được kết quả phòng ${roomId} cho Realtime`, error);
    }
    return result.outcome;
  }

  /** Số phòng lượt này đã chốt. Lặp hết các lô đến hạn và bỏ qua phòng lỗi trong lượt để tránh chặn đầu hàng đợi. */
  async function sweep(): Promise<number> {
    let resolved = 0;
    const failedIds: string[] = [];
    while (true) {
      const batch = await findDueDropRoomIds(deps.prisma(), now(), BATCH_SIZE, failedIds);
      if (batch.length === 0) break;
      for (const roomId of batch) {
        try {
          if ((await resolveRoom(roomId)) !== null) resolved += 1;
        } catch (error) {
          failedIds.push(roomId);
          deps.logger.error(`[worker] Không chốt được kết quả phòng ${roomId}`, error);
        }
      }
      if (batch.length < BATCH_SIZE) break;
    }
    return resolved;
  }

  const resolveJob = defineJob({
    name: ROOM_RESOLVE_JOB,
    schema: z.object({}).loose(),
    handle: async () => {
      const resolved = await sweep();
      if (resolved > 0) deps.logger.info(`[worker] Đã chốt kết quả ${resolved} phòng`);
    },
  });

  const jobs: readonly JobDefinition<unknown>[] = [resolveJob];
  return { jobs, sweep, resolveRoom };
}
