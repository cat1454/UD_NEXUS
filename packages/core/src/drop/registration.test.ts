import { describe, expect, it } from "vitest";

import {
  DROP_COLLECTING_MS,
  dropAccountBlock,
  dropRegistrationWindow,
  isDropAccountActive,
  resolveConfirmedAt,
} from "./registration";

const STARTS_AT = new Date("2026-12-20T13:00:00.000Z");
const at = (offsetMs: number) => new Date(STARTS_AT.getTime() + offsetMs);

describe("dropRegistrationWindow", () => {
  it("trước giờ bắt đầu là bản nháp", () => {
    expect(dropRegistrationWindow({ status: "SCHEDULED", startsAt: STARTS_AT }, at(-1))).toBe(
      "DRAFT",
    );
  });

  it.each(["SCHEDULED", "COLLECTING"])("phiên %s trong 2 phút đầu là COLLECTING", (status) => {
    expect(dropRegistrationWindow({ status, startsAt: STARTS_AT }, at(0))).toBe("COLLECTING");
    expect(
      dropRegistrationWindow({ status, startsAt: STARTS_AT }, at(DROP_COLLECTING_MS - 1)),
    ).toBe("COLLECTING");
  });

  it("đủ 2 phút thì đóng dù Worker chưa chuyển trạng thái", () => {
    expect(
      dropRegistrationWindow({ status: "COLLECTING", startsAt: STARTS_AT }, at(DROP_COLLECTING_MS)),
    ).toBe("CLOSED");
  });

  it.each(["MATCHING", "DISCUSSING", "CHOOSING", "CLOSED", "POSTPONED"])(
    "phiên %s đã đóng kể cả trước giờ bắt đầu",
    (status) => {
      expect(dropRegistrationWindow({ status, startsAt: STARTS_AT }, at(-60_000))).toBe("CLOSED");
    },
  );
});

describe("resolveConfirmedAt", () => {
  const now = at(30_000);
  const earlier = at(10_000);

  it("xác nhận trong COLLECTING với nhận định ACCEPTED thì ghi thời điểm", () => {
    expect(
      resolveConfirmedAt({
        confirm: true,
        filterStatus: "ACCEPTED",
        window: "COLLECTING",
        previous: null,
        now,
      }),
    ).toEqual(now);
  });

  it("đã xác nhận thì giữ thời điểm cũ khi xác nhận lại", () => {
    expect(
      resolveConfirmedAt({
        confirm: true,
        filterStatus: "ACCEPTED",
        window: "COLLECTING",
        previous: earlier,
        now,
      }),
    ).toEqual(earlier);
  });

  it("xác nhận trước giờ bắt đầu chưa được ghi", () => {
    expect(
      resolveConfirmedAt({
        confirm: true,
        filterStatus: "ACCEPTED",
        window: "DRAFT",
        previous: null,
        now,
      }),
    ).toBeNull();
  });

  it("bản sửa bị REJECTED thì bỏ xác nhận", () => {
    expect(
      resolveConfirmedAt({
        confirm: false,
        filterStatus: "REJECTED",
        window: "COLLECTING",
        previous: earlier,
        now,
      }),
    ).toBeNull();
  });

  it("sửa hợp lệ mà không gửi confirm thì giữ xác nhận cũ", () => {
    expect(
      resolveConfirmedAt({
        confirm: false,
        filterStatus: "ACCEPTED",
        window: "COLLECTING",
        previous: earlier,
        now,
      }),
    ).toEqual(earlier);
  });
});

describe("isDropAccountActive", () => {
  it.each([
    ["ACTIVE", null, true],
    ["ANON_RESTRICTED đã qua hạn", at(-1), true],
    ["ANON_RESTRICTED đúng mốc hết hạn", at(0), true],
    ["ANON_RESTRICTED còn hạn", at(1), false],
    ["ANON_RESTRICTED không ghi hạn", null, false],
    ["SUSPENDED", null, false],
  ] as const)("%s", (label, until, expected) => {
    const accountStatus = label.split(" ")[0]!;
    expect(isDropAccountActive({ accountStatus, anonRestrictedUntil: until }, at(0))).toBe(
      expected,
    );
  });
});

describe("dropAccountBlock (QT1, QT11)", () => {
  it.each([
    ["ACTIVE", null, null],
    ["ANON_RESTRICTED đã qua hạn", at(-1), null],
    ["ANON_RESTRICTED còn hạn", at(1), "ANON_RESTRICTED"],
    ["ANON_RESTRICTED không ghi hạn", null, "ANON_RESTRICTED"],
    ["SUSPENDED", null, "ACCOUNT_SUSPENDED"],
  ] as const)("%s", (label, until, expected) => {
    const accountStatus = label.split(" ")[0]!;
    expect(dropAccountBlock({ accountStatus, anonRestrictedUntil: until }, at(0))).toBe(expected);
  });
});
