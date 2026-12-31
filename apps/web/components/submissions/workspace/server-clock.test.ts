import { describe, expect, it } from "vitest";

import { createServerClock } from "./server-clock";
import { isDeadlinePassed } from "./submit-gate";

const HOUR_MS = 60 * 60 * 1000;

describe("createServerClock", () => {
  it("cộng thêm thời gian đã trôi sau 2 giờ", () => {
    let clientMs = 1_000_000;
    const clock = createServerClock("2026-10-01T10:00:00.000Z", () => clientMs);

    clientMs += 2 * HOUR_MS;
    expect(clock.nowIso()).toBe("2026-10-01T12:00:00.000Z");
  });

  it("không lùi nhỏ hơn mốc đầu khi đồng hồ máy khách lùi", () => {
    let clientMs = 1_000_000;
    const clock = createServerClock("2026-10-01T10:00:00.000Z", () => clientMs);

    clientMs -= 3 * HOUR_MS;
    expect(clock.nowIso()).toBe("2026-10-01T10:00:00.000Z");
  });

  it("nhận diện hạn gia hạn vẫn đã qua khi máy ngủ lâu", () => {
    let clientMs = 1_000_000;
    const clock = createServerClock("2026-10-01T10:00:00.000Z", () => clientMs);

    clientMs += 5 * HOUR_MS;
    const extendedDeadline = "2026-10-01T13:00:00.000Z";
    expect(isDeadlinePassed(extendedDeadline, clock.nowIso())).toBe(true);
  });
});
