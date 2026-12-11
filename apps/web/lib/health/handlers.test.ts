import type { ErrorBody } from "@ud-nexus/core";
import { describe, expect, it } from "vitest";

import { apiRoute } from "@/lib/api/route";

import { healthLiveEndpoint, healthReadyEndpoint } from "./endpoints";
import { createHealthLiveHandler, createHealthReadyHandler, type HealthDeps } from "./handlers";

const ok = () => Promise.resolve();
const broken = () => Promise.reject(new Error("ECONNREFUSED"));

function get(path: string): Request {
  return new Request(`http://localhost:3000${path}`);
}

function readyRoute(deps: HealthDeps) {
  return apiRoute(healthReadyEndpoint, createHealthReadyHandler(deps));
}

describe("API-130 GET /api/v1/health/live", () => {
  it("trả 200 status ok, không cho cache", async () => {
    const route = apiRoute(healthLiveEndpoint, createHealthLiveHandler());

    const response = await route(get("/api/v1/health/live"));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "ok" });
    expect(response.headers.get("cache-control")).toBe("no-store");
  });
});

describe("API-131 GET /api/v1/health/ready", () => {
  it("CSDL và Redis ổn thì trả 200 kèm trạng thái từng phụ thuộc", async () => {
    const response = await readyRoute({ checks: { db: ok, redis: ok } })(
      get("/api/v1/health/ready"),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "ok", db: "ok", redis: "ok" });
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("Redis hỏng thì trả 503 SERVICE_NOT_READY và chỉ ra phụ thuộc hỏng", async () => {
    const response = await readyRoute({ checks: { db: ok, redis: broken } })(
      get("/api/v1/health/ready"),
    );
    const body = (await response.json()) as ErrorBody;

    expect(response.status).toBe(503);
    expect(body.errorCode).toBe("SERVICE_NOT_READY");
    expect(body.details).toEqual({ checks: { db: "ok", redis: "fail" } });
    expect(body.correlationId).toBe(response.headers.get("x-correlation-id"));
  });

  it("CSDL treo quá thời hạn thì trả 503 thay vì treo request", async () => {
    const hanging = () => new Promise<void>(() => {});

    const response = await readyRoute({ checks: { db: hanging, redis: ok }, timeoutMs: 20 })(
      get("/api/v1/health/ready"),
    );

    expect(response.status).toBe(503);
  });

  it("không lộ thông điệp lỗi gốc của phụ thuộc cho client", async () => {
    const leaky = () => Promise.reject(new Error("password authentication failed for user x"));

    const response = await readyRoute({ checks: { db: leaky } })(get("/api/v1/health/ready"));

    expect(await response.text()).not.toContain("password");
  });
});
