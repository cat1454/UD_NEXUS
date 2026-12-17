// Hàng đợi và Worker BullMQ của tiến trình Worker (T-031).
import { Queue, Worker } from "bullmq";

import { createProcessor, type JobRegistry } from "./job-registry";
import type { Logger } from "./logger";

/** Một hàng đợi cho mọi job hẹn giờ; job phân biệt bằng tên và tra handler trong JobRegistry. */
export const SCHEDULED_QUEUE = "scheduled";
/** Tiền tố khóa Redis, tách khỏi khóa của Socket.IO adapter và giới hạn tần suất dùng chung Redis. */
export const DEFAULT_QUEUE_PREFIX = "udn";
const DEFAULT_CONCURRENCY = 5;

export interface JobRuntimeOptions {
  readonly redisUrl: string;
  readonly registry: JobRegistry;
  readonly logger: Logger;
  readonly prefix?: string;
  readonly concurrency?: number;
}

export interface JobRuntime {
  readonly queue: Queue;
  readonly worker: Worker;
  /** Chờ job đang chạy xong rồi đóng Worker, sau đó đóng hàng đợi. */
  close(): Promise<void>;
}

export function createJobRuntime(options: JobRuntimeOptions): JobRuntime {
  // BullMQ yêu cầu maxRetriesPerRequest = null để lệnh chặn của Worker không bị ioredis cắt ngang.
  const connection = { url: options.redisUrl, maxRetriesPerRequest: null };
  const prefix = options.prefix ?? DEFAULT_QUEUE_PREFIX;
  const { logger } = options;

  const queue = new Queue(SCHEDULED_QUEUE, { connection, prefix });
  const worker = new Worker(SCHEDULED_QUEUE, createProcessor(options.registry), {
    connection,
    prefix,
    concurrency: options.concurrency ?? DEFAULT_CONCURRENCY,
  });

  // Thiếu listener "error" thì lỗi kết nối Redis làm sập tiến trình; ghi log, BullMQ tự kết nối lại.
  queue.on("error", (error) => logger.error("[worker] Lỗi hàng đợi", error));
  worker.on("error", (error) => logger.error("[worker] Lỗi Worker BullMQ", error));
  worker.on("failed", (job, error) => {
    const attempts = job ? `${job.attemptsMade}/${job.opts.attempts ?? 1}` : "?";
    logger.error(`[worker] Job "${job?.name}" lỗi, lần ${attempts}`, error, {
      refs: job?.id === undefined ? undefined : { job: job.id },
    });
  });

  let closing: Promise<void> | undefined;
  const close = (): Promise<void> => {
    closing ??= (async () => {
      try {
        await worker.close();
      } finally {
        await queue.close();
      }
    })();
    return closing;
  };

  return { queue, worker, close };
}
