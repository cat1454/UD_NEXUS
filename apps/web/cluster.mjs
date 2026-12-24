// Cửa vào của image Web: chạy nhiều tiến trình Next trên cùng cổng 3000 để dùng hết số nhân (WEB_PROCESSES).
// Tệp được chép thẳng vào image cạnh server.js nên chỉ dùng thư viện chuẩn của Node.
import cluster from "node:cluster";
import { pathToFileURL } from "node:url";

export const MAX_PROCESSES = 16;
/** Dừng sớm hơn mức này sau khi mở là lỗi cấu hình: mở lại cũng hỏng. */
export const MIN_UPTIME_MS = 10_000;
/** Chờ trước khi mở lại, để tiến trình lỗi liên tục không chiếm hết CPU. */
export const RESPAWN_DELAY_MS = 1_000;
/** Next thoát mã này khi nhận SIGTERM, SIGINT. */
const SIGNAL_EXIT_CODES = new Set([0, 130, 143]);

/** @param {string | undefined} value */
export function readProcessCount(value) {
  const text = value?.trim();
  if (!text) return 1;
  const count = Number(text);
  if (!Number.isInteger(count) || count < 1 || count > MAX_PROCESSES) {
    throw new Error(`WEB_PROCESSES phải là số nguyên từ 1 đến ${MAX_PROCESSES}.`);
  }
  return count;
}

/** @param {"info" | "error"} level @param {string} msg */
function writeLog(level, msg) {
  const line = JSON.stringify({ timestamp: new Date().toISOString(), service: "web", level, msg });
  process[level === "error" ? "stderr" : "stdout"].write(`${line}\n`);
}

/**
 * Mở `count` tiến trình con và mở lại khi có tiến trình chết. Chuyển tín hiệu dừng cho mọi tiến trình con
 * rồi thoát khi tất cả đã dừng.
 *
 * @param {Pick<import("node:cluster").Cluster, "fork" | "on" | "SCHED_RR"> & { schedulingPolicy: number }} supervised
 * @param {number} count
 * @param {{
 *   host?: { on: (signal: "SIGINT" | "SIGTERM", handler: () => void) => unknown; exit: (code: number) => void };
 *   log?: typeof writeLog;
 *   now?: () => number;
 * }} [options]
 */
export function superviseProcesses(supervised, count, options = {}) {
  const { host = process, log = writeLog, now = Date.now } = options;
  /** @type {Map<import("node:cluster").Worker, number>} */
  const startedAt = new Map();
  let isStopping = false;
  let exitCode = 0;

  const start = () => {
    if (!isStopping) startedAt.set(supervised.fork(), now());
  };
  /** @param {number} code */
  const stopAll = (code) => {
    if (isStopping) return;
    isStopping = true;
    exitCode = code;
    for (const worker of startedAt.keys()) worker.process.kill("SIGTERM");
    if (startedAt.size === 0) host.exit(exitCode);
  };

  // Mặc định của Windows để hệ điều hành chia, dồn phần lớn kết nối vào một tiến trình.
  supervised.schedulingPolicy = supervised.SCHED_RR;
  supervised.on("exit", (worker, code, signal) => {
    const uptime = now() - (startedAt.get(worker) ?? 0);
    startedAt.delete(worker);
    if (isStopping) {
      if (signal === null && !SIGNAL_EXIT_CODES.has(code)) exitCode = 1;
      if (startedAt.size === 0) host.exit(exitCode);
      return;
    }
    log("error", `Tiến trình ${worker.id} dừng (mã ${code}, tín hiệu ${signal ?? "không"})`);
    // Dừng hẳn để Compose báo lỗi và mở lại cả container.
    if (uptime < MIN_UPTIME_MS) return stopAll(1);
    setTimeout(start, RESPAWN_DELAY_MS);
  });
  for (const signal of /** @type {const} */ (["SIGINT", "SIGTERM"])) {
    host.on(signal, () => stopAll(0));
  }

  log("info", `Chạy ${count} tiến trình Web trên cùng cổng`);
  for (let index = 0; index < count; index += 1) start();
}

const isEntry = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isEntry) {
  const count = readProcessCount(process.env.WEB_PROCESSES);
  if (count > 1 && cluster.isPrimary) superviseProcesses(cluster, count);
  // Đường dẫn để trong biến vì server.js chỉ có sau khi build.
  else await import(new URL("./server.js", import.meta.url).href);
}
