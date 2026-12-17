import { describe, expect, it } from "vitest";

import {
  EXTENSION_DURATION_MS,
  EXTENSION_GRACE_MS,
  computeExtendedDeadline,
  type ExtensionRound,
} from "./extension";

const DEADLINE = new Date("2027-01-10T12:00:00.000Z");
const round: ExtensionRound = {
  status: "OPEN",
  closedAt: null,
  submissionDeadline: DEADLINE,
  extensionCount: 0,
};

function at(offsetMs: number): Date {
  return new Date(DEADLINE.getTime() + offsetMs);
}

describe("computeExtendedDeadline", () => {
  it.each(["JUDGING", "DONE", "UPCOMING"])("không mở lại vòng %s", (status) => {
    expect(() => computeExtendedDeadline({ ...round, status }, at(1))).toThrowError(
      expect.objectContaining({ errorCode: "CONFLICT" }),
    );
  });
  it("chỉ mở lại vòng CLOSED sau hạn và trong thời gian cho phép", () => {
    const closed = { ...round, status: "CLOSED", closedAt: DEADLINE };
    for (const closedAt of [null, at(-1), at(2)]) {
      expect(() => computeExtendedDeadline({ ...closed, closedAt }, at(1))).toThrow();
    }
    expect(() => computeExtendedDeadline(closed, at(-1))).toThrow();
    expect(computeExtendedDeadline(closed, at(EXTENSION_GRACE_MS))).toEqual(
      at(EXTENSION_DURATION_MS),
    );
  });

  it("cộng đúng 24 giờ vào hạn hiện tại khi gia hạn trước hạn", () => {
    expect(computeExtendedDeadline(round, at(-60_000)).getTime()).toBe(
      DEADLINE.getTime() + EXTENSION_DURATION_MS,
    );
  });

  it("cho gia hạn đúng mốc 2 giờ sau hạn chót", () => {
    expect(computeExtendedDeadline(round, at(EXTENSION_GRACE_MS)).getTime()).toBe(
      DEADLINE.getTime() + EXTENSION_DURATION_MS,
    );
  });

  it("từ chối CONFLICT khi quá 2 giờ sau hạn chót", () => {
    expect(() => computeExtendedDeadline(round, at(EXTENSION_GRACE_MS + 1))).toThrowError(
      expect.objectContaining({ errorCode: "CONFLICT" }),
    );
  });

  it("từ chối EXTENSION_ALREADY_USED khi đã gia hạn, kể cả khi cũng quá 2 giờ", () => {
    const used = { ...round, extensionCount: 1 };
    expect(() => computeExtendedDeadline(used, at(0))).toThrowError(
      expect.objectContaining({ errorCode: "EXTENSION_ALREADY_USED" }),
    );
    expect(() => computeExtendedDeadline(used, at(EXTENSION_GRACE_MS * 3))).toThrowError(
      expect.objectContaining({ errorCode: "EXTENSION_ALREADY_USED" }),
    );
  });

  it("từ chối CONFLICT khi vòng chưa mở", () => {
    expect(() =>
      computeExtendedDeadline({ ...round, status: "UPCOMING" }, at(-60_000)),
    ).toThrowError(expect.objectContaining({ errorCode: "CONFLICT" }));
  });
});
