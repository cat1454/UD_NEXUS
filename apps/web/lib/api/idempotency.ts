// Chống gửi trùng HTTP bằng header `Idempotency-Key` (CONTRACT.md: khóa Redis
// `idem:{userId}:{method}:{path}:{key}`, TTL 24 giờ). Redis chỉ là lớp tiện lợi cho người bấm đúp hoặc
// thử lại: tính đúng đắn do CSDL bảo đảm (khóa dòng, điều kiện trạng thái), nên Redis lỗi thì chạy
// tiếp không có lớp này thay vì chặn người dùng.
import { createHash } from "node:crypto";

import { ApiError } from "@ud-nexus/core";

export const IDEMPOTENCY_HEADER = "Idempotency-Key";
export const IDEMPOTENT_REPLAY_HEADER = "Idempotent-Replayed";
const KEY_PATTERN = /^[A-Za-z0-9._:-]{8,128}$/;
const RESULT_TTL_SECONDS = 24 * 60 * 60;
/** Thời gian giữ chỗ khi yêu cầu đầu còn đang chạy; quá hạn mà tiến trình chết thì cho thử lại. */
const IN_PROGRESS_TTL_SECONDS = 60;

/** Phần của ioredis mà module dùng, để test thay bằng bản giả trong bộ nhớ. */
export interface IdempotencyRedis {
  set(key: string, value: string, mode: "EX", seconds: number, flag: "NX"): Promise<"OK" | null>;
  set(key: string, value: string, mode: "EX", seconds: number): Promise<"OK" | null>;
  get(key: string): Promise<string | null>;
  del(key: string): Promise<number>;
}

export interface IdempotencyOptions {
  readonly redis: IdempotencyRedis;
  readonly request: Request;
  readonly userId: string;
  /** Băm nội dung nghiệp vụ của yêu cầu; cùng khóa mà khác nội dung là dùng sai khóa. */
  readonly fingerprint: unknown;
  readonly onRedisError?: (error: unknown) => void;
}

interface Stored {
  readonly state: "IN_PROGRESS" | "DONE";
  readonly fingerprint: string;
  readonly status?: number;
  readonly body?: unknown;
}

/** Giá trị header đã kiểm tra; vắng mặt là `null` (khóa không bắt buộc), sai định dạng là 400. */
export function readIdempotencyKey(request: Request): string | null {
  const value = request.headers.get(IDEMPOTENCY_HEADER);
  if (value === null) return null;
  if (!KEY_PATTERN.test(value)) {
    throw new ApiError("VALIDATION_ERROR", {
      details: {
        fields: [
          {
            location: "header",
            field: IDEMPOTENCY_HEADER,
            message: "Dài 8–128 ký tự gồm chữ, số và . _ : -",
          },
        ],
      },
    });
  }
  return value;
}

const hashOf = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");

function replay(stored: Stored): Response {
  return Response.json(stored.body, {
    status: stored.status ?? 200,
    headers: { [IDEMPOTENT_REPLAY_HEADER]: "true" },
  });
}

/**
 * Chạy `run` tối đa một lần cho mỗi khóa. Phản hồi thành công (2xx) được lưu và phát lại cho lần gửi
 * lặp cùng nội dung; lỗi thì nhả khóa để người dùng sửa rồi gửi lại với cùng khóa.
 */
export async function runIdempotent(
  options: IdempotencyOptions,
  run: () => Promise<Response>,
): Promise<Response> {
  const header = readIdempotencyKey(options.request);
  if (header === null) return run();
  const { redis, request, userId } = options;
  const path = new URL(request.url).pathname;
  const key = `idem:${userId}:${request.method}:${path}:${header}`;
  const fingerprint = hashOf(options.fingerprint);

  try {
    const claimed = await redis.set(
      key,
      JSON.stringify({ state: "IN_PROGRESS", fingerprint } satisfies Stored),
      "EX",
      IN_PROGRESS_TTL_SECONDS,
      "NX",
    );
    if (claimed === null) {
      const raw = await redis.get(key);
      const stored = raw === null ? null : (JSON.parse(raw) as Stored);
      if (stored !== null) {
        if (stored.fingerprint !== fingerprint) {
          throw new ApiError("CONFLICT", {
            message: "Idempotency-Key này đã dùng cho một yêu cầu khác.",
            hint: "Dùng khóa mới cho yêu cầu có nội dung khác.",
          });
        }
        if (stored.state === "DONE") return replay(stored);
        throw new ApiError("CONFLICT", {
          message: "Yêu cầu cùng Idempotency-Key đang được xử lý.",
          hint: "Đợi vài giây rồi tải lại trạng thái.",
        });
      }
    }
  } catch (error) {
    if (error instanceof ApiError) throw error;
    options.onRedisError?.(error);
    return run();
  }

  let response: Response;
  try {
    response = await run();
  } catch (error) {
    await release(redis, key, options.onRedisError);
    throw error;
  }
  // Phát lại từ biên nhận CSDL không kéo dài thời hạn 24 giờ của yêu cầu gốc.
  if (
    response.headers.has(IDEMPOTENT_REPLAY_HEADER) ||
    response.status < 200 ||
    response.status >= 300
  ) {
    await release(redis, key, options.onRedisError);
    return response;
  }
  // Đọc thân một lần rồi dựng lại phản hồi, không dùng `clone()`: undici của Node 22 hủy thân của bản gốc
  // khi bản sao bị thu gom, có thể xảy ra ngay trong lúc chờ Redis ghi bên dưới.
  const text = response.body === null ? null : await response.text();
  const result = new Response(text, {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  });
  try {
    const body: unknown = JSON.parse(text ?? "");
    await redis.set(
      key,
      JSON.stringify({
        state: "DONE",
        fingerprint,
        status: response.status,
        body,
      } satisfies Stored),
      "EX",
      RESULT_TTL_SECONDS,
    );
  } catch (error) {
    options.onRedisError?.(error);
  }
  return result;
}

async function release(redis: IdempotencyRedis, key: string, onError?: (e: unknown) => void) {
  try {
    await redis.del(key);
  } catch (error) {
    onError?.(error);
  }
}
