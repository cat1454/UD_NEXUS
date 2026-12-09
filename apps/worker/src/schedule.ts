// Hẹn giờ job bằng delayed job của BullMQ (T-031). Job nằm trong Redis (AOF bật ở Docker Compose)
// nên vẫn còn khi Worker khởi động lại; job đến hạn lúc Worker tắt sẽ chạy ngay khi Worker lên lại.
import type { JobsOptions, Queue } from "bullmq";

/** Số lần chạy tối đa của một job, kể cả lần đầu; giãn cách tăng dần từ BACKOFF_DELAY_MS. */
export const JOB_ATTEMPTS = 5;
const BACKOFF_DELAY_MS = 10_000;
/** Giữ job đã xong một ngày, job thất bại bảy ngày để tra cứu sự cố. */
const KEEP_COMPLETED_SECONDS = 24 * 60 * 60;
const KEEP_FAILED_SECONDS = 7 * 24 * 60 * 60;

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
 * RUNNING: một Worker đang chạy đúng jobId này nên không đụng vào; handler idempotent sẽ tự xử lý.
 */
export type ScheduleStatus = "SCHEDULED" | "RESCHEDULED" | "RUNNING";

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
    // Còn lại (chờ, hẹn giờ, đã xong, thất bại) đều gỡ được; "unknown" là job vừa bị gỡ nơi khác.
    if (state !== "unknown") {
      try {
        await existing.remove();
      } catch (error) {
        // Job vừa đến hạn và bị Worker khóa giữa lúc đọc trạng thái và lúc gỡ.
        if ((await queue.getJobState(request.jobId)) === "active") return "RUNNING";
        throw error;
      }
      status = "RESCHEDULED";
    }
  }

  await queue.add(request.name, request.data, jobOptions(request.jobId, delay));
  return status;
}
