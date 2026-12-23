// Chạy nhiều tiến trình Realtime trên một cổng để dùng hết số nhân (REALTIME_PROCESSES). Tiến trình chính
// chỉ chia kết nối và trông các tiến trình con; phòng và thông báo đi giữa chúng qua Redis adapter.
import type { Cluster, Worker } from "node:cluster";

import type { JsonLogger } from "@ud-nexus/core";

/** Chờ trước khi mở lại, để tiến trình lỗi liên tục không chiếm hết CPU. */
export const RESPAWN_DELAY_MS = 1_000;

/** Tiến trình con gửi khi đã nghe cổng; sự kiện "listening" của cluster không có khi dùng reusePort. */
export const WORKER_LISTENING = "listening";

type Supervised = Pick<Cluster, "fork" | "on" | "SCHED_RR"> & { schedulingPolicy: number };

export interface ProcessHost {
  readonly on: (signal: "SIGINT" | "SIGTERM", handler: () => void) => unknown;
  readonly exit: (code: number) => void;
}

export function superviseProcesses(
  cluster: Supervised,
  count: number,
  log: Pick<JsonLogger, "info" | "error">,
  host: ProcessHost = process,
): void {
  const running = new Set<Worker>();
  const listening = new Set<Worker>();
  let isStopping = false;
  let exitCode = 0;

  const start = (): void => {
    if (isStopping) return;
    running.add(cluster.fork());
  };
  const stopAll = (code: number): void => {
    if (isStopping) return;
    isStopping = true;
    exitCode = code;
    for (const worker of running) worker.process.kill("SIGTERM");
    if (running.size === 0) host.exit(exitCode);
  };

  // Chỉ dùng khi không có reusePort. Mặc định của Windows để hệ điều hành chia, dồn phần lớn kết nối vào một tiến trình.
  cluster.schedulingPolicy = cluster.SCHED_RR;
  cluster.on("message", (worker, message) => {
    if (message === WORKER_LISTENING) listening.add(worker);
  });
  cluster.on("exit", (worker, code, signal) => {
    running.delete(worker);
    const hadStarted = listening.delete(worker);
    if (isStopping) {
      if (code !== 0) exitCode = 1;
      if (running.size === 0) host.exit(exitCode);
      return;
    }
    log.error(
      `[realtime] Tiến trình ${worker.id} dừng (mã ${code}, tín hiệu ${signal ?? "không"})`,
    );
    // Chưa nghe cổng đã dừng là lỗi cấu hình: mở lại cũng hỏng, nên dừng hẳn cho Compose báo lỗi.
    if (!hadStarted) return stopAll(1);
    setTimeout(start, RESPAWN_DELAY_MS);
  });
  for (const signal of ["SIGINT", "SIGTERM"] as const) host.on(signal, () => stopAll(0));

  log.info(`[realtime] Chạy ${count} tiến trình trên cùng cổng`);
  for (let index = 0; index < count; index += 1) start();
}
