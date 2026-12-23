// Bảng tra job theo tên: mỗi loại job khai báo lược đồ dữ liệu (Zod) và hàm xử lý (T-031).
// Các task sau đăng ký job của mình ở đây: công bố kết quả (T-065), phiên Drop (T-068), dọn dữ liệu (T-086).
import "@ud-nexus/core/zod-locale";
import { DelayedError, UnrecoverableError, type Job, type Processor } from "bullmq";
import type { z } from "zod";

import { JobScheduleError, delayUntil } from "./schedule";

export interface JobContext {
  readonly jobId: string;
  /** Số lần đã chạy trước lần này (0 ở lần đầu), để handler biết đang chạy lại. */
  readonly attemptsMade: number;
  /**
   * Dời chính job này tới `runAt` rồi dừng lần chạy hiện tại (không tính là lỗi). Dùng khi mốc giờ
   * trong CSDL đã đổi muộn hơn; không gọi `scheduleJob` cho chính jobId đang chạy vì sẽ nhận RUNNING.
   * Mốc đã qua thì job chạy lại ngay; mốc không hợp lệ (Invalid Date) làm job thất bại, không thử lại.
   */
  postpone(runAt: Date): Promise<never>;
}

export interface JobDefinition<T> {
  readonly name: string;
  readonly schema: z.ZodType<T>;
  /**
   * Phải idempotent: BullMQ chạy lại khi lỗi hoặc khi Worker chết giữa chừng, và quét bù có thể
   * hẹn lại job đã chạy. Kiểm tra trạng thái trong CSDL trước khi làm (vd. vòng đã công bố thì bỏ qua;
   * mốc trong CSDL đã dời muộn hơn thì `context.postpone(mốc mới)`, xem schedule.ts).
   */
  handle(data: T, context: JobContext): Promise<void>;
}

export type JobRegistry = ReadonlyMap<string, JobDefinition<unknown>>;

// Tên job dùng làm một phần jobId và khóa Redis nên chỉ cho chữ thường, số, gạch nối.
const JOB_NAME = /^[a-z][a-z0-9-]*$/;

export function defineJob<T>(definition: JobDefinition<T>): JobDefinition<T> {
  return definition;
}

export function createJobRegistry(definitions: readonly JobDefinition<unknown>[]): JobRegistry {
  const registry = new Map<string, JobDefinition<unknown>>();
  for (const definition of definitions) {
    if (!JOB_NAME.test(definition.name)) {
      throw new Error(`Tên job "${definition.name}" chỉ được gồm chữ thường, số và gạch nối.`);
    }
    if (registry.has(definition.name)) {
      throw new Error(`Job "${definition.name}" được khai báo hai lần.`);
    }
    registry.set(definition.name, definition);
  }
  return registry;
}

/** Mốc dời không hợp lệ là lỗi lập trình, thử lại cũng vậy nên cho job thất bại luôn. */
function postponeDelay(runAt: Date, now: Date): number {
  try {
    return delayUntil(runAt, now);
  } catch (error) {
    if (error instanceof JobScheduleError) throw new UnrecoverableError(error.message);
    throw error;
  }
}

/**
 * Hàm xử lý cho BullMQ Worker. Job không có trong bảng tra hoặc dữ liệu sai lược đồ thì báo
 * `UnrecoverableError` để BullMQ đánh dấu thất bại ngay, không thử lại vô ích.
 */
export function createProcessor(registry: JobRegistry): Processor {
  return async (job: Job, token?: string) => {
    const definition = registry.get(job.name);
    if (definition === undefined) {
      throw new UnrecoverableError(`Không có handler cho job "${job.name}".`);
    }
    const parsed = definition.schema.safeParse(job.data);
    if (!parsed.success) {
      throw new UnrecoverableError(
        `Dữ liệu job "${job.name}" sai lược đồ: ${parsed.error.issues.map((i) => i.message).join("; ")}`,
      );
    }
    await definition.handle(parsed.data, {
      jobId: job.id ?? "",
      attemptsMade: job.attemptsMade,
      postpone: async (runAt) => {
        const now = new Date();
        await job.moveToDelayed(now.getTime() + postponeDelay(runAt, now), token);
        throw new DelayedError();
      },
    });
  };
}
