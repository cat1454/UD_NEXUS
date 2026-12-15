// Idempotency-Key dùng chung cho endpoint tạo có tác dụng phụ (api.json mục Idempotency): khóa Redis
// `idem:{userId}:{method}:{path}:{key}`, TTL 24 giờ. Đang xử lý song song trả 409 CONFLICT; gửi lại cùng khóa
// trả bản chụp kết quả cũ, không chạy lại. Kết quả lỗi không được lưu nên người dùng thử lại được.
import { ApiError } from "@ud-nexus/core";
import type { Redis } from "ioredis";
import { z } from "zod";

export const IDEMPOTENCY_HEADER = "Idempotency-Key";
/** Thời hạn giữ bản chụp kết quả. */
export const IDEMPOTENCY_TTL_SECONDS = 24 * 60 * 60;
/** Thời hạn giữ chỗ khi đang xử lý, để tiến trình chết giữa chừng không khóa khóa này tới 24 giờ. */
export const IDEMPOTENCY_PENDING_TTL_SECONDS = 60;

const PENDING = "PENDING";

const keySchema = z.uuid();

/** Kho khóa tối thiểu; `redisIdempotencyStore` nối vào ioredis, test dùng bản trong bộ nhớ. */
export interface IdempotencyStore {
  /** Giữ chỗ nếu chưa có khóa; trả `false` khi đã có. */
  claim(key: string, value: string, ttlSeconds: number): Promise<boolean>;
  read(key: string): Promise<string | null>;
  write(key: string, value: string, ttlSeconds: number): Promise<void>;
  remove(key: string): Promise<void>;
}

export function redisIdempotencyStore(redis: Redis): IdempotencyStore {
  return {
    claim: async (key, value, ttlSeconds) =>
      (await redis.set(key, value, "EX", ttlSeconds, "NX")) !== null,
    read: (key) => redis.get(key),
    write: async (key, value, ttlSeconds) => {
      await redis.set(key, value, "EX", ttlSeconds);
    },
    remove: async (key) => {
      await redis.del(key);
    },
  };
}

export interface IdempotencyScope {
  readonly userId: string;
  readonly method: string;
  readonly path: string;
  readonly key: string;
}

interface Snapshot {
  readonly status: number;
  readonly body: string;
  readonly contentType: string;
}

/** Đọc và kiểm header; thiếu hoặc không phải UUID thì 400 VALIDATION_ERROR. */
export function readIdempotencyKey(request: Request): string {
  const parsed = keySchema.safeParse(request.headers.get(IDEMPOTENCY_HEADER)?.trim());
  if (parsed.success) return parsed.data.toLowerCase();
  throw new ApiError("VALIDATION_ERROR", {
    details: {
      fields: [
        {
          location: "header",
          field: IDEMPOTENCY_HEADER,
          message: "Bắt buộc gửi header Idempotency-Key là UUID.",
        },
      ],
    },
  });
}

export function idempotencyRedisKey(scope: IdempotencyScope): string {
  return `idem:${scope.userId}:${scope.method.toUpperCase()}:${scope.path}:${scope.key}`;
}

export async function runIdempotent(
  store: IdempotencyStore,
  scope: IdempotencyScope,
  action: () => Promise<Response>,
): Promise<Response> {
  const redisKey = idempotencyRedisKey(scope);
  const isClaimed = await store.claim(redisKey, PENDING, IDEMPOTENCY_PENDING_TTL_SECONDS);
  if (!isClaimed) return replay(await store.read(redisKey));

  let response: Response;
  try {
    response = await action();
  } catch (error) {
    await store.remove(redisKey);
    throw error;
  }
  if (!response.ok) {
    await store.remove(redisKey);
    return response;
  }
  const snapshot: Snapshot = {
    status: response.status,
    body: await response.clone().text(),
    contentType: response.headers.get("content-type") ?? "application/json",
  };
  await store.write(redisKey, JSON.stringify(snapshot), IDEMPOTENCY_TTL_SECONDS);
  return response;
}

function replay(stored: string | null): Response {
  // Khóa hết hạn hoặc bị xóa giữa hai lệnh, hoặc yêu cầu đầu còn đang chạy: để người gọi thử lại.
  if (stored === null || stored === PENDING) throw new ApiError("CONFLICT");
  const snapshot = JSON.parse(stored) as Snapshot;
  return new Response(snapshot.body, {
    status: snapshot.status,
    headers: { "content-type": snapshot.contentType, "idempotent-replayed": "true" },
  });
}
