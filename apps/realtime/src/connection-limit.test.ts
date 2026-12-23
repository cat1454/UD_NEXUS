import { CONNECTIONS_NAMESPACE, DROP_NAMESPACE } from "@ud-nexus/core";
import { describe, expect, it } from "vitest";

import {
  DEFAULT_CONNECTION_LIMIT,
  connectionLimitOf,
  createConnectionLimiter,
} from "./connection-limit";

const fill = (limiter: ReturnType<typeof createConnectionLimiter>, user: string) =>
  Array.from({ length: DEFAULT_CONNECTION_LIMIT }, () => limiter.reserve(DROP_NAMESPACE, user));

describe("createConnectionLimiter (T-502)", () => {
  it("hết chỗ thì từ chối, không ảnh hưởng tài khoản hay namespace khác", () => {
    const limiter = createConnectionLimiter();
    expect(fill(limiter, "a")).not.toContain(null);

    expect(limiter.reserve(DROP_NAMESPACE, "a")).toBeNull();
    expect(limiter.reserve(DROP_NAMESPACE, "b")).not.toBeNull();
    expect(limiter.reserve("/", "a")).not.toBeNull();
  });

  it("nhả nhiều lần chỉ trả lại một chỗ", () => {
    const limiter = createConnectionLimiter();
    const [release] = fill(limiter, "a");
    release?.();
    release?.();

    expect(limiter.reserve(DROP_NAMESPACE, "a")).not.toBeNull();
    expect(limiter.reserve(DROP_NAMESPACE, "a")).toBeNull();
  });

  it("/connections đủ chỗ cho 5 tab, mỗi tab 8 kết nối", () => {
    expect(connectionLimitOf(CONNECTIONS_NAMESPACE)).toBe(40);
  });
});
