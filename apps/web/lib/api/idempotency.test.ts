import { randomUUID } from "node:crypto";

import { ApiError } from "@ud-nexus/core";
import { describe, expect, it } from "vitest";

import { idempotencyRedisKey, readIdempotencyKey, runIdempotent } from "./idempotency";

function fakeRedis() {
  const store = new Map<string, string>();
  return {
    store,
    claim: (key: string, value: string) => {
      if (store.has(key)) return Promise.resolve(false);
      store.set(key, value);
      return Promise.resolve(true);
    },
    read: (key: string) => Promise.resolve(store.get(key) ?? null),
    write: (key: string, value: string) => {
      store.set(key, value);
      return Promise.resolve();
    },
    remove: (key: string) => {
      store.delete(key);
      return Promise.resolve();
    },
  };
}

const scope = { userId: "u1", method: "post", path: "/api/v1/x", key: randomUUID() };

describe("readIdempotencyKey", () => {
  it("nhận UUID và đổi về chữ thường", () => {
    const key = randomUUID().toUpperCase();
    const request = new Request("http://x/", { headers: { "Idempotency-Key": key } });
    expect(readIdempotencyKey(request)).toBe(key.toLowerCase());
  });

  it("thiếu hoặc không phải UUID thì 400 VALIDATION_ERROR", () => {
    for (const headers of [{} as Record<string, string>, { "Idempotency-Key": "abc" }]) {
      expect(() => readIdempotencyKey(new Request("http://x/", { headers }))).toThrowError(
        expect.objectContaining({ errorCode: "VALIDATION_ERROR" }),
      );
    }
  });
});

describe("runIdempotent", () => {
  it("khóa Redis theo idem:{userId}:{method}:{path}:{key}", () => {
    expect(idempotencyRedisKey(scope)).toBe(`idem:u1:POST:/api/v1/x:${scope.key}`);
  });

  it("chạy một lần rồi trả bản chụp cho các lần gửi lại", async () => {
    const redis = fakeRedis();
    let calls = 0;
    const action = () => {
      calls++;
      return Promise.resolve(Response.json({ n: calls }, { status: 202 }));
    };

    const first = await runIdempotent(redis, scope, action);
    const second = await runIdempotent(redis, scope, action);

    expect(calls).toBe(1);
    expect(second.status).toBe(202);
    expect(await second.json()).toEqual(await first.json());
  });

  it("đang xử lý thì trả 409 CONFLICT", async () => {
    const redis = fakeRedis();
    redis.store.set(idempotencyRedisKey(scope), "PENDING");

    await expect(
      runIdempotent(redis, scope, () => Promise.resolve(Response.json({}))),
    ).rejects.toThrowError(expect.objectContaining({ errorCode: "CONFLICT" }));
  });

  it("lỗi hoặc phản hồi không thành công không được lưu để thử lại được", async () => {
    const redis = fakeRedis();

    await expect(
      runIdempotent(redis, scope, () => Promise.reject(new ApiError("NOT_FOUND"))),
    ).rejects.toBeInstanceOf(ApiError);
    const failed = await runIdempotent(redis, scope, () =>
      Promise.resolve(Response.json({}, { status: 409 })),
    );
    expect(failed.status).toBe(409);
    expect(redis.store.size).toBe(0);
  });
});
