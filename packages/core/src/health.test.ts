import { describe, expect, it } from "vitest";

import { checkReadiness, respondHealth, type ReadinessReport } from "./health";

const ok = () => Promise.resolve();
const broken = () => Promise.reject(new Error("ECONNREFUSED"));
const hanging = () => new Promise<void>(() => {});

describe("checkReadiness", () => {
  it("mọi phụ thuộc ổn thì sẵn sàng", async () => {
    const report = await checkReadiness({ db: ok, redis: ok });

    expect(report).toEqual({
      isReady: true,
      isShuttingDown: false,
      checks: { db: "ok", redis: "ok" },
    });
  });

  it("một phụ thuộc lỗi thì chưa sẵn sàng và chỉ đánh dấu phụ thuộc đó", async () => {
    const report = await checkReadiness({ db: ok, redis: broken });

    expect(report.isReady).toBe(false);
    expect(report.checks).toEqual({ db: "ok", redis: "fail" });
  });

  it("phép kiểm ném lỗi đồng bộ vẫn thành fail, không ném ra ngoài", async () => {
    const throwsSync = () => {
      throw new Error("client chưa tạo");
    };

    const report = await checkReadiness({ db: throwsSync });

    expect(report.checks).toEqual({ db: "fail" });
  });

  it("phép kiểm treo quá thời hạn thì fail", async () => {
    const startedAt = Date.now();

    const report = await checkReadiness({ db: hanging, redis: ok }, { timeoutMs: 20 });

    expect(report.checks).toEqual({ db: "fail", redis: "ok" });
    expect(Date.now() - startedAt).toBeLessThan(1_000);
  });

  it("đang dừng thì chưa sẵn sàng dù phụ thuộc vẫn ổn", async () => {
    const report = await checkReadiness({ db: ok }, { isShuttingDown: true });

    expect(report).toEqual({ isReady: false, isShuttingDown: true, checks: { db: "ok" } });
  });
});

describe("respondHealth", () => {
  const ready: ReadinessReport = { isReady: true, isShuttingDown: false, checks: { redis: "ok" } };
  const notReady: ReadinessReport = {
    isReady: false,
    isShuttingDown: false,
    checks: { redis: "fail" },
  };
  const draining: ReadinessReport = {
    isReady: false,
    isShuttingDown: true,
    checks: { redis: "ok" },
  };

  it("live trả 200 mà không chạy phép kiểm phụ thuộc", async () => {
    let calls = 0;
    const response = await respondHealth("GET", "/health/live", () => {
      calls += 1;
      return Promise.resolve(notReady);
    });

    expect(response).toEqual({ status: 200, body: { status: "ok" } });
    expect(calls).toBe(0);
  });

  it("ready trả 200 kèm trạng thái từng phụ thuộc", async () => {
    const response = await respondHealth("GET", "/health/ready", () => Promise.resolve(ready));

    expect(response).toEqual({ status: 200, body: { status: "ok", redis: "ok" } });
  });

  it("ready trả 503 SERVICE_NOT_READY khi phụ thuộc hỏng", async () => {
    const response = await respondHealth("GET", "/health/ready", () => Promise.resolve(notReady));

    expect(response).toEqual({
      status: 503,
      body: { status: "fail", errorCode: "SERVICE_NOT_READY", redis: "fail" },
    });
  });

  it("ready trả 503 kèm shuttingDown khi tiến trình đang dừng", async () => {
    const response = await respondHealth("GET", "/health/ready", () => Promise.resolve(draining));

    expect(response?.status).toBe(503);
    expect(response?.body).toMatchObject({ shuttingDown: true, redis: "ok" });
  });

  it("bỏ qua query string", async () => {
    const response = await respondHealth("GET", "/health/ready?probe=1", () =>
      Promise.resolve(ready),
    );

    expect(response?.status).toBe(200);
  });

  it.each([
    ["phương thức khác GET", "POST", "/health/ready"],
    ["đường dẫn khác", "GET", "/health"],
    ["thiếu url", "GET", undefined],
  ])("trả undefined khi %s", async (_name, method, url) => {
    expect(await respondHealth(method, url, () => Promise.resolve(ready))).toBeUndefined();
  });
});
