// Hẹn giờ job bằng delayed job của BullMQ (T-031). Job nằm trong Redis (AOF bật ở Docker Compose)
// nên vẫn còn khi Worker khởi động lại; job đến hạn lúc Worker tắt sẽ chạy ngay khi Worker lên lại.
import { isDeepStrictEqual } from "node:util";

import type { Job, JobsOptions, Queue } from "bullmq";

/** Số lần chạy tối đa của một job, kể cả lần đầu; giãn cách tăng dần từ BACKOFF_DELAY_MS. */
export const JOB_ATTEMPTS = 5;
const BACKOFF_DELAY_MS = 10_000;
/** Giữ job đã xong một ngày, job thất bại bảy ngày để tra cứu sự cố. */
const KEEP_COMPLETED_SECONDS = 24 * 60 * 60;
const KEEP_FAILED_SECONDS = 7 * 24 * 60 * 60;
export const DAILY_JOB_TIME_ZONE = "Asia/Ho_Chi_Minh";

// BullMQ cấm jobId là số nguyên và chứa dấu ":"; giới hạn thêm ký tự an toàn cho khóa Redis.
const JOB_ID = /^[A-Za-z0-9_.-]+$/;
const INTEGER = /^-?\d+$/;

export class JobScheduleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "JobScheduleError";
  }
}

export interface ScheduleRequest {
  readonly name: string;
  readonly data: unknown;
  readonly runAt: Date;
  /**
   * Định danh cố định theo đối tượng nghiệp vụ, vd. `publish-results-<roundId>`: hẹn lại cùng
   * jobId thay bản cũ thay vì tạo thêm job, nên quét bù chạy nhiều lần cũng không nhân đôi.
   */
  readonly jobId: string;
}

/**
 * SCHEDULED: thêm mới. RESCHEDULED: thay bản cũ (chưa chạy, đã xong hoặc đã thất bại).
 * UNCHANGED: đã có đúng job này (cùng tên, dữ liệu, mốc giờ) đang chờ nên giữ nguyên, vd. quét bù
 * sau khi Worker khởi động lại mà Redis còn nguyên dữ liệu.
 * RUNNING: một Worker đang chạy đúng jobId này nên không đụng vào; handler idempotent sẽ tự xử lý.
 */
export type ScheduleStatus = "SCHEDULED" | "RESCHEDULED" | "UNCHANGED" | "RUNNING";

/** CANCELLED: đã gỡ. NOT_FOUND: không có job để gỡ. RUNNING: job đang chạy, không gỡ được. */
export type CancelStatus = "CANCELLED" | "NOT_FOUND" | "RUNNING";

/** Hai mốc chạy lệch nhau không quá chừng này thì coi là cùng một mốc. */
const SAME_RUN_AT_TOLERANCE_MS = 1_000;
/** Trạng thái của job chưa chạy lần nào, còn đợi tới lượt. */
const PENDING_STATES = new Set(["delayed", "waiting", "prioritized"]);

export function assertValidJobId(jobId: string): void {
  if (!JOB_ID.test(jobId) || INTEGER.test(jobId)) {
    throw new JobScheduleError(
      `jobId "${jobId}" không hợp lệ: chỉ gồm chữ, số, "_", ".", "-" và không được là số nguyên.`,
    );
  }
}

/** Số mili giây từ `now` tới `runAt`; mốc đã qua thì 0 để chạy ngay. */
export function delayUntil(runAt: Date, now: Date): number {
  if (Number.isNaN(runAt.getTime()) || Number.isNaN(now.getTime())) {
    throw new JobScheduleError("Thời điểm hẹn giờ không hợp lệ.");
  }
  return Math.max(0, runAt.getTime() - now.getTime());
}

export function jobOptions(jobId: string, delay: number): JobsOptions {
  return {
    jobId,
    delay,
    attempts: JOB_ATTEMPTS,
    backoff: { type: "exponential", delay: BACKOFF_DELAY_MS },
    removeOnComplete: { age: KEEP_COMPLETED_SECONDS },
    removeOnFail: { age: KEEP_FAILED_SECONDS },
  };
}

/**
 * Hẹn chạy `name` lúc `runAt`.
 *
 * Gỡ rồi thêm không nguyên tử, nên CSDL mới là nguồn sự thật, không phải Redis:
 * - Hai nơi hẹn cùng jobId một lúc thì chỉ còn một job, nhưng có thể là bản cũ (BullMQ bỏ qua bản
 *   thêm sau vì trùng jobId); tiến trình chết giữa lúc gỡ và thêm thì mất job tới lần quét bù sau.
 * - Trả RUNNING thì lần hẹn này không được áp dụng.
 * Vì vậy handler đọc lại mốc giờ trong CSDL khi chạy: chưa tới giờ thì `context.postpone(mốc)`, đã xong
 * thì bỏ qua. Nơi gọi chỉ cần ghi mốc mới vào CSDL trước khi gọi hàm này.
 */
export async function scheduleJob(
  queue: Queue,
  request: ScheduleRequest,
  now: Date = new Date(),
): Promise<ScheduleStatus> {
  assertValidJobId(request.jobId);
  const delay = delayUntil(request.runAt, now);

  const existing = await queue.getJob(request.jobId);
  let status: ScheduleStatus = "SCHEDULED";
  if (existing !== undefined) {
    const state = await existing.getState();
    if (state === "active") return "RUNNING";
    if (
      PENDING_STATES.has(state) &&
      isSameSchedule(existing, request, now.getTime() + delay, now)
    ) {
      return "UNCHANGED";
    }
    // Còn lại (chờ, hẹn giờ, đã xong, thất bại) đều gỡ được; "unknown" là job vừa bị gỡ nơi khác.
    if (state !== "unknown") {
      if ((await removeUnlessLocked(queue, existing)) === "LOCKED") return "RUNNING";
      status = "RESCHEDULED";
    }
  }

  await queue.add(request.name, request.data, jobOptions(request.jobId, delay));
  return status;
}

/**
 * Đặt lịch quét lặp lại cho job không mang dữ liệu (Outbox, quét phiên). Mỗi lượt là một job mới nên
 * xong hay lỗi đều tự gỡ, nếu không Redis tích lũy hàng nghìn job mỗi ngày; lỗi vẫn được ghi log ở
 * job-runtime.ts. Không dùng `{ count }`: BullMQ áp giới hạn đó cho cả hàng đợi, sẽ xóa luôn lịch sử
 * của job nghiệp vụ.
 */
export async function schedulePolling(queue: Queue, name: string, everyMs: number): Promise<void> {
  await queue.upsertJobScheduler(
    name,
    { every: everyMs },
    { name, data: {}, opts: { removeOnComplete: true, removeOnFail: true } },
  );
}

/**
 * Đặt lịch chạy hằng ngày theo biểu thức cron ở giờ Việt Nam, không phụ thuộc múi giờ của container.
 * Khác `schedulePolling`, lượt lỗi được thử lại vì lượt kế tiếp cách cả ngày.
 */
export async function scheduleDaily(queue: Queue, name: string, cron: string): Promise<void> {
  await queue.upsertJobScheduler(
    name,
    { pattern: cron, tz: DAILY_JOB_TIME_ZONE },
    {
      name,
      data: {},
      opts: {
        attempts: JOB_ATTEMPTS,
        backoff: { type: "exponential", delay: BACKOFF_DELAY_MS },
        removeOnComplete: true,
        removeOnFail: true,
      },
    },
  );
}

/**
 * Hủy job hẹn giờ theo jobId, vd. BTC hủy hẹn công bố (T-065) hay phiên Drop bị hủy (T-068).
 * Ghi trạng thái hủy vào CSDL trước: nếu nhận RUNNING, handler đang chạy sẽ đọc thấy và bỏ qua.
 */
export async function cancelJob(queue: Queue, jobId: string): Promise<CancelStatus> {
  assertValidJobId(jobId);
  const existing = await queue.getJob(jobId);
  if (existing === undefined) return "NOT_FOUND";
  const state = await existing.getState();
  if (state === "active") return "RUNNING";
  if (state === "unknown") return "NOT_FOUND";
  return (await removeUnlessLocked(queue, existing)) === "LOCKED" ? "RUNNING" : "CANCELLED";
}

/** Gỡ job; job vừa đến hạn và bị Worker khóa giữa lúc đọc trạng thái và lúc gỡ thì trả LOCKED. */
async function removeUnlessLocked(queue: Queue, job: Job): Promise<"REMOVED" | "LOCKED"> {
  try {
    await job.remove();
    return "REMOVED";
  } catch (error) {
    if (job.id !== undefined && (await queue.getJobState(job.id)) === "active") return "LOCKED";
    throw error;
  }
}

/**
 * Job chưa chạy lần nào (không phải bản đã dời bằng postpone hay đang chờ thử lại) và trùng tên, dữ
 * liệu, mốc giờ với yêu cầu. Mốc đã qua tính là "bây giờ" ở cả hai phía.
 */
function isSameSchedule(job: Job, request: ScheduleRequest, runAtMs: number, now: Date): boolean {
  if (job.name !== request.name || job.attemptsMade > 0 || job.processedOn !== undefined) {
    return false;
  }
  if (!isDeepStrictEqual(job.data, request.data)) return false;
  const jobRunAtMs = Math.max(job.timestamp + job.delay, now.getTime());
  return Math.abs(jobRunAtMs - runAtMs) <= SAME_RUN_AT_TOLERANCE_MS;
}
