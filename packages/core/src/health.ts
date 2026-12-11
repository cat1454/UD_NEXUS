// Health check dùng chung cho Web, Realtime, Worker (API-130, API-131, T-047).
// Hàm thuần: mỗi tiến trình tự truyền hàm kiểm CSDL/Redis/hàng đợi của mình vào.

/** Một phép kiểm phụ thuộc: resolve là ổn, reject hoặc quá thời hạn là hỏng. */
export type HealthCheck = () => Promise<unknown>;

export type HealthCheckStatus = "ok" | "fail";

export interface ReadinessReport {
  readonly isReady: boolean;
  /** Tiến trình đang dừng: báo chưa sẵn sàng để bộ cân bằng tải ngừng gửi request mới. */
  readonly isShuttingDown: boolean;
  readonly checks: Readonly<Record<string, HealthCheckStatus>>;
}

export interface ReadinessOptions {
  readonly timeoutMs?: number;
  readonly isShuttingDown?: boolean;
}

/** Healthcheck của Docker Compose chờ 5 giây; mỗi phép kiểm phải xong trước đó. */
export const HEALTH_CHECK_TIMEOUT_MS = 2_000;

export const HEALTH_LIVE_PATH = "/health/live";
export const HEALTH_READY_PATH = "/health/ready";

/**
 * Chạy song song mọi phép kiểm, mỗi phép có thời hạn riêng. Không ném lỗi: phụ thuộc hỏng chỉ
 * đánh dấu "fail" để endpoint trả 503 thay vì 500.
 */
export async function checkReadiness(
  checks: Readonly<Record<string, HealthCheck>>,
  options: ReadinessOptions = {},
): Promise<ReadinessReport> {
  const timeoutMs = options.timeoutMs ?? HEALTH_CHECK_TIMEOUT_MS;
  const isShuttingDown = options.isShuttingDown ?? false;
  const entries = await Promise.all(
    Object.entries(checks).map(async ([name, check]): Promise<[string, HealthCheckStatus]> => [
      name,
      (await settlesWithin(check, timeoutMs)) ? "ok" : "fail",
    ]),
  );
  const isAllOk = entries.every(([, status]) => status === "ok");
  return {
    isReady: isAllOk && !isShuttingDown,
    isShuttingDown,
    checks: Object.fromEntries(entries),
  };
}

/**
 * Bọc một phép kiểm để mỗi lúc chỉ có một lượt chạy: lượt trước còn treo thì lượt sau dùng lại
 * đúng promise đó, không mở truy vấn mới. `checkReadiness` chỉ ngừng chờ khi quá thời hạn, không
 * hủy được truy vấn Prisma hay lệnh Redis bên dưới. Nếu CSDL treo mà Docker, bộ cân bằng tải vẫn
 * hỏi `/health/ready` mỗi vài giây, không bọc thì truy vấn dồn lại và chiếm hết pool kết nối.
 * Tạo một lần khi khởi động tiến trình, không tạo lại trong mỗi lượt kiểm.
 */
export function withSingleFlight(check: HealthCheck): HealthCheck {
  let inFlight: Promise<unknown> | undefined;
  return () => {
    if (inFlight === undefined) {
      // then(check) biến lỗi ném đồng bộ thành promise bị từ chối.
      const run = Promise.resolve().then(check);
      const clear = (): void => {
        if (inFlight === run) inFlight = undefined;
      };
      inFlight = run;
      run.then(clear, clear);
    }
    return inFlight;
  };
}

async function settlesWithin(check: HealthCheck, timeoutMs: number): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => resolve(false), timeoutMs);
  });
  try {
    // Gọi check trong async để lỗi ném đồng bộ cũng thành "fail".
    const run = (async () => {
      await check();
      return true;
    })().catch(() => false);
    return await Promise.race([run, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

export interface HealthHttpResponse {
  readonly status: 200 | 503;
  readonly body: Readonly<Record<string, unknown>>;
}

/**
 * Trả lời health check trên cổng nội bộ của Realtime và Worker. Trả `undefined` khi đường dẫn
 * không phải health check để tiến trình tự trả 404.
 *
 * - `GET /health/live`: 200 `{status: "ok"}` khi tiến trình còn phục vụ được HTTP.
 * - `GET /health/ready`: 200 `{status: "ok", ...checks}`; phụ thuộc hỏng hoặc đang dừng trả 503
 *   `{status: "fail", errorCode: "SERVICE_NOT_READY", ...checks}`.
 */
export async function respondHealth(
  method: string | undefined,
  url: string | undefined,
  readiness: () => Promise<ReadinessReport>,
): Promise<HealthHttpResponse | undefined> {
  if (method !== "GET" || url === undefined) return undefined;
  const path = url.split("?", 1)[0];
  if (path === HEALTH_LIVE_PATH) return { status: 200, body: { status: "ok" } };
  if (path !== HEALTH_READY_PATH) return undefined;

  const report = await readiness();
  if (report.isReady) return { status: 200, body: { status: "ok", ...report.checks } };
  return {
    status: 503,
    body: {
      status: "fail",
      errorCode: "SERVICE_NOT_READY",
      ...(report.isShuttingDown ? { shuttingDown: true } : {}),
      ...report.checks,
    },
  };
}
