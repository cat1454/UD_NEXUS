import { getRedis } from "@/lib/redis";

import { readClientIpSource, type ClientIpSource } from "./client-ip";
import { createRedisRateLimiter, type RateLimitDeps, type RateLimiter } from "./rate-limit";

let limiter: RateLimiter | undefined;
let clientIpSource: ClientIpSource | undefined;

// Tạo khi có request đầu tiên để `next build` không đòi REDIS_URL hay CLIENT_IP_SOURCE.
export const defaultRateLimitDeps: RateLimitDeps = {
  limiter: () => (limiter ??= createRedisRateLimiter(getRedis())),
  clientIpSource: () => (clientIpSource ??= readClientIpSource(process.env)),
};
