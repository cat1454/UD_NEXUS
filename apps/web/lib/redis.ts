import { ConfigError } from "@ud-nexus/core";
import Redis from "ioredis";

const REDIS_PROTOCOLS = new Set(["redis:", "rediss:"]);

// Giữ một kết nối Redis dùng chung cho `next dev` khỏi mở thêm kết nối khi reload module.
const holder = globalThis as typeof globalThis & { udNexusRedis?: Redis };

/** Đọc và kiểm tra REDIS_URL; dùng chung cho Web và test tích hợp. */
export function readRedisUrl(env: Readonly<Record<string, string | undefined>>): string {
  const raw = env.REDIS_URL?.trim();
  if (raw === undefined || raw === "") {
    throw new ConfigError(
      "Thiếu REDIS_URL.",
      'Đặt REDIS_URL trong .env, ví dụ "redis://localhost:6379" (local) hoặc "redis://redis:6379" (Docker Compose).',
    );
  }

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new ConfigError(
      "REDIS_URL không phải URL hợp lệ.",
      'Dùng dạng "redis://[user:password@]host:port[/db]" hoặc "rediss://" khi bật TLS.',
    );
  }
  if (!REDIS_PROTOCOLS.has(url.protocol) || url.hostname === "") {
    throw new ConfigError(
      `REDIS_URL phải bắt đầu bằng redis:// hoặc rediss:// và có tên máy (đang là "${url.protocol}//").`,
      'Dùng dạng "redis://[user:password@]host:port[/db]" hoặc "rediss://" khi bật TLS.',
    );
  }
  return raw;
}

/** Redis client dùng chung của Web; tạo khi cần lần đầu để `next build` không đòi REDIS_URL. */
export function getRedis(): Redis {
  if (holder.udNexusRedis !== undefined) return holder.udNexusRedis;
  const redis = new Redis(readRedisUrl(process.env), {
    maxRetriesPerRequest: 2,
    enableReadyCheck: true,
  });
  holder.udNexusRedis = redis;
  return redis;
}
