// Quét kênh trao đổi Bảng tin (T-104, N06, WS-16): hết hạn yêu cầu 72 giờ, kênh hết 72 giờ và nhắc chọn
// Xem danh tính khi còn 12 giờ. Trạng thái hiệu lực luôn được Web suy ra từ mốc giờ khi truy cập, nên
// job chỉ ghi lại trạng thái và phát channel_status_changed sang Realtime; chạy lặp an toàn nhờ điều kiện
// trạng thái trong CSDL và dấu "đã phát" trên Redis. Xóa tin theo purge_after thuộc T-086, không ở đây.
import {
  CONNECTIONS_BRIDGE_CHANNEL,
  connectionsBridgeMessage,
  feedChannelStatusPayload,
  FEED_CONNECTION_REMINDER_HOURS,
  type ConnectionsBridgeMessage,
} from "@ud-nexus/core";
import type { Prisma, PrismaClient } from "@ud-nexus/db";
import { z } from "zod";

import { defineJob, type JobDefinition } from "../job-registry";
import type { Logger } from "../logger";

export const FEED_CONNECTION_SWEEP_JOB = "feed-connection-sweep";
export const FEED_CONNECTION_SWEEP_EVERY_MS = 60_000;
const MS_PER_HOUR = 3_600_000;
const MARKER_TTL_SECONDS = 5 * 24 * 60 * 60;
const BATCH_SIZE = 200;

export type FeedConnectionNotice = "EXPIRED" | "REMINDER";

/** Dấu "đã phát" để mỗi kênh chỉ nhận mỗi loại thông báo một lần dù job chạy lặp hay chạy ở nhiều Worker. */
export interface FeedNoticeMarkers {
  /** `true` khi lần này là lần đầu (đã ghi dấu); `false` khi đã phát trước đó. */
  claim(connectionId: string, notice: FeedConnectionNotice): Promise<boolean>;
  release(connectionId: string, notice: FeedConnectionNotice): Promise<void>;
}

export interface FeedConnectionJobDeps {
  readonly prisma: () => PrismaClient;
  readonly publish: (message: ConnectionsBridgeMessage) => Promise<void>;
  readonly markers: FeedNoticeMarkers;
  readonly logger: Logger;
  readonly clock?: () => Date;
}

export interface FeedSweepReport {
  readonly requestsExpired: number;
  readonly channelsExpired: number;
  readonly expiredNotices: number;
  readonly reminders: number;
}

export function createFeedConnectionJobs(deps: FeedConnectionJobDeps) {
  const clock = deps.clock ?? (() => new Date());

  /** Phát một lần; lỗi phát thì nhả dấu để lượt quét sau thử lại, không làm hỏng lượt quét. */
  async function noticeOnce(
    row: Parameters<typeof feedChannelStatusPayload>[0],
    notice: FeedConnectionNotice,
    now: Date,
  ): Promise<boolean> {
    if (!(await deps.markers.claim(row.id, notice))) return false;
    try {
      await deps.publish({
        type: "channel_status_changed",
        payload: feedChannelStatusPayload(row, now),
      });
      return true;
    } catch {
      deps.logger.error(`[worker] Không phát được thông báo ${notice} của kênh Bảng tin`);
      await deps.markers.release(row.id, notice).catch(() => undefined);
      return false;
    }
  }

  async function sweep(now = clock()): Promise<FeedSweepReport> {
    const prisma = deps.prisma();
    // Yêu cầu không trả lời: hết hạn im lặng, không báo từ chối (QT6).
    const { count: requestsExpired } = await prisma.feedConnection.updateMany({
      where: { status: "REQUESTED", requestExpiresAt: { lte: now } },
      data: { status: "REQUEST_EXPIRED" },
    });

    // Kênh hết 72 giờ: OPEN -> EXPIRED. Web cũng có thể đã chuyển khi truy cập, nên dựa vào dấu "đã phát"
    // thay vì số dòng vừa đổi để mọi kênh vừa hết hạn đều được báo đúng một lần.
    const { count: channelsExpired } = await prisma.feedConnection.updateMany({
      where: { status: "OPEN", expiresAt: { lte: now } },
      data: { status: "EXPIRED" },
    });
    async function sendNotices(
      where: Prisma.FeedConnectionWhereInput,
      notice: FeedConnectionNotice,
    ) {
      let count = 0;
      let after: string | undefined;
      // Các dòng đã phát vẫn khớp bộ lọc. Đọc tiếp theo id để chúng không che khuất các lô sau.
      for (;;) {
        const rows: Prisma.FeedConnectionGetPayload<object>[] =
          await prisma.feedConnection.findMany({
            where: { ...where, ...(after ? { id: { gt: after } } : {}) },
            orderBy: { id: "asc" },
            take: BATCH_SIZE,
          });
        for (const row of rows) {
          if (await noticeOnce(row, notice, now)) count += 1;
          after = row.id;
        }
        if (rows.length < BATCH_SIZE) return count;
      }
    }
    const expiredNotices = await sendNotices(
      { status: "EXPIRED", expiresAt: { lte: now }, revealDeadline: { gt: now } },
      "EXPIRED",
    );
    const reminders = await sendNotices(
      {
        status: "OPEN",
        expiresAt: {
          gt: now,
          lte: new Date(now.getTime() + FEED_CONNECTION_REMINDER_HOURS * MS_PER_HOUR),
        },
      },
      "REMINDER",
    );
    return { requestsExpired, channelsExpired, expiredNotices, reminders };
  }

  const sweepJob = defineJob({
    name: FEED_CONNECTION_SWEEP_JOB,
    schema: z.object({}).loose(),
    handle: async () => {
      const report = await sweep();
      const total =
        report.requestsExpired + report.channelsExpired + report.expiredNotices + report.reminders;
      if (total > 0) {
        deps.logger.info(`[worker] Quét kênh Bảng tin: ${JSON.stringify(report)}`);
      }
    },
  });

  const jobs: readonly JobDefinition<unknown>[] = [sweepJob];
  return { jobs, sweep };
}

/** Dấu "đã phát" trên Redis, nhận vào đối tượng chỉ cần `set` và `del`. */
export function createRedisNoticeMarkers(redis: {
  set(key: string, value: string, mode: "EX", ttl: number, flag: "NX"): Promise<string | null>;
  del(key: string): Promise<number>;
}): FeedNoticeMarkers {
  const key = (id: string, notice: FeedConnectionNotice) => `feed-conn:notice:${notice}:${id}`;
  return {
    claim: async (id, notice) =>
      (await redis.set(key(id, notice), "1", "EX", MARKER_TTL_SECONDS, "NX")) === "OK",
    release: async (id, notice) => {
      await redis.del(key(id, notice));
    },
  };
}

export function connectionsBridgePublisher(redis: {
  publish(channel: string, message: string): Promise<number>;
}) {
  return async (message: ConnectionsBridgeMessage): Promise<void> => {
    await redis.publish(CONNECTIONS_BRIDGE_CHANNEL, connectionsBridgeMessage(message));
  };
}
