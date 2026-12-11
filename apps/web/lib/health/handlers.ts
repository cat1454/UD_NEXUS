import { ApiError, checkReadiness, withSingleFlight, type HealthCheck } from "@ud-nexus/core";

import type { ApiHandler } from "@/lib/api/route";
import { getPrisma } from "@/lib/db";
import { getRedis } from "@/lib/redis";

import type { healthLiveEndpoint, healthReadyEndpoint } from "./endpoints";

// Bộ cân bằng tải và Docker không được nhận kết quả cũ từ cache.
const NO_STORE = { "cache-control": "no-store" } as const;

export interface HealthDeps {
  readonly checks: Readonly<Record<string, HealthCheck>>;
  readonly timeoutMs?: number;
}

// API-131 mở công khai: mỗi phụ thuộc chỉ một truy vấn đang chờ, CSDL treo không làm cạn pool.
export const defaultHealthDeps: HealthDeps = {
  checks: {
    db: withSingleFlight(() => getPrisma().$queryRaw`SELECT 1`),
    redis: withSingleFlight(() => getRedis().ping()),
  },
};

/** API-130 */
export function createHealthLiveHandler(): ApiHandler<typeof healthLiveEndpoint> {
  return () => Response.json({ status: "ok" }, { headers: NO_STORE });
}

/** API-131 */
export function createHealthReadyHandler(deps: HealthDeps): ApiHandler<typeof healthReadyEndpoint> {
  return async () => {
    const report = await checkReadiness(deps.checks, { timeoutMs: deps.timeoutMs });
    if (!report.isReady) {
      throw new ApiError("SERVICE_NOT_READY", { details: { checks: report.checks } });
    }
    return Response.json({ status: "ok", ...report.checks }, { headers: NO_STORE });
  };
}
