import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";

import { describe, expect, it, vi } from "vitest";

import {
  IDEMPOTENT_REPLAY_HEADER,
  readIdempotencyKey,
  runIdempotent,
  type IdempotencyRedis,
} from "./idempotency";

function memoryRedis(): IdempotencyRedis & { readonly store: Map<string, string> } {
  const store = new Map<string, string>();
  return {
    store,
    set: (key: string, value: string, _mode: "EX", _seconds: number, flag?: "NX") => {
      if (flag === "NX" && store.has(key)) return Promise.resolve(null);
      store.set(key, value);
      return Promise.resolve("OK" as const);
    },
    get: (key) => Promise.resolve(store.get(key) ?? null),
    del: (key) => Promise.resolve(store.delete(key) ? 1 : 0),
  };
}

const KEY = "publish-1234567890";
const request = (key: string | null = KEY) =>
  new Request("http://localhost/api/v1/x", {
    method: "POST",
    headers: key === null ? {} : { "Idempotency-Key": key },
  });
const base = (redis: IdempotencyRedis, fingerprint: unknown = { a: 1 }, key = KEY) => ({
  redis,
  request: request(key),
  userId: "user-1",
  fingerprint,
});
const ok = () => Promise.resolve(Response.json({ done: true }, { status: 202 }));

describe("readIdempotencyKey", () => {
  it("vắng mặt là null, hợp lệ trả nguyên giá trị, sai định dạng là VALIDATION_ERROR", () => {
    expect(readIdempotencyKey(request(null))).toBeNull();
    expect(readIdempotencyKey(request(KEY))).toBe(KEY);
    expect(() => readIdempotencyKey(request("short"))).toThrowError(
      expect.objectContaining({ errorCode: "VALIDATION_ERROR" }),
    );
    expect(() => readIdempotencyKey(request("x".repeat(129)))).toThrow();
  });
});

describe("runIdempotent", () => {
  it("không có khóa thì chạy thẳng, không đụng Redis", async () => {
    const redis = memoryRedis();
    const run = vi.fn(ok);
    await runIdempotent({ ...base(redis), request: request(null) }, run);
    expect(run).toHaveBeenCalled();
    expect(redis.store.size).toBe(0);
  });

  it("gửi lặp cùng khóa và nội dung thì phát lại phản hồi, chỉ chạy một lần", async () => {
    const redis = memoryRedis();
    const run = vi.fn(ok);

    const first = await runIdempotent(base(redis), run);
    const second = await runIdempotent(base(redis), run);

    expect(run).toHaveBeenCalledTimes(1);
    expect(second.status).toBe(202);
    expect(await second.json()).toEqual({ done: true });
    expect(second.headers.get(IDEMPOTENT_REPLAY_HEADER)).toBe("true");
    expect(first.headers.get(IDEMPOTENT_REPLAY_HEADER)).toBeNull();
    expect([...redis.store.keys()]).toEqual([`idem:user-1:POST:/api/v1/x:${KEY}`]);
  });

  // undici của Node 22 hủy thân của phản hồi gốc khi bản `clone()` bị thu gom. Lượt thu gom rơi đúng lúc
  // đang chờ Redis ghi thì người dùng nhận phản hồi hỏng dù thao tác đã xong.
  it("phản hồi vẫn đọc được khi bộ nhớ bị thu gom trong lúc lưu vào Redis", async () => {
    setFlagsFromString("--expose_gc");
    const collect = runInNewContext("gc") as () => void;
    const redis = memoryRedis();
    const slow: IdempotencyRedis = {
      ...redis,
      set: async (...args: Parameters<IdempotencyRedis["set"]>) => {
        for (let turn = 0; turn < 5; turn += 1) {
          collect();
          await new Promise((resolve) => setTimeout(resolve, 5));
        }
        return redis.set(...args);
      },
    };
    const response = await runIdempotent(base(slow), () =>
      Promise.resolve(
        Response.json({ done: true }, { status: 201, headers: { "X-Trace": "t-1" } }),
      ),
    );
    expect(response.status).toBe(201);
    expect(response.headers.get("X-Trace")).toBe("t-1");
    expect(response.headers.get("Content-Type")).toBe("application/json");
    expect(await response.json()).toEqual({ done: true });
  });

  it("cùng khóa khác nội dung là CONFLICT", async () => {
    const redis = memoryRedis();
    await runIdempotent(base(redis, { a: 1 }), ok);
    await expect(runIdempotent(base(redis, { a: 2 }), ok)).rejects.toMatchObject({
      errorCode: "CONFLICT",
    });
  });

  it("yêu cầu đầu còn đang chạy thì yêu cầu thứ hai nhận CONFLICT, không chạy lại", async () => {
    const redis = memoryRedis();
    let release: () => void = () => undefined;
    const slow = runIdempotent(
      base(redis),
      () => new Promise<Response>((resolve) => (release = () => resolve(Response.json({})))),
    );
    await Promise.resolve();
    const run = vi.fn(ok);

    await expect(runIdempotent(base(redis), run)).rejects.toMatchObject({ errorCode: "CONFLICT" });
    release();
    await slow;

    expect(run).not.toHaveBeenCalled();
  });

  it("lỗi hoặc phản hồi không thành công nhả khóa để thử lại", async () => {
    const redis = memoryRedis();
    await expect(
      runIdempotent(base(redis), () => Promise.reject(new Error("hỏng"))),
    ).rejects.toThrow("hỏng");
    const conflict = await runIdempotent(base(redis), () =>
      Promise.resolve(Response.json({}, { status: 409 })),
    );
    expect(conflict.status).toBe(409);
    expect(redis.store.size).toBe(0);

    const run = vi.fn(ok);
    await runIdempotent(base(redis), run);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("Redis lỗi thì chạy tiếp thay vì chặn người dùng", async () => {
    const broken: IdempotencyRedis = {
      set: () => Promise.reject(new Error("ECONNREFUSED")),
      get: () => Promise.reject(new Error("ECONNREFUSED")),
      del: () => Promise.reject(new Error("ECONNREFUSED")),
    };
    const onRedisError = vi.fn();
    const run = vi.fn(ok);

    const response = await runIdempotent({ ...base(broken), onRedisError }, run);

    expect(response.status).toBe(202);
    expect(run).toHaveBeenCalledTimes(1);
    expect(onRedisError).toHaveBeenCalled();
  });

  it("khóa của người dùng khác không dùng chung kết quả", async () => {
    const redis = memoryRedis();
    const run = vi.fn(ok);
    await runIdempotent(base(redis), run);
    await runIdempotent({ ...base(redis), userId: "user-2" }, run);
    expect(run).toHaveBeenCalledTimes(2);
  });
});
