import { readRedisUrl } from "@ud-nexus/core";
import { Redis } from "ioredis";

import { logDiagnostic } from "@/lib/api/telemetry";

// Một kết nối Redis mỗi tiến trình. Giữ trên globalThis để `next dev` nạp lại module không mở thêm kết nối.
const holder = globalThis as typeof globalThis & { udNexusRedis?: Redis };

/** Kết nối Redis dùng chung của Web; tạo khi cần lần đầu để `next build` không đòi REDIS_URL. */
export function getRedis(): Redis {
  if (holder.udNexusRedis !== undefined) return holder.udNexusRedis;
  // Lệnh lỗi sau 1 lần thử lại thay vì chờ mãi khi Redis mất kết nối.
  const redis = new Redis(readRedisUrl(process.env), { maxRetriesPerRequest: 1 });
  // Thiếu listener "error" thì lỗi kết nối làm sập tiến trình; ioredis tự kết nối lại.
  redis.on("error", (error: Error) => {
    logDiagnostic("[web] Lỗi kết nối Redis", { error });
  });
  holder.udNexusRedis = redis;
  return redis;
}
