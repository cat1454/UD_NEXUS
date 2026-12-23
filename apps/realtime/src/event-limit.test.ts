import { describe, expect, it } from "vitest";

import { EVENT_LIMIT, EVENT_WINDOW_MS, createEventLimiter } from "./event-limit";

function setup() {
  let now = 5_000;
  const hit = createEventLimiter(() => now);
  return { hit, advance: (ms: number) => (now += ms) };
}

describe("createEventLimiter (T-502)", () => {
  it("cho đủ hạn mức rồi chặn, báo thời gian chờ còn lại", () => {
    const { hit, advance } = setup();
    for (let i = 0; i < EVENT_LIMIT; i += 1) expect(hit()).toEqual({ allowed: true });
    advance(2_500);

    expect(hit()).toEqual({ allowed: false, retryAfterSeconds: 8, isFirstRejection: true });
  });

  it("chỉ đánh dấu lần vượt đầu tiên của mỗi cửa sổ", () => {
    const { hit, advance } = setup();
    for (let i = 0; i < EVENT_LIMIT; i += 1) hit();
    expect(hit()).toMatchObject({ isFirstRejection: true });
    expect(hit()).toMatchObject({ isFirstRejection: false });

    advance(EVENT_WINDOW_MS);
    for (let i = 0; i < EVENT_LIMIT; i += 1) expect(hit()).toEqual({ allowed: true });
    expect(hit()).toMatchObject({ isFirstRejection: true });
  });

  it("mỗi kết nối đếm riêng", () => {
    const a = setup();
    const b = setup();
    for (let i = 0; i <= EVENT_LIMIT; i += 1) a.hit();

    expect(a.hit().allowed).toBe(false);
    expect(b.hit().allowed).toBe(true);
  });
});
