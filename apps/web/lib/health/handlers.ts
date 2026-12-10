import { ApiError, checkReadiness, type HealthCheck } from "@ud-nexus/core";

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

export const defaultHealthDeps: HealthDeps = {
  checks: {
    db: () => getPrisma().$queryRaw`SELECT 1`,
    redis: () => getRedis().ping(),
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
