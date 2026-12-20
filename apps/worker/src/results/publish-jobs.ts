// Job công bố kết quả hẹn giờ (T-065, B09, QT10). Job chỉ là tín hiệu: giờ hẹn nằm ở
// `rounds.results_publish_at` và mọi quyết định do `publishDueRound` đọc lại từ CSDL dưới khóa vòng.
// Nhờ vậy job cũ, đổi giờ, chạy lặp, Worker khởi động lại hay hai yêu cầu đồng thời đều chỉ chuyển
// trạng thái đúng một lần.
import {
  findScheduledRounds,
  publishDueRound,
  type PublisherDeps,
} from "@ud-nexus/results-publisher";
import type { PrismaClient } from "@ud-nexus/db";
import type { Queue } from "bullmq";
import { z } from "zod";

import { defineJob, type JobDefinition } from "../job-registry";
import type { Logger } from "../logger";
import { scheduleJob, type ScheduleStatus } from "../schedule";
import type { StartupSweep } from "../startup-sweep";

export const PUBLISH_JOB = "publish-results";
export const PUBLISH_SWEEP_JOB = "publish-results-sweep";
/** Chu kỳ quét: API-104 chỉ ghi CSDL, Worker dựng lịch từ đó trong tối đa chừng này giây. */
export const PUBLISH_SWEEP_EVERY_MS = 30_000;
/** Chỉ hẹn job cho vòng có giờ hẹn trong khoảng này; xa hơn thì các lượt quét sau hẹn. */
export const PUBLISH_SWEEP_HORIZON_MS = 24 * 60 * 60_000;
const SWEEP_BATCH = 500;
/** Job vừa thất bại hết lượt thử thì chờ chừng này mới hẹn lại, tránh vòng lặp thử mỗi lượt quét. */
export const FAILED_RETRY_COOLDOWN_MS = 5 * 60_000;

export function publishJobId(roundId: string): string {
  return `${PUBLISH_JOB}-${roundId}`;
}

export interface PublishResultsJobDeps {
  readonly prisma: () => PrismaClient;
  readonly queue: () => Queue;
  readonly logger: Logger;
  readonly now?: () => Date;
  readonly publisher?: PublisherDeps;
}

const roundData = z.object({ roundId: z.uuid() });

export function createPublishResultsJobs(deps: PublishResultsJobDeps) {
  const now = deps.now ?? (() => new Date());

  const publishJob = defineJob({
    name: PUBLISH_JOB,
    schema: roundData,
    handle: async ({ roundId }, context) => {
      const result = await publishDueRound(
        deps.prisma(),
        { roundId, now: now() },
        deps.publisher ?? {},
      );
      if (result.status === "NOT_DUE") return context.postpone(result.runAt);
      deps.logger.info(`[worker] Vòng ${roundId}: công bố kết quả ${result.status}`);
    },
  });

  /** Job thất bại gần đây (đã hết lượt thử) thì để yên tới hết thời gian chờ. */
  async function isCoolingDown(queue: Queue, roundId: string, at: Date): Promise<boolean> {
    const job = await queue.getJob(publishJobId(roundId));
    if (job === undefined || (await job.getState()) !== "failed") return false;
    return (job.finishedOn ?? 0) > at.getTime() - FAILED_RETRY_COOLDOWN_MS;
  }

  async function sweep(queue: Queue): Promise<number> {
    const current = now();
    const rounds = await findScheduledRounds(
      deps.prisma(),
      new Date(current.getTime() + PUBLISH_SWEEP_HORIZON_MS),
      SWEEP_BATCH,
    );
    let scheduled = 0;
    const count = (status: ScheduleStatus) => {
      if (status === "SCHEDULED" || status === "RESCHEDULED") scheduled += 1;
    };
    for (const { roundId, publishAt } of rounds) {
      if (await isCoolingDown(queue, roundId, current)) continue;
      count(
        await scheduleJob(
          queue,
          {
            name: PUBLISH_JOB,
            data: { roundId },
            runAt: publishAt,
            jobId: publishJobId(roundId),
          },
          current,
        ),
      );
    }
    return scheduled;
  }

  const sweepJob = defineJob({
    name: PUBLISH_SWEEP_JOB,
    schema: z.object({}).loose(),
    handle: async () => {
      const scheduled = await sweep(deps.queue());
      if (scheduled > 0) deps.logger.info(`[worker] Quét công bố kết quả: hẹn ${scheduled} job`);
    },
  });

  const startupSweep: StartupSweep = {
    name: "publish-results",
    run: ({ queue }) => sweep(queue),
  };

  const jobs: readonly JobDefinition<unknown>[] = [publishJob, sweepJob];
  return { jobs, startupSweep, sweep };
}
