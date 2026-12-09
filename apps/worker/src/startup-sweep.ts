// Quét bù khi Worker khởi động (T-031): đọc CSDL tìm việc lẽ ra đã được hẹn giờ rồi hẹn lại.
// Delayed job vốn còn trong Redis qua lần khởi động lại; quét bù lo phần Redis không có, vd. API ghi
// CSDL xong nhưng chết trước khi thêm job, hoặc Redis mất dữ liệu. Task sau khai báo quét bù của mình
// (T-065: vòng có results_publish_at mà chưa công bố; T-068: phiên Drop sắp tới).
import type { Queue } from "bullmq";

import type { Logger } from "./logger";

/** Thứ quét bù được dùng: hàng đợi để gọi `scheduleJob`/`cancelJob` (schedule.ts). */
export interface SweepContext {
  readonly queue: Queue;
}

export interface StartupSweep {
  readonly name: string;
  /**
   * Hẹn lại job còn thiếu và trả số job đã hẹn. Phải chạy lại được nhiều lần: dùng jobId cố định,
   * job đã đúng giờ trong Redis thì `scheduleJob` trả UNCHANGED và không đụng tới.
   */
  run(context: SweepContext): Promise<number>;
}

export type SweepReport =
  | { readonly name: string; readonly status: "OK"; readonly scheduled: number }
  | { readonly name: string; readonly status: "FAILED"; readonly error: unknown };

/**
 * Chạy lần lượt từng quét bù. Một quét bù lỗi (vd. CSDL chưa sẵn sàng) được ghi log rồi chạy tiếp
 * quét bù khác: job đã có trong Redis vẫn chạy bình thường, chỉ phần bù của quét bù lỗi bị thiếu.
 */
export async function runStartupSweeps(
  sweeps: readonly StartupSweep[],
  context: SweepContext,
  logger: Logger,
): Promise<SweepReport[]> {
  const reports: SweepReport[] = [];
  for (const sweep of sweeps) {
    try {
      const scheduled = await sweep.run(context);
      logger.info(`[worker] Quét bù "${sweep.name}": hẹn lại ${scheduled} job`);
      reports.push({ name: sweep.name, status: "OK", scheduled });
    } catch (error) {
      logger.error(`[worker] Quét bù "${sweep.name}" lỗi, bỏ qua để chạy tiếp`, error);
      reports.push({ name: sweep.name, status: "FAILED", error });
    }
  }
  return reports;
}
